import { watch, type FSWatcher } from 'node:fs'
import { access, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { ProjectCloudSyncResult } from '../../../shared/remote-runtime/ssh/zgfa-cloud-ssh-bindings-types'
import { getSshTargetRegistryStore } from '../targets/ssh-target-registry'
import { runLocalGit, shellQuotePosix, streamTarOverSsh } from './zgfa-cloud-ssh-command'
import {
  getProjectZgfaCloudBinding,
  listProjectZgfaCloudBindings,
  saveProjectZgfaCloudBinding
} from './zgfa-cloud-ssh-bindings-store'

const LIVE_SYNC_DEBOUNCE_MS = 800
const MAX_SINGLE_FILE_BYTES = 16 * 1024 * 1024
const MAX_TOTAL_TAR_BYTES = 48 * 1024 * 1024

function isProtectedPath(relPosix: string): boolean {
  const parts = relPosix.split('/')
  if (parts.some((p) => p === '.git' || p === 'node_modules' || p === '..')) {
    return true
  }
  const base = parts.at(-1) ?? ''
  return base === '.env' || base === '.user.ini' || (base.startsWith('.env.') && base !== '.env.example')
}

function buildTarHeader(name: string, size: number, mtimeSec: number): Buffer {
  const header = Buffer.alloc(512, 0)
  const nameBytes = Buffer.from(name, 'utf8')
  if (nameBytes.length <= 100) {
    nameBytes.copy(header, 0)
  } else {
    const slashIdx = name.lastIndexOf('/')
    if (slashIdx <= 0) {
      throw new Error(`文件路径过长，无法打包实时同步：${name}`)
    }
    const prefix = Buffer.from(name.slice(0, slashIdx), 'utf8')
    const suffix = Buffer.from(name.slice(slashIdx + 1), 'utf8')
    if (prefix.length > 155 || suffix.length > 100) {
      throw new Error(`文件路径超出 USTAR 长度限制：${name}`)
    }
    suffix.copy(header, 0)
    prefix.copy(header, 345)
  }
  header.write('0000644\0', 100, 'ascii')
  header.write('0000000\0', 108, 'ascii')
  header.write('0000000\0', 116, 'ascii')
  header.write(`${size.toString(8).padStart(11, '0')}\0`, 124, 'ascii')
  header.write(`${Math.floor(mtimeSec).toString(8).padStart(11, '0')}\0`, 136, 'ascii')
  header.fill(0x20, 148, 156)
  header.write('0', 156, 'ascii')
  header.write('ustar\0', 257, 'ascii')
  header.write('00', 263, 'ascii')
  let checksum = 0
  for (let i = 0; i < 512; i += 1) {
    checksum += header[i]
  }
  header.write(`${checksum.toString(8).padStart(6, '0')}\0 `, 148, 'ascii')
  return header
}

async function packFilesToTar(
  localPath: string,
  relFiles: readonly string[]
): Promise<{ tarBuf: Buffer; packedCount: number }> {
  const chunks: Buffer[] = []
  let totalBytes = 0
  let packedCount = 0
  for (const rel of relFiles) {
    if (isProtectedPath(rel)) {
      continue
    }
    const full = join(localPath, rel)
    const st = await stat(full).catch(() => null)
    if (!st || !st.isFile() || st.size > MAX_SINGLE_FILE_BYTES) {
      continue
    }
    totalBytes += st.size
    if (totalBytes > MAX_TOTAL_TAR_BYTES) {
      throw new Error('实时同步文件总大小超过 48 MB 限制，请使用 Git 同步')
    }
    const content = await readFile(full)
    chunks.push(buildTarHeader(rel, content.length, st.mtimeMs / 1000))
    chunks.push(content)
    const pad = (512 - (content.length % 512)) % 512
    if (pad > 0) {
      chunks.push(Buffer.alloc(pad, 0))
    }
    packedCount += 1
  }
  chunks.push(Buffer.alloc(1024, 0))
  return { tarBuf: Buffer.concat(chunks), packedCount }
}

export async function syncProjectFilesLiveOnce(repoId: string): Promise<ProjectCloudSyncResult> {
  const binding = await getProjectZgfaCloudBinding(repoId)
  if (!binding) {
    return { ok: false, code: 'not_bound', message: '该项目尚未关联众高云主机' }
  }
  const target = getSshTargetRegistryStore()?.getTarget(binding.targetId) ?? null
  if (!target) {
    return { ok: false, code: 'target_missing', message: '关联的众高云主机配置不存在' }
  }
  // Use git status to sync only modified & untracked non-ignored files for fast incremental pushes.
  const listRes = await runLocalGit(binding.localPath, [
    'ls-files',
    '--modified',
    '--others',
    '--exclude-standard',
    '-z'
  ])
  if (listRes.code !== 0) {
    return { ok: false, code: 'git_list_failed', message: `读取本地变更文件失败：${listRes.stderr}` }
  }
  const files = listRes.stdout
    .split('\0')
    .map((f) => f.replace(/\\/g, '/').trim())
    .filter((f) => f.length > 0 && !isProtectedPath(f))

  if (files.length === 0) {
    return { ok: true, action: 'live', binding, message: '本地无新增或修改文件需要实时同步' }
  }

  let packed: { tarBuf: Buffer; packedCount: number }
  try {
    packed = await packFilesToTar(binding.localPath, files)
  } catch (err) {
    return { ok: false, code: 'pack_failed', message: err instanceof Error ? err.message : String(err) }
  }
  if (packed.packedCount === 0) {
    return { ok: true, action: 'live', binding, message: '本地无新增或修改文件需要实时同步' }
  }
  const qPath = shellQuotePosix(binding.remotePath)
  const sshRes = await streamTarOverSsh(
    target,
    `mkdir -p ${qPath} && tar -xf - -C ${qPath}`,
    packed.tarBuf
  )
  if (sshRes.code !== 0) {
    const errMsg = sshRes.stderr.trim() || '实时同步到云端失败'
    await saveProjectZgfaCloudBinding({ ...binding, lastSyncError: errMsg })
    return { ok: false, code: 'live_sync_failed', message: errMsg }
  }
  const updated = await saveProjectZgfaCloudBinding({
    ...binding,
    lastSyncAt: Date.now(),
    lastSyncError: null
  })
  return {
    ok: true,
    action: 'live',
    binding: updated,
    message: `已实时同步 ${packed.packedCount} 个变更文件到云端`
  }
}

type ActiveWatcher = {
  watcher: FSWatcher
  timer: ReturnType<typeof setTimeout> | null
  inFlight: boolean
  pendingAgain: boolean
}

const activeWatchers = new Map<string, ActiveWatcher>()

export function stopProjectLiveSyncWatcher(repoId: string): void {
  const active = activeWatchers.get(repoId)
  if (!active) {
    return
  }
  activeWatchers.delete(repoId)
  if (active.timer) {
    clearTimeout(active.timer)
  }
  try {
    active.watcher.close()
  } catch {
    // ignore close failures
  }
}

export async function reconcileProjectLiveSyncWatcher(repoId: string): Promise<void> {
  stopProjectLiveSyncWatcher(repoId)
  const binding = await getProjectZgfaCloudBinding(repoId)
  if (!binding || binding.syncMode !== 'live') {
    return
  }
  const pathAccessible = await access(binding.localPath).then(
    () => true,
    () => false
  )
  if (!pathAccessible) {
    return
  }
  try {
    const trigger = (): void => {
      const state = activeWatchers.get(repoId)
      if (!state) {
        return
      }
      if (state.inFlight) {
        state.pendingAgain = true
        return
      }
      state.inFlight = true
      void syncProjectFilesLiveOnce(repoId).finally(() => {
        const cur = activeWatchers.get(repoId)
        if (!cur) {
          return
        }
        cur.inFlight = false
        if (cur.pendingAgain) {
          cur.pendingAgain = false
          cur.timer = setTimeout(trigger, LIVE_SYNC_DEBOUNCE_MS)
        }
      })
    }

    const watcher = watch(binding.localPath, { recursive: true }, (_event, filename) => {
      const rel = typeof filename === 'string' ? filename.replace(/\\/g, '/') : ''
      if (rel && isProtectedPath(rel)) {
        return
      }
      const state = activeWatchers.get(repoId)
      if (!state) {
        return
      }
      if (state.timer) {
        clearTimeout(state.timer)
      }
      state.timer = setTimeout(trigger, LIVE_SYNC_DEBOUNCE_MS)
    })
    activeWatchers.set(repoId, { watcher, timer: null, inFlight: false, pendingAgain: false })
  } catch {
    // non-fatal if OS watcher limit reached
  }
}

export async function startAllProjectLiveSyncWatchers(): Promise<void> {
  const bindings = await listProjectZgfaCloudBindings()
  for (const binding of bindings) {
    if (binding.syncMode === 'live') {
      await reconcileProjectLiveSyncWatcher(binding.repoId)
    }
  }
}

export function stopAllProjectLiveSyncWatchers(): void {
  for (const repoId of Array.from(activeWatchers.keys())) {
    stopProjectLiveSyncWatcher(repoId)
  }
}
