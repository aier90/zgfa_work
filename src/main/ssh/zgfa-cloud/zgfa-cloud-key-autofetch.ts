import { stat } from 'node:fs/promises'
import type { SshTarget } from '../../../shared/remote-runtime/ssh/ssh-types'
import type { ZgfaCloudEcsInstance } from '../../../shared/remote-runtime/ssh/zgfa-cloud-ecs-types'
import { normalizeSshConfigAlias } from '../../../shared/remote-runtime/ssh/ssh-config-alias'
import { getProfileUserDataPath } from '../../orca-profiles/profile-storage-paths'
import { resolveSshConfigHomePath } from '../config/ssh-config-path-expansion'
import {
  getRegisteredSshTargetMutations,
  getSshTargetRegistryStore
} from '../targets/ssh-target-registry'
import { fetchZgfaCloudEcsKey, listZgfaCloudEcsInstances } from './zgfa-cloud-ecs-client'
import {
  importZgfaCloudHost,
  writeManagedKeyFile,
  zgfaManagedKeyPath,
  type ZgfaSshTargetOps
} from './zgfa-cloud-ecs-importer'
import { upsertZgfaSshConfigHost } from './zgfa-cloud-ssh-config-sync'

const CLOUD_LIST_CACHE_TTL_MS = 60_000
const ZGFA_KEY_PATTERN = /(?:^|[\\/])zgfa[\\/]ecs-(\d+)\.pem$/i

let cachedInstances: { fetchedAt: number; instances: ZgfaCloudEcsInstance[] } | null = null
const ensuredConfigKeys = new Set<string>()
const inFlightEnsureByTarget = new Map<string, Promise<SshTarget>>()
let inFlightBackgroundSync: Promise<void> | null = null

export function parseZgfaManagedInstanceId(identityFile: string | undefined): number | null {
  if (!identityFile) {
    return null
  }
  const match = ZGFA_KEY_PATTERN.exec(identityFile.trim())
  if (!match) {
    return null
  }
  const id = Number.parseInt(match[1], 10)
  return Number.isInteger(id) && id > 0 ? id : null
}

async function hasReadableKeyFile(identityFile: string | undefined): Promise<boolean> {
  const trimmed = identityFile?.trim()
  if (!trimmed) {
    return false
  }
  try {
    const info = await stat(resolveSshConfigHomePath(trimmed))
    return info.isFile() && info.size > 0
  } catch {
    return false
  }
}

async function getCloudInstances(forceRefresh: boolean): Promise<ZgfaCloudEcsInstance[]> {
  if (
    !forceRefresh &&
    cachedInstances &&
    Date.now() - cachedInstances.fetchedAt < CLOUD_LIST_CACHE_TTL_MS
  ) {
    return cachedInstances.instances
  }
  const res = await listZgfaCloudEcsInstances(getProfileUserDataPath())
  if (!res.ok) {
    return cachedInstances?.instances ?? []
  }
  cachedInstances = { fetchedAt: Date.now(), instances: res.data.instances }
  return res.data.instances
}

function resolveTargetOps(): ZgfaSshTargetOps | null {
  try {
    const mutations = getRegisteredSshTargetMutations()
    return { addTarget: mutations.add, updateTarget: mutations.update }
  } catch {
    const store = getSshTargetRegistryStore()
    if (!store) {
      return null
    }
    return {
      addTarget: (input) => ({ target: store.addTarget(input), repoReadoptions: [] }),
      updateTarget: (id, updates) => store.updateTarget(id, updates)
    }
  }
}

async function ensureConfigEntryOnce(target: SshTarget): Promise<void> {
  if (!target.host || !target.identityFile) {
    return
  }
  const signature = `${target.host}|${target.username || 'ecsuser'}|${target.port || 1993}|${target.identityFile}`
  if (ensuredConfigKeys.has(signature)) {
    return
  }
  await upsertZgfaSshConfigHost({
    host: target.host,
    username: target.username || 'ecsuser',
    port: target.port || 1993,
    identityFile: target.identityFile
  })
  ensuredConfigKeys.add(signature)
}

export function resetZgfaCloudKeyAutofetchCache(): void {
  cachedInstances = null
  ensuredConfigKeys.clear()
}

async function runEnsureZgfaCloudTargetKeyReady(
  target: SshTarget,
  forceRefresh: boolean
): Promise<{ target: SshTarget; fetched: boolean }> {
  const parsedInstanceId = parseZgfaManagedInstanceId(target.identityFile)
  const keyReadable = await hasReadableKeyFile(target.identityFile)

  if (!forceRefresh && keyReadable) {
    if (parsedInstanceId !== null) {
      await ensureConfigEntryOnce(target)
    }
    return { target, fetched: false }
  }

  let instanceId = parsedInstanceId
  if (instanceId === null) {
    const instances = await getCloudInstances(forceRefresh)
    const matched = instances.find(
      (inst) =>
        !inst.isWindows &&
        inst.hasManagedKey &&
        inst.loginAuth === 'key' &&
        Boolean(inst.publicIp) &&
        inst.publicIp === target.host
    )
    if (!matched) {
      return { target, fetched: false }
    }
    instanceId = matched.id
  }

  const res = await fetchZgfaCloudEcsKey(getProfileUserDataPath(), instanceId)
  if (!res.ok) {
    return { target, fetched: false }
  }

  let identityFile: string
  try {
    identityFile = writeManagedKeyFile(res.data.id, res.data.privateKey)
  } catch {
    return { target, fetched: false }
  }

  await upsertZgfaSshConfigHost({
    host: res.data.host,
    username: res.data.username,
    port: res.data.port,
    identityFile
  })

  const ops = resolveTargetOps()
  const updated = ops?.updateTarget(target.id, {
    host: res.data.host,
    port: res.data.port,
    username: res.data.username,
    identityFile,
    identitiesOnly: true
  })
  return {
    target:
      updated ?? {
        ...target,
        host: res.data.host,
        port: res.data.port,
        username: res.data.username,
        identityFile,
        identitiesOnly: true
      },
    fetched: true
  }
}

