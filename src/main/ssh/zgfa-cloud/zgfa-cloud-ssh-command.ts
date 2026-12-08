import { execFile, spawn } from 'node:child_process'
import type { SshTarget } from '../../../shared/remote-runtime/ssh/ssh-types'
import {
  ensureZgfaCloudTargetKeyReady,
  refreshZgfaCloudTargetKey
} from './zgfa-cloud-key-autofetch'

export type CommandExecResult = {
  code: number
  stdout: string
  stderr: string
}

const DEFAULT_TIMEOUT_MS = 45_000
const MAX_OUTPUT_BUFFER = 8 * 1024 * 1024

export function shellQuotePosix(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`
}

export function assertSafeRemotePath(remotePath: string): string {
  const trimmed = remotePath.trim()
  if (!trimmed || !trimmed.startsWith('/')) {
    throw new Error('云端项目路径必须是绝对路径（例如 /www/wwwroot/my-app）')
  }
  if (/[\r\n\0]/.test(trimmed) || trimmed === '/') {
    throw new Error('云端项目路径不合法，请指定具体子目录')
  }
  return trimmed.replace(/\/+$/, '')
}

export function assertSafeBranchName(branch: string): string {
  const trimmed = branch.trim()
  if (!trimmed || !/^[A-Za-z0-9._/-]+$/.test(trimmed) || trimmed.includes('..')) {
    throw new Error('分支名格式不合法')
  }
  return trimmed
}

export function buildBaseSshArgs(target: SshTarget): string[] {
  const args: string[] = [
    '-o',
    'BatchMode=yes',
    '-o',
    'LogLevel=ERROR',
    '-o',
    'StrictHostKeyChecking=accept-new',
    '-o',
    'ConnectTimeout=15',
    '-o',
    'ServerAliveInterval=15',
    '-p',
    String(target.port || 22)
  ]
  if (target.identityFile && target.identityFile.trim()) {
    args.push('-i', target.identityFile.trim(), '-o', 'IdentitiesOnly=yes')
  }
  return args
}

export function buildGitSshCommand(target: SshTarget): string {
  const parts: string[] = [
    'ssh',
    '-o',
    'BatchMode=yes',
    '-o',
    'LogLevel=ERROR',
    '-o',
    'StrictHostKeyChecking=accept-new',
    '-o',
    'ConnectTimeout=15',
    '-p',
    String(target.port || 22)
  ]
  if (target.identityFile && target.identityFile.trim()) {
    // Git for Windows executes GIT_SSH_COMMAND via POSIX sh, so forward slashes avoid escape breakage.
    const posixKey = target.identityFile.trim().replace(/\\/g, '/')
    parts.push('-i', shellQuotePosix(posixKey), '-o', 'IdentitiesOnly=yes')
  }
  return parts.join(' ')
}

export function buildSshGitRemoteUrl(target: SshTarget, remotePath: string): string {
  const safePath = assertSafeRemotePath(remotePath)
  const userPart = target.username ? `${encodeURIComponent(target.username)}@` : ''
  const hostPart = target.host.includes(':') ? `[${target.host}]` : target.host
  const port = target.port || 22
  return `ssh://${userPart}${hostPart}:${port}${safePath}`
}

function isSshKeyOrAuthFailure(stderr: string): boolean {
  return /permission denied|publickey|load key|bad permissions|no such file|could not open/i.test(
    stderr
  )
}

function execLocalGitOnce(
  cwd: string,
  args: readonly string[],
  target: SshTarget | undefined,
  timeoutMs: number
): Promise<CommandExecResult> {
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_TERMINAL_PROMPT: '0' }
  if (target) {
    env.GIT_SSH_COMMAND = buildGitSshCommand(target)
  }
  return new Promise((resolve) => {
    execFile(
      'git',
      [...args],
      {
        cwd,
        env,
        timeout: timeoutMs,
        maxBuffer: MAX_OUTPUT_BUFFER,
        windowsHide: true
      },
      (error, stdout, stderr) => {
        const code =
          error && typeof (error as NodeJS.ErrnoException & { code?: number | string }).code === 'number'
            ? Number((error as NodeJS.ErrnoException & { code?: number }).code)
            : error
              ? 1
              : 0
        resolve({ code, stdout: String(stdout ?? ''), stderr: String(stderr ?? '') })
      }
    )
  })
}

export async function runLocalGit(
  cwd: string,
  args: readonly string[],
  options?: { target?: SshTarget; timeoutMs?: number }
): Promise<CommandExecResult> {
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const readyTarget = options?.target
    ? await ensureZgfaCloudTargetKeyReady(options.target)
    : undefined
  const first = await execLocalGitOnce(cwd, args, readyTarget, timeoutMs)
  if (!readyTarget || first.code === 0 || !isSshKeyOrAuthFailure(first.stderr)) {
    return first
  }
  const refreshed = await refreshZgfaCloudTargetKey(readyTarget)
  if (!refreshed) {
    return first
  }
  return execLocalGitOnce(cwd, args, refreshed, timeoutMs)
}

