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
  '# 众高AI工作台自动生成的默认忽略规则（保护环境密钥、宝塔配置与运行产物）',
  '.env',
  '.env.*',
  '!.env.example',
  '.user.ini',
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

function remoteSafeDirectoryLine(qPath: string): string {
  // BaoTa /web folders are often owned by www:www while SSH logs in as root; register safe.directory once.
  return `git config --global --get-all safe.directory 2>/dev/null | grep -Fxq -- ${qPath} || git config --global --add safe.directory ${qPath}`
}

function remoteMkdirLine(qPath: string): string {
  return `mkdir -p ${qPath} 2>/dev/null || { sudo -n mkdir -p ${qPath} && sudo -n chown "$(id -un):$(id -gn)" ${qPath}; }`
}

async function ensureRemoteGitInstalled(
  target: SshTarget
): Promise<{ ok: true; installedNow: boolean } | { ok: false; code: string; message: string }> {
  const installScript = [
    'PATH="$PATH:/usr/local/bin:/usr/bin:/bin"',
    'export PATH',
    'if command -v git >/dev/null 2>&1; then',
    '  echo "ZGFA_GIT_STATUS=already"',
    '  exit 0',
    'fi',
    'SUDO=""',
    'if [ "$(id -u)" -ne 0 ]; then',
    '  if command -v sudo >/dev/null 2>&1 && sudo -n true >/dev/null 2>&1; then',
    '    SUDO="sudo -n"',
    '  else',
    '    echo "ZGFA_GIT_ERR=no_sudo"',
    '    exit 40',
    '  fi',
    'fi',
    'if command -v dnf >/dev/null 2>&1; then',
    '  $SUDO dnf install -y git',
    'elif command -v yum >/dev/null 2>&1; then',
    '  $SUDO yum install -y git',
    'elif command -v apt-get >/dev/null 2>&1; then',
    '  $SUDO env DEBIAN_FRONTEND=noninteractive apt-get update -y && $SUDO env DEBIAN_FRONTEND=noninteractive apt-get install -y git',
    'elif command -v zypper >/dev/null 2>&1; then',
    '  $SUDO zypper --non-interactive install git',
    'elif command -v apk >/dev/null 2>&1; then',
    '  $SUDO apk add --no-cache git',
    'elif command -v pacman >/dev/null 2>&1; then',
    '  $SUDO pacman -Sy --noconfirm git',
    'else',
    '  echo "ZGFA_GIT_ERR=no_pkg_mgr"',
    '  exit 41',
    'fi',
    'if command -v git >/dev/null 2>&1; then',
    '  echo "ZGFA_GIT_STATUS=installed"',
    '  exit 0',
    'fi',
    'echo "ZGFA_GIT_ERR=verify_failed"',
    'exit 42'
  ].join('\n')

  const res = await runRemoteSshCommand(target, installScript, { timeoutMs: 180_000 })
  if (res.code === 0 && res.stdout.includes('ZGFA_GIT_STATUS=already')) {
    return { ok: true, installedNow: false }
  }
  if (res.code === 0 && res.stdout.includes('ZGFA_GIT_STATUS=installed')) {
    return { ok: true, installedNow: true }
  }
  if (res.stdout.includes('ZGFA_GIT_ERR=no_sudo')) {
    return {
      ok: false,
      code: 'remote_git_no_sudo',
      message: '服务器未安装 Git 且当前 SSH 账号无免密管理员权限，请先在服务器安装 git 后再关联'
    }
  }
  if (res.stdout.includes('ZGFA_GIT_ERR=no_pkg_mgr')) {
    return {
      ok: false,
      code: 'remote_git_no_pkg_mgr',
      message: '未识别到服务器包管理器（dnf/yum/apt-get），请手动安装 git 后再关联'
    }
  }
  const detail = (res.stderr.trim() || res.stdout.trim()).split('\n').slice(-3).join(' ')
  return {
    ok: false,
    code: 'remote_git_install_failed',
    message: `自动在云端安装 Git 失败：${detail || '请检查服务器网络或软件源'}`
  }
}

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
  const qBranch = shellQuotePosix(branch)
  const qRef = shellQuotePosix(`refs/heads/${branch}`)
  const g = `git -c safe.directory=${qPath} -C ${qPath}`
  const prepScript = [
    'set -e',
    'PATH="$PATH:/usr/local/bin:/usr/bin:/bin"',
    'export PATH',
    remoteMkdirLine(qPath),
    remoteSafeDirectoryLine(qPath),
    `if ! ${g} rev-parse --is-inside-work-tree >/dev/null 2>&1; then`,
    `  ${g} init`,
    `  ${g} symbolic-ref HEAD ${qRef}`,
    'fi',
    `${g} config receive.denyCurrentBranch updateInstead`,
    `${g} config user.name >/dev/null 2>&1 || ${g} config user.name "众高AI工作台"`,
    `${g} config user.email >/dev/null 2>&1 || ${g} config user.email "workbench@zgfa.com"`,
    // If remote already has untracked/dirty files, snapshot them safely onto a backup branch so atomic push never fails.
    `if [ -n "$(${g} status --porcelain 2>/dev/null)" ]; then`,
    `  [ -f ${qPath}/.gitignore ] || printf '%s' ${shellQuotePosix(DEFAULT_GITIGNORE)} > ${qPath}/.gitignore`,
    `  ${g} checkout -B zgfa-remote-backup`,
    `  ${g} add -A`,
    `  ${g} commit --allow-empty -m "backup: snapshot before local-to-remote init via 众高AI工作台"`,
    '  echo "HAD_REMOTE_SNAPSHOT=1"',
    'else',
    '  echo "HAD_REMOTE_SNAPSHOT=0"',
    'fi'
  ].join('\n')
  const prepRes = await runRemoteSshCommand(target, prepScript, { timeoutMs: 90_000 })
  if (prepRes.code !== 0) {
    return { ok: false, code: 'remote_init_failed', message: `云端 Git 初始化失败：${prepRes.stderr.trim()}` }
  }
  const hadRemoteSnapshot = prepRes.stdout.includes('HAD_REMOTE_SNAPSHOT=1')
  await ensureLocalCloudRemote(args.localPath, buildSshGitRemoteUrl(target, safeRemote), target)

  const pushArgs = hadRemoteSnapshot
    ? ['push', '-f', '-u', CLOUD_REMOTE_NAME, `${branch}:refs/heads/zgfa-incoming`]
    : ['push', '-u', CLOUD_REMOTE_NAME, branch]
  const pushRes = await runLocalGit(args.localPath, pushArgs, {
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
  if (hadRemoteSnapshot) {
    const switchScript = [
      'set -e',
      `${g} checkout -f -B ${qBranch} refs/heads/zgfa-incoming`,
      `${g} branch -D zgfa-incoming >/dev/null 2>&1 || true`
    ].join('\n')
    const swRes = await runRemoteSshCommand(target, switchScript)
    if (swRes.code !== 0) {
      return { ok: false, code: 'remote_checkout_failed', message: `更新云端工作目录失败：${swRes.stderr.trim()}` }
    }
    await runLocalGit(args.localPath, ['branch', `--set-upstream-to=${CLOUD_REMOTE_NAME}/${branch}`, branch])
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
  const qBranch = shellQuotePosix(branch)
  const qRef = shellQuotePosix(`refs/heads/${branch}`)
  const g = `git -c safe.directory=${qPath} -C ${qPath}`
  const remotePrep = [
    'set -e',
    'PATH="$PATH:/usr/local/bin:/usr/bin:/bin"',
    'export PATH',
    remoteMkdirLine(qPath),
    remoteSafeDirectoryLine(qPath),
    `if ! ${g} rev-parse --is-inside-work-tree >/dev/null 2>&1; then`,
    `  ${g} init`,
    `  ${g} symbolic-ref HEAD ${qRef}`,
    'fi',
    `${g} config user.name >/dev/null 2>&1 || ${g} config user.name "众高AI工作台"`,
    `${g} config user.email >/dev/null 2>&1 || ${g} config user.email "workbench@zgfa.com"`,
    `if ! ${g} rev-parse --verify HEAD >/dev/null 2>&1; then`,
    `  [ -f ${qPath}/.gitignore ] || printf '%s' ${shellQuotePosix(DEFAULT_GITIGNORE)} > ${qPath}/.gitignore`,
    `  ${g} add -A`,
    `  ${g} commit --allow-empty -m "chore: initialize cloud git repo via 众高AI工作台"`,
    'fi',
    `${g} config receive.denyCurrentBranch updateInstead`,
    `${g} symbolic-ref --short HEAD 2>/dev/null || echo ${qBranch}`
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

  const gitReady = await ensureRemoteGitInstalled(target)
  if (!gitReady.ok) {
    return gitReady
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
    message: gitReady.installedNow
      ? `已自动在云服务器安装 Git，并完成本地与云端关联（分支 ${res.branch}）`
      : `已完成本地与云端 Git 初始化并建立 SSH 直连同步（分支 ${res.branch}）`
  }
}
