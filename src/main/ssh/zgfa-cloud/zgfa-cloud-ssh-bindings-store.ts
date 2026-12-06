import { mkdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type {
  BotSshPermissionMode,
  BotZgfaCloudSshBinding,
  ProjectCloudSyncMode,
  ProjectZgfaCloudBinding
} from '../../../shared/remote-runtime/ssh/zgfa-cloud-ssh-bindings-types'
import { durableWriteTempPath, writeFileDurable } from '../../filesystem/durable-file-write'
import { getProfileUserDataPath } from '../../orca-profiles/profile-storage-paths'

const STORE_FILENAME = 'zgfa-cloud-ssh-bindings.json'

type BindingsFilePayload = {
  version: 1
  botBindings: Record<string, BotZgfaCloudSshBinding[]>
  projectBindings: Record<string, ProjectZgfaCloudBinding>
}

const payloadCache = new Map<string, BindingsFilePayload>()
const pendingLoads = new Map<string, Promise<BindingsFilePayload>>()

function emptyPayload(): BindingsFilePayload {
  return { version: 1, botBindings: {}, projectBindings: {} }
}

function resolveStorePath(userDataPath?: string): string {
  return join(userDataPath ?? getProfileUserDataPath(), STORE_FILENAME)
}

function isPermissionMode(value: unknown): value is BotSshPermissionMode {
  return value === 'readonly' || value === 'standard' || value === 'full'
}

function isSyncMode(value: unknown): value is ProjectCloudSyncMode {
  return value === 'git' || value === 'live'
}

function normalizeBotBinding(raw: unknown): BotZgfaCloudSshBinding | null {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const r = raw as Record<string, unknown>
  const targetId = typeof r.targetId === 'string' ? r.targetId.trim() : ''
  if (!targetId) {
    return null
  }
  return {
    targetId,
    permission: isPermissionMode(r.permission) ? r.permission : 'standard',
    addedAt: typeof r.addedAt === 'number' && Number.isFinite(r.addedAt) ? r.addedAt : Date.now()
  }
}

function normalizeProjectBinding(raw: unknown): ProjectZgfaCloudBinding | null {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const r = raw as Record<string, unknown>
  const repoId = typeof r.repoId === 'string' ? r.repoId.trim() : ''
  const localPath = typeof r.localPath === 'string' ? r.localPath.trim() : ''
  const targetId = typeof r.targetId === 'string' ? r.targetId.trim() : ''
  const remotePath = typeof r.remotePath === 'string' ? r.remotePath.trim() : ''
  const branch = typeof r.branch === 'string' && r.branch.trim() ? r.branch.trim() : 'main'
  if (!repoId || !localPath || !targetId || !remotePath) {
    return null
  }
  return {
    repoId,
    localPath,
    targetId,
    remotePath,
    branch,
    syncMode: isSyncMode(r.syncMode) ? r.syncMode : 'git',
    ...(typeof r.lastSyncAt === 'number' ? { lastSyncAt: r.lastSyncAt } : {}),
    ...(typeof r.lastSyncCommit === 'string' ? { lastSyncCommit: r.lastSyncCommit } : {}),
    ...(typeof r.lastSyncError === 'string' || r.lastSyncError === null
      ? { lastSyncError: r.lastSyncError }
      : {}),
    updatedAt:
      typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt) ? r.updatedAt : Date.now()
  }
}

function parseBindingsPayload(rawText: string): BindingsFilePayload {
  const parsed = JSON.parse(rawText) as Partial<BindingsFilePayload>
  const botBindings: Record<string, BotZgfaCloudSshBinding[]> = {}
  if (parsed.botBindings && typeof parsed.botBindings === 'object') {
    for (const [botId, entries] of Object.entries(parsed.botBindings)) {
      if (!Array.isArray(entries)) {
        continue
      }
      const cleaned = entries
        .map(normalizeBotBinding)
        .filter((item): item is BotZgfaCloudSshBinding => item !== null)
      if (cleaned.length > 0) {
        botBindings[botId] = cleaned
      }
    }
  }
  const projectBindings: Record<string, ProjectZgfaCloudBinding> = {}
  if (parsed.projectBindings && typeof parsed.projectBindings === 'object') {
    for (const [repoId, entry] of Object.entries(parsed.projectBindings)) {
      const cleaned = normalizeProjectBinding(entry)
      if (cleaned) {
        projectBindings[repoId] = cleaned
      }
    }
  }
  return { version: 1, botBindings, projectBindings }
}