function execSshOnce(
  target: SshTarget,
  remoteCommand: string,
  timeoutMs: number
): Promise<CommandExecResult> {
  const destination = target.username ? `${target.username}@${target.host}` : target.host
  const args = [...buildBaseSshArgs(target), destination, 'sh -s']
  return new Promise((resolve) => {
    const child = spawn('ssh', args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    const stdoutChunks: Buffer[] = []
    const stderrChunks: Buffer[] = []
    let stdoutBytes = 0
    let stderrBytes = 0
    let finished = false
    const timer = setTimeout(() => {
      if (!finished) {
        finished = true
        child.kill()
        resolve({ code: 124, stdout: '', stderr: 'SSH 命令执行超时' })
      }
    }, timeoutMs)

    child.stdout.on('data', (chunk: Buffer) => {
      if (stdoutBytes < MAX_OUTPUT_BUFFER) {
        stdoutChunks.push(chunk)
        stdoutBytes += chunk.length
      }
    })
    child.stderr.on('data', (chunk: Buffer) => {
      if (stderrBytes < MAX_OUTPUT_BUFFER) {
        stderrChunks.push(chunk)
        stderrBytes += chunk.length
      }
    })
    child.on('error', (error) => {
      if (!finished) {
        finished = true
        clearTimeout(timer)
        resolve({ code: 1, stdout: '', stderr: error.message })
      }
    })
    child.on('close', (code) => {
      if (!finished) {
        finished = true
        clearTimeout(timer)
        resolve({
          code: typeof code === 'number' ? code : 1,
          stdout: Buffer.concat(stdoutChunks).toString('utf8'),
          stderr: Buffer.concat(stderrChunks).toString('utf8')
        })
      }
    })
    child.stdin.on('error', () => {
      // Ignore EPIPE when remote closes early.
    })
    child.stdin.end(`${remoteCommand.replace(/\r\n/g, '\n')}\n`)
  })
}

export async function runRemoteSshCommand(
  target: SshTarget,
  remoteCommand: string,
  options?: { timeoutMs?: number }
): Promise<CommandExecResult> {
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const readyTarget = await ensureZgfaCloudTargetKeyReady(target)
  const first = await execSshOnce(readyTarget, remoteCommand, timeoutMs)
  if (first.code === 0 || !isSshKeyOrAuthFailure(first.stderr)) {
    return first
  }
  const refreshed = await refreshZgfaCloudTargetKey(readyTarget)
  if (!refreshed) {
    return first
  }
  return execSshOnce(refreshed, remoteCommand, timeoutMs)
}

function streamTarOnce(
  target: SshTarget,
  remoteCommand: string,
  tarBytes: Buffer,
  timeoutMs: number
): Promise<CommandExecResult> {
  const destination = target.username ? `${target.username}@${target.host}` : target.host
  const args = [...buildBaseSshArgs(target), destination, remoteCommand]
  return new Promise((resolve) => {
    const child = spawn('ssh', args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    const stdoutChunks: Buffer[] = []
    const stderrChunks: Buffer[] = []
    let finished = false
    const timer = setTimeout(() => {
      if (!finished) {
        finished = true
        child.kill()
        resolve({ code: 124, stdout: '', stderr: 'SSH 传输超时' })
      }
    }, timeoutMs)

    child.stdout.on('data', (chunk: Buffer) => stdoutChunks.push(chunk))
    child.stderr.on('data', (chunk: Buffer) => stderrChunks.push(chunk))
    child.on('error', (err) => {
      if (!finished) {
        finished = true
        clearTimeout(timer)
        resolve({ code: 1, stdout: '', stderr: err.message })
      }
    })
    child.on('close', (code) => {
      if (!finished) {
        finished = true
        clearTimeout(timer)
        resolve({
          code: code ?? 1,
          stdout: Buffer.concat(stdoutChunks).toString('utf8'),
          stderr: Buffer.concat(stderrChunks).toString('utf8')
        })
      }
    })
    child.stdin.end(tarBytes)
  })
}

export async function streamTarOverSsh(
  target: SshTarget,
  remoteCommand: string,
  tarBytes: Buffer,
  timeoutMs = 60_000
): Promise<CommandExecResult> {
  const readyTarget = await ensureZgfaCloudTargetKeyReady(target)
  const first = await streamTarOnce(readyTarget, remoteCommand, tarBytes, timeoutMs)
  if (first.code === 0 || !isSshKeyOrAuthFailure(first.stderr)) {
    return first
  }
  const refreshed = await refreshZgfaCloudTargetKey(readyTarget)
  if (!refreshed) {
    return first
  }
  return streamTarOnce(refreshed, remoteCommand, tarBytes, timeoutMs)
}
