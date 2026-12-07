import { readdir } from 'node:fs/promises'
import type { SshTarget } from '../../../shared/remote-runtime/ssh/ssh-types'
import type {
  ProjectCloudDirListResult,
  ProjectCloudGitProbeResult
} from '../../../shared/remote-runtime/ssh/zgfa-cloud-ssh-bindings-types'
import { getSshTargetRegistryStore } from '../targets/ssh-target-registry'
import { ensureZgfaCloudTargetKeyReady } from './zgfa-cloud-key-autofetch'
import {
  assertSafeRemotePath,
  buildGitSshCommand,
  runLocalGit,
  runRemoteSshCommand,
  shellQuotePosix
} from './zgfa-cloud-ssh-command'

export const CLOUD_REMOTE_NAME = 'zgfa-cloud'

export function resolveCloudSshTarget(targetId: string): SshTarget | null {
  return getSshTargetRegistryStore()?.getTarget(targetId) ?? null
}

async function hasVisibleLocalFiles(localPath: string): Promise<boolean> {
  try {
    const entries = await readdir(localPath)
    return entries.some((entry) => entry !== '.git')
  } catch {
    return false
  }
}

export async function ensureLocalGitIdentity(localPath: string): Promise<void> {
  const nameRes = await runLocalGit(localPath, ['config', 'user.name'])
  if (nameRes.code !== 0 || !nameRes.stdout.trim()) {
    await runLocalGit(localPath, ['config', 'user.name', '众高AI工作台'])
  }
  const emailRes = await runLocalGit(localPath, ['config', 'user.email'])
  if (emailRes.code !== 0 || !emailRes.stdout.trim()) {
    await runLocalGit(localPath, ['config', 'user.email', 'workbench@zgfa.com'])
  }
}

export async function ensureLocalCloudRemote(
  localPath: string,
  url: string,
  target?: SshTarget
): Promise<void> {
  const existing = await runLocalGit(localPath, ['remote', 'get-url', CLOUD_REMOTE_NAME])
  if (existing.code === 0) {
    if (existing.stdout.trim() !== url) {
      await runLocalGit(localPath, ['remote', 'set-url', CLOUD_REMOTE_NAME, url])
    }
  } else {
    await runLocalGit(localPath, ['remote', 'add', CLOUD_REMOTE_NAME, url])
  }
  if (target) {
    const readyTarget = await ensureZgfaCloudTargetKeyReady(target)
    // Pin repo-local core.sshCommand so any AI agent or terminal can run `git push/pull zgfa-cloud` passwordlessly.
    await runLocalGit(localPath, ['config', 'core.sshCommand', buildGitSshCommand(readyTarget)])
  }
}

export async function clearLocalCloudRemoteConfig(localPath: string): Promise<void> {
  await runLocalGit(localPath, ['config', '--unset', 'core.sshCommand']).catch(() => undefined)
}

export async function readLocalGitHead(localPath: string): Promise<string | null> {
  const res = await runLocalGit(localPath, ['rev-parse', '--short', 'HEAD'])
  return res.code === 0 && res.stdout.trim() ? res.stdout.trim() : null
}

export async function listRemoteProjectDirs(
  targetId: string,
  preferredBase?: string
): Promise<ProjectCloudDirListResult> {
  const target = resolveCloudSshTarget(targetId)
  if (!target) {
    return { ok: false, message: '未找到对应的众高云主机配置' }
  }
  const trimmedBase = preferredBase?.trim() ?? ''
  const script = trimmedBase
    ? [
        `BASE=${shellQuotePosix(trimmedBase)}`,
        'echo "BASE=$BASE"',
        'if [ -d "$BASE" ]; then find "$BASE" -maxdepth 1 -mindepth 1 -type d ! -name ".*" 2>/dev/null | sort | head -n 60; fi'
      ].join('\n')
    : [
        'if [ -d /www/wwwroot ]; then BASE=/www/wwwroot; else BASE="$HOME"; fi',
        'echo "BASE=$BASE"',
        'if [ -d "$BASE" ]; then find "$BASE" -maxdepth 1 -mindepth 1 -type d ! -name ".*" 2>/dev/null | sort | head -n 60; fi'
      ].join('\n')
  const res = await runRemoteSshCommand(target, script, { timeoutMs: 20_000 })
  if (res.code !== 0) {
    return {
      ok: false,
      message: `读取云端目录失败：${res.stderr.trim() || '请检查主机连接状态'}`
    }
  }
  const lines = res.stdout.split('\n').map((l) => l.trim()).filter(Boolean)
  const baseLine = lines.find((l) => l.startsWith('BASE='))
  const basePath = baseLine ? baseLine.slice(5).trim() || '/www/wwwroot' : '/www/wwwroot'
  const dirs = lines.filter((l) => !l.startsWith('BASE=') && l.startsWith('/'))
  return { ok: true, basePath, dirs }
}