async function readBindingsFile(userDataPath?: string): Promise<BindingsFilePayload> {
  const filePath = resolveStorePath(userDataPath)
  const cached = payloadCache.get(filePath)
  if (cached) {
    return cached
  }
  const inflight = pendingLoads.get(filePath)
  if (inflight) {
    return inflight
  }
  const loader = (async () => {
    try {
      const raw = await readFile(filePath, 'utf8')
      const loaded = parseBindingsPayload(raw)
      payloadCache.set(filePath, loaded)
      return loaded
    } catch {
      const fallback = emptyPayload()
      payloadCache.set(filePath, fallback)
      return fallback
    } finally {
      pendingLoads.delete(filePath)
    }
  })()
  pendingLoads.set(filePath, loader)
  return loader
}

async function writeBindingsFile(
  payload: BindingsFilePayload,
  userDataPath?: string
): Promise<void> {
  const filePath = resolveStorePath(userDataPath)
  payloadCache.set(filePath, payload)
  await mkdir(dirname(filePath), { recursive: true, mode: 0o700 })
  await writeFileDurable(
    durableWriteTempPath(filePath),
    filePath,
    `${JSON.stringify(payload, null, 2)}\n`,
    0o600
  )
}

export async function preloadZgfaCloudSshBindings(userDataPath?: string): Promise<void> {
  await readBindingsFile(userDataPath)
}

export function getCachedBotZgfaCloudSshBindings(
  botId: string,
  userDataPath?: string
): BotZgfaCloudSshBinding[] {
  try {
    const payload = payloadCache.get(resolveStorePath(userDataPath))
    return payload?.botBindings[botId] ?? []
  } catch {
    return []
  }
}

export async function getBotZgfaCloudSshBindings(
  botId: string,
  userDataPath?: string
): Promise<BotZgfaCloudSshBinding[]> {
  const payload = await readBindingsFile(userDataPath)
  return payload.botBindings[botId] ?? []
}

export async function setBotZgfaCloudSshBindings(
  botId: string,
  bindings: readonly BotZgfaCloudSshBinding[],
  userDataPath?: string
): Promise<BotZgfaCloudSshBinding[]> {
  const payload = await readBindingsFile(userDataPath)
  const deduped = new Map<string, BotZgfaCloudSshBinding>()
  for (const item of bindings) {
    const normalized = normalizeBotBinding(item)
    if (normalized) {
      deduped.set(normalized.targetId, normalized)
    }
  }
  const next = Array.from(deduped.values())
  if (next.length === 0) {
    delete payload.botBindings[botId]
  } else {
    payload.botBindings[botId] = next
  }
  await writeBindingsFile(payload, userDataPath)
  return next
}

export async function getProjectZgfaCloudBinding(
  repoId: string,
  userDataPath?: string
): Promise<ProjectZgfaCloudBinding | null> {
  const payload = await readBindingsFile(userDataPath)
  return payload.projectBindings[repoId] ?? null
}

export async function listProjectZgfaCloudBindings(
  userDataPath?: string
): Promise<ProjectZgfaCloudBinding[]> {
  const payload = await readBindingsFile(userDataPath)
  return Object.values(payload.projectBindings)
}

export async function saveProjectZgfaCloudBinding(
  binding: ProjectZgfaCloudBinding,
  userDataPath?: string
): Promise<ProjectZgfaCloudBinding> {
  const payload = await readBindingsFile(userDataPath)
  const next: ProjectZgfaCloudBinding = { ...binding, updatedAt: Date.now() }
  payload.projectBindings[next.repoId] = next
  await writeBindingsFile(payload, userDataPath)
  return next
}

export async function removeProjectZgfaCloudBinding(
  repoId: string,
  userDataPath?: string
): Promise<boolean> {
  const payload = await readBindingsFile(userDataPath)
  if (!payload.projectBindings[repoId]) {
    return false
  }
  delete payload.projectBindings[repoId]
  await writeBindingsFile(payload, userDataPath)
  return true
}

export async function removeAllZgfaBindingsForTarget(
  targetId: string,
  userDataPath?: string
): Promise<{ affectedBotIds: string[]; removedRepoIds: string[] }> {
  const payload = await readBindingsFile(userDataPath)
  const affectedBotIds: string[] = []
  const removedRepoIds: string[] = []

  for (const [botId, entries] of Object.entries(payload.botBindings)) {
    const remaining = entries.filter((entry) => entry.targetId !== targetId)
    if (remaining.length !== entries.length) {
      affectedBotIds.push(botId)
      if (remaining.length === 0) {
        delete payload.botBindings[botId]
      } else {
        payload.botBindings[botId] = remaining
      }
    }
  }
  for (const [repoId, binding] of Object.entries(payload.projectBindings)) {
    if (binding.targetId === targetId) {
      removedRepoIds.push(repoId)
      delete payload.projectBindings[repoId]
    }
  }
  if (affectedBotIds.length > 0 || removedRepoIds.length > 0) {
    await writeBindingsFile(payload, userDataPath)
  }
  return { affectedBotIds, removedRepoIds }
}
