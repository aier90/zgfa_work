import { access, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { SshTarget } from '../../../shared/remote-runtime/ssh/ssh-types'
import type {
  ProjectCloudInitArgs,
  ProjectCloudSyncResult,
  ProjectZgfaCloudBinding
} from '../../../shared/remote-runtime/ssh/zgfa-cloud-ssh-bindings-types'
import {
  assertSafeBranchName,
  assertSafeRemotePath,
  buildSshGitRemoteUrl,
  runLocalGit,
  runRemoteSshCommand,
  shellQuotePosix
} from './zgfa-cloud-ssh-command'
import { saveProjectZgfaCloudBinding } from './zgfa-cloud-ssh-bindings-store'
import {
  CLOUD_REMOTE_NAME,
  ensureLocalCloudRemote,
  ensureLocalGitIdentity,
  readLocalGitHead,
  resolveCloudSshTarget
} from './zgfa-cloud-git-probe'

const DEFAULT_GITIGNORE = [
  '# 众高AI工作台自动生成的默认忽略规则（保护环境密钥与运行产物）',
  '.env',
  '.env.*',
  '!.env.example',
  'node_modules/',
  'vendor/',
  'dist/',
  'build/',
  '*.log',
  'logs/',
  'tmp/',
  '.DS_Store',
  'Thumbs.db',
  ''
].join('\n')

async function initLocalGitWithBranch(
  localPath: string,
  branch: string
): Promise<{ ok: true } | { ok: false; stderr: string }> {
  const initRes = await runLocalGit(localPath, ['init', '-b', branch])
  if (initRes.code === 0) {
    return { ok: true }
  }
  // Fallback for Git < 2.28 where `git init -b` is unsupported.
  const fallbackInit = await runLocalGit(localPath, ['init'])
  if (fallbackInit.code !== 0) {
    return { ok: false, stderr: fallbackInit.stderr || initRes.stderr }
  }
  await runLocalGit(localPath, ['symbolic-ref', 'HEAD', `refs/heads/${branch}`])
  return { ok: true }
}

async function initLocalToRemote(
  args: ProjectCloudInitArgs,
  target: SshTarget,
  safeRemote: string,
  initialBranch: string
): Promise<{ ok: true; branch: string } | { ok: false; code: string; message: string }> {
  let branch = initialBranch
  const gitCheck = await runLocalGit(args.localPath, ['rev-parse', '--is-inside-work-tree'])
  if (gitCheck.code !== 0) {
    const initRes = await initLocalGitWithBranch(args.localPath, branch)
    if (!initRes.ok) {
      return { ok: false, code: 'local_init_failed', message: `本地 Git 初始化失败：${initRes.stderr}` }
    }
  }
  const ignorePath = join(args.localPath, '.gitignore')
  const hasIgnore = await access(ignorePath).then(
    () => true,
    () => false
  )
  if (!hasIgnore) {
    await writeFile(ignorePath, DEFAULT_GITIGNORE, 'utf8')
  }
  await ensureLocalGitIdentity(args.localPath)
  if (!(await readLocalGitHead(args.localPath))) {
    await runLocalGit(args.localPath, ['add', '-A'])
    const commitRes = await runLocalGit(args.localPath, [
      'commit',
      '--allow-empty',
      '-m',
      'chore: initialize git repository via 众高AI工作台'
    ])
    if (commitRes.code !== 0) {
      return { ok: false, code: 'local_commit_failed', message: `本地首次提交失败：${commitRes.stderr}` }
    }
  }
  const bRes = await runLocalGit(args.localPath, ['symbolic-ref', '--short', 'HEAD'])
  if (bRes.code === 0 && bRes.stdout.trim()) {
    branch = bRes.stdout.trim()
  }
  const qPath = shellQuotePosix(safeRemote)
  const qRef = shellQuotePosix(`refs/heads/${branch}`)
  const prepScript = [
    'set -e',
    `mkdir -p ${qPath}`,
    `if ! git -C ${qPath} rev-parse --is-inside-work-tree >/dev/null 2>&1; then`,
    `  git -C ${qPath} init`,
    `  git -C ${qPath} symbolic-ref HEAD ${qRef}`,
    'fi',
    `git -C ${qPath} config receive.denyCurrentBranch updateInstead`,
    `git -C ${qPath} config user.name >/dev/null 2>&1 || git -C ${qPath} config user.name "众高AI工作台"`,
    `git -C ${qPath} config user.email >/dev/null 2>&1 || git -C ${qPath} config user.email "workbench@zgfa.com"`
  ].join('\n')
  const prepRes = await runRemoteSshCommand(target, prepScript)
  if (prepRes.code !== 0) {
    return { ok: false, code: 'remote_init_failed', message: `云端 Git 初始化失败：${prepRes.stderr.trim()}` }
  }
  await ensureLocalCloudRemote(args.localPath, buildSshGitRemoteUrl(target, safeRemote), target)
  const pushRes = await runLocalGit(args.localPath, ['push', '-u', CLOUD_REMOTE_NAME, branch], {
    target,
    timeoutMs: 120_000
  })
  if (pushRes.code !== 0) {
    return {
      ok: false,
      code: 'push_failed',
      message: `首次推送到云端失败：${pushRes.stderr.trim() || pushRes.stdout.trim()}`
    }
  }
  return { ok: true, branch }
}

async function initRemoteToLocal(
  args: ProjectCloudInitArgs,
  target: SshTarget,
  safeRemote: string,
  initialBranch: string
): Promise<{ ok: true; branch: string } | { ok: false; code: string; message: string }> {
  let branch = initialBranch
  const qPath = shellQuotePosix(safeRemote)
  const qRef = shellQuotePosix(`refs/heads/${branch}`)
  const remotePrep = [
    'set -e',
    `mkdir -p ${qPath}`,
    `if ! git -C ${qPath} rev-parse --is-inside-work-tree >/dev/null 2>&1; then`,
    `  git -C ${qPath} init`,
    `  git -C ${qPath} symbolic-ref HEAD ${qRef}`,
    `  [ -f ${qPath}/.gitignore ] || printf '%s' ${shellQuotePosix(DEFAULT_GITIGNORE)} > ${qPath}/.gitignore`,
    `  git -C ${qPath} config user.name "众高AI工作台"`,
    `  git -C ${qPath} config user.email "workbench@zgfa.com"`,
    `  git -C ${qPath} add -A`,
    `  git -C ${qPath} commit --allow-empty -m "chore: initialize cloud git repo via 众高AI工作台"`,
    'fi',
    `git -C ${qPath} config receive.denyCurrentBranch updateInstead`,
    `git -C ${qPath} symbolic-ref --short HEAD`
  ].join('\n')
  const prepRes = await runRemoteSshCommand(target, remotePrep, { timeoutMs: 90_000 })
  if (prepRes.code !== 0) {
    return { ok: false, code: 'remote_init_failed', message: `云端初始化 Git 失败：${prepRes.stderr.trim()}` }
  }
  const detectedBranch = prepRes.stdout.trim().split('\n').at(-1)?.trim()
  if (detectedBranch) {
    branch = detectedBranch
  }
  const localGit = await runLocalGit(args.localPath, ['rev-parse', '--is-inside-work-tree'])
  if (localGit.code !== 0) {
    const initRes = await initLocalGitWithBranch(args.localPath, branch)
    if (!initRes.ok) {
      return { ok: false, code: 'local_init_failed', message: `本地 Git 初始化失败：${initRes.stderr}` }
    }
  }
  await ensureLocalCloudRemote(args.localPath, buildSshGitRemoteUrl(target, safeRemote), target)
  const fetchRes = await runLocalGit(args.localPath, ['fetch', CLOUD_REMOTE_NAME, branch], {
    target,
    timeoutMs: 120_000
  })
  if (fetchRes.code !== 0) {
    return { ok: false, code: 'fetch_failed', message: `从云端拉取失败：${fetchRes.stderr.trim()}` }
  }
  const checkoutRes = await runLocalGit(args.localPath, [
    'checkout',
    '-B',
    branch,
    `${CLOUD_REMOTE_NAME}/${branch}`
  ])
  if (checkoutRes.code !== 0) {
    return { ok: false, code: 'checkout_failed', message: `切换本地分支失败：${checkoutRes.stderr.trim()}` }
  }
  return { ok: true, branch }
}

export async function initializeProjectCloudGit(
  args: ProjectCloudInitArgs
): Promise<ProjectCloudSyncResult> {
  const target = resolveCloudSshTarget(args.targetId)
  if (!target) {
    return { ok: false, code: 'target_missing', message: '未找到选定的众高云主机配置' }
  }
  let safeRemote: string
  let branch: string
  try {
    safeRemote = assertSafeRemotePath(args.remotePath)
    branch = assertSafeBranchName(args.branch || 'main')
  } catch (err) {
    return { ok: false, code: 'invalid_args', message: err instanceof Error ? err.message : String(err) }
  }

  const res =
    args.direction === 'local-to-remote'
      ? await initLocalToRemote(args, target, safeRemote, branch)
      : await initRemoteToLocal(args, target, safeRemote, branch)
  if (!res.ok) {
    return res
  }
  const commit = (await readLocalGitHead(args.localPath)) ?? undefined
  const binding: ProjectZgfaCloudBinding = await saveProjectZgfaCloudBinding({
    repoId: args.repoId,
    localPath: args.localPath,
    targetId: args.targetId,
    remotePath: safeRemote,
    branch: res.branch,
    syncMode: args.syncMode ?? 'git',
    lastSyncAt: Date.now(),
    lastSyncCommit: commit,
    lastSyncError: null,
    updatedAt: Date.now()
  })
  return {
    ok: true,
    action: 'init',
    commit,
    branch: res.branch,
    binding,
    message: `已完成本地与云端 Git 初始化并建立 SSH 直连同步（分支 ${res.branch}）`
  }
}