/** Ensures a ZGFA Cloud SSH target has its private key on disk and in ~/.ssh/config before dialing. */
export function ensureZgfaCloudTargetKeyReady(
  target: SshTarget,
  options?: { forceRefresh?: boolean }
): Promise<SshTarget> {
  const forceRefresh = options?.forceRefresh === true
  const key = `${target.id}:${forceRefresh ? 'refresh' : 'ensure'}`
  const existing = inFlightEnsureByTarget.get(key)
  if (existing) {
    return existing
  }
  const promise = runEnsureZgfaCloudTargetKeyReady(target, forceRefresh)
    .then((result) => result.target)
    .catch(() => target)
    .finally(() => {
      if (inFlightEnsureByTarget.get(key) === promise) {
        inFlightEnsureByTarget.delete(key)
      }
    })
  inFlightEnsureByTarget.set(key, promise)
  return promise
}

/** Refreshes a ZGFA Cloud managed key after an auth failure; returns null for non-ZGFA hosts or fetch errors. */
export async function refreshZgfaCloudTargetKey(target: SshTarget): Promise<SshTarget | null> {
  try {
    const result = await runEnsureZgfaCloudTargetKeyReady(target, true)
    return result.fetched ? result.target : null
  } catch {
    return null
  }
}

async function runAutoSyncZgfaCloudManagedHosts(): Promise<void> {
  const store = getSshTargetRegistryStore()
  const ops = resolveTargetOps()
  if (!store || !ops) {
    return
  }
  const res = await listZgfaCloudEcsInstances(getProfileUserDataPath())
  if (!res.ok) {
    return
  }
  cachedInstances = { fetchedAt: Date.now(), instances: res.data.instances }
  const suppressed = new Set(
    store.listSuppressedSshConfigAliases().map((alias) => normalizeSshConfigAlias(alias))
  )

  for (const inst of res.data.instances) {
    if (inst.isWindows || !inst.hasManagedKey || inst.loginAuth !== 'key' || !inst.publicIp) {
      continue
    }
    const expectedKey = zgfaManagedKeyPath(inst.id)
    const keySuffix = `/ecs-${inst.id}.pem`
    const existing = store.listTargets().find((t) => {
      if (t.source === 'ssh-config') {
        return false
      }
      const normKey = t.identityFile?.replace(/\\/g, '/').toLowerCase() ?? ''
      if (normKey.endsWith(keySuffix)) {
        return true
      }
      if (t.host !== inst.publicIp) {
        return false
      }
      return (
        !normKey ||
        normKey.includes('/.ssh/zgfa/ecs-') ||
        (t.port === inst.loginPort && t.username === inst.loginUser) ||
        (Boolean(inst.instanceName) && t.label === inst.instanceName)
      )
    })

    if (existing) {
      const keyOk =
        existing.identityFile?.replace(/\\/g, '/').toLowerCase().endsWith(keySuffix) &&
        (await hasReadableKeyFile(existing.identityFile)) &&
        existing.host === inst.publicIp &&
        existing.port === inst.loginPort &&
        existing.username === inst.loginUser
      if (keyOk) {
        await ensureConfigEntryOnce(existing)
        continue
      }
      await importZgfaCloudHost(inst.id, ops)
      continue
    }

    if (suppressed.has(normalizeSshConfigAlias(inst.publicIp))) {
      continue
    }
    if (await hasReadableKeyFile(expectedKey)) {
      const added = ops.addTarget({
        label: inst.instanceName || `众高云 ${inst.publicIp}`,
        host: inst.publicIp,
        port: inst.loginPort,
        username: inst.loginUser,
        identityFile: expectedKey,
        identitiesOnly: true,
        source: 'manual'
      })
      await ensureConfigEntryOnce(added.target)
      continue
    }
    await importZgfaCloudHost(inst.id, ops)
  }
}

/** Silently provisions local keys and ~/.ssh/config entries for ready ZGFA Cloud ECS instances. */
export function autoSyncZgfaCloudManagedHosts(): Promise<void> {
  if (inFlightBackgroundSync) {
    return inFlightBackgroundSync
  }
  const promise = runAutoSyncZgfaCloudManagedHosts()
    .catch((error) => {
      console.warn('[zgfa-cloud-ssh] background host sync skipped:', error)
    })
    .finally(() => {
      if (inFlightBackgroundSync === promise) {
        inFlightBackgroundSync = null
      }
    })
  inFlightBackgroundSync = promise
  return promise
}