export async function probeProjectCloudGit(
  localPath: string,
  targetId: string,
  remotePath: string
): Promise<ProjectCloudGitProbeResult> {
  const target = resolveCloudSshTarget(targetId)
  if (!target) {
    return { ok: false, message: '未找到对应的众高云主机配置，请先导入或重新选择主机' }
  }
  let safeRemote: string
  try {
    safeRemote = assertSafeRemotePath(remotePath)
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) }
  }

  const localGitCheck = await runLocalGit(localPath, ['rev-parse', '--is-inside-work-tree'])
  const localIsGit = localGitCheck.code === 0 && localGitCheck.stdout.trim() === 'true'
  const localHasFiles = await hasVisibleLocalFiles(localPath)
  let localBranch: string | null = null
  let localDirtyCount = 0
  let localHead: string | null = null
  if (localIsGit) {
    const bRes = await runLocalGit(localPath, ['symbolic-ref', '--short', 'HEAD'])
    localBranch = bRes.code === 0 && bRes.stdout.trim() ? bRes.stdout.trim() : null
    const sRes = await runLocalGit(localPath, ['status', '--porcelain'])
    localDirtyCount = sRes.code === 0 ? sRes.stdout.split('\n').filter((l) => l.trim()).length : 0
    localHead = await readLocalGitHead(localPath)
  }

  const q = shellQuotePosix(safeRemote)
  const g = `git -c safe.directory=${q} -C ${q}`
  const probeScript = [
    'if command -v git >/dev/null 2>&1; then echo "GIT_OK=1"; else echo "GIT_OK=0"; fi',
    `if [ -d ${q} ]; then echo "DIR_OK=1"; else echo "DIR_OK=0"; fi`,
    `if [ -d ${q} ]; then`,
    `  CNT=$(find ${q} -maxdepth 1 -mindepth 1 ! -name .git ! -name .user.ini 2>/dev/null | head -n 1 | wc -l)`,
    '  echo "HAS_FILES=$CNT"',
    `  if ${g} rev-parse --is-inside-work-tree >/dev/null 2>&1; then`,
    '    echo "IS_GIT=1"',
    `    echo "BRANCH=$(${g} symbolic-ref --short HEAD 2>/dev/null || true)"`,
    `    echo "HEAD=$(${g} rev-parse --short HEAD 2>/dev/null || true)"`,
    `    echo "DIRTY=$(${g} status --porcelain 2>/dev/null | wc -l)"`,
    '  else echo "IS_GIT=0"; fi',
    'else echo "HAS_FILES=0"; echo "IS_GIT=0"; fi'
  ].join('\n')

  const remoteRes = await runRemoteSshCommand(target, probeScript)
  if (remoteRes.code !== 0) {
    return {
      ok: false,
      message: `无法通过 SSH 连接众高云主机：${remoteRes.stderr.trim() || '请检查主机状态与 SSH 密钥'}`
    }
  }
  const kv = new Map<string, string>()
  for (const line of remoteRes.stdout.split('\n')) {
    const idx = line.indexOf('=')
    if (idx > 0) {
      kv.set(line.slice(0, idx).trim(), line.slice(idx + 1).trim())
    }
  }
  return {
    ok: true,
    localIsGit,
    localHasFiles,
    localBranch,
    localDirtyCount,
    localHead,
    gitInstalledRemote: kv.get('GIT_OK') === '1',
    remoteExists: kv.get('DIR_OK') === '1',
    remoteIsGit: kv.get('IS_GIT') === '1',
    remoteHasFiles: Number(kv.get('HAS_FILES') ?? '0') > 0,
    remoteBranch: kv.get('BRANCH') || null,
    remoteDirtyCount: Number(kv.get('DIRTY') ?? '0'),
    remoteHead: kv.get('HEAD') || null
  }
}
