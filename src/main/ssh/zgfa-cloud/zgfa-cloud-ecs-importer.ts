import { execFileSync } from 'node:child_process'
import { homedir, userInfo } from 'node:os'
import { join } from 'node:path'
import { writeSecureFile } from '../../../shared/secure-storage/secure-file'
import type {
  SshTarget,
  SshTargetAddResult,
  SshTargetCreateInput,
  SshTargetUpdateInput
} from '../../../shared/remote-runtime/ssh/ssh-types'
import type {
  ZgfaCloudEcsImportResult,
  ZgfaCloudEcsListResult
} from '../../../shared/remote-runtime/ssh/zgfa-cloud-ecs-types'
import { getProfileUserDataPath } from '../../orca-profiles/profile-storage-paths'
import { getSshTargetRegistryStore } from '../targets/ssh-target-registry'
import {
  enableZgfaCloudEcsKey,
  fetchZgfaCloudEcsKey,
  listZgfaCloudEcsInstances,
  type ZgfaCloudEcsKeyPayload
} from './zgfa-cloud-ecs-client'
import { upsertZgfaSshConfigHost } from './zgfa-cloud-ssh-config-sync'

export type ZgfaSshTargetOps = {
  addTarget: (input: SshTargetCreateInput) => SshTargetAddResult
  updateTarget: (id: string, updates: SshTargetUpdateInput) => SshTarget | null
}

export function zgfaManagedKeyPath(instanceId: number): string {
  return join(homedir(), '.ssh', 'zgfa', `ecs-${instanceId}.pem`)
}

function hardenWindowsKeyPermissionsFallback(keyPath: string): void {
  if (process.platform !== 'win32') {
    return
  }
  const username =
    process.env.USERNAME ||
    (() => {
      try {
        return userInfo().username
      } catch {
        return ''
      }
    })()
  const grantArgs = [
    '/inheritance:r',
    '/grant:r',
    '*S-1-5-18:(F)',
    '*S-1-5-32-544:(F)',
    ...(username ? [`${username}:(F)`] : [])
  ]
  try {
    execFileSync('icacls', [keyPath, ...grantArgs], {
      windowsHide: true,
      stdio: 'ignore',
      timeout: 5_000
    })
  } catch (error) {
    console.warn('[zgfa-cloud-ssh] icacls key permission hardening failed:', error)
  }
}

export function writeManagedKeyFile(instanceId: number, privateKey: string): string {
  const keyPath = zgfaManagedKeyPath(instanceId)
  // OpenSSH requires a trailing newline and owner-only permissions on private key files.
  const normalized = `${privateKey.replace(/\r\n/g, '\n').trimEnd()}\n`
  const restricted = writeSecureFile(keyPath, normalized, { durable: true })
  if (!restricted && process.platform === 'win32') {
    hardenWindowsKeyPermissionsFallback(keyPath)
  }
  return keyPath
}

function findMatchingExistingTarget(
  targets: readonly SshTarget[],
  payload: ZgfaCloudEcsKeyPayload,
  identityFile: string
): SshTarget | undefined {
  const normKey = identityFile.replace(/\\/g, '/').toLowerCase()
  const keySuffix = `/ecs-${payload.id}.pem`
  return targets.find((target) => {
    if (target.source === 'ssh-config') {
      return false
    }
    const existingKey = target.identityFile?.replace(/\\/g, '/').toLowerCase() ?? ''
    if (existingKey && (existingKey === normKey || existingKey.endsWith(keySuffix))) {
      return true
    }
    if (target.host !== payload.host) {
      return false
    }
    if (target.port === payload.port && target.username === payload.username) {
      return true
    }
    // Upgrade legacy password-mode target (e.g. root@ip:22) for the same ZGFA ECS in place.
    return (
      !existingKey ||
      existingKey.includes('/.ssh/zgfa/ecs-') ||
      (Boolean(payload.instanceName) && target.label === payload.instanceName)
    )
  })
}

async function commitZgfaCloudTarget(
  payload: ZgfaCloudEcsKeyPayload,
  upgradedToKey: boolean,
  ops: ZgfaSshTargetOps
): Promise<ZgfaCloudEcsImportResult> {
  const store = getSshTargetRegistryStore()
  if (!store) {
    return { ok: false, code: 'registry_unavailable', message: 'SSH 主机存储尚未就绪' }
  }
  const identityFile = writeManagedKeyFile(payload.id, payload.privateKey)
  await upsertZgfaSshConfigHost({
    host: payload.host,
    username: payload.username,
    port: payload.port,
    identityFile
  })
  const label = payload.instanceName || `众高云 ${payload.host}`
  const existing = findMatchingExistingTarget(store.listTargets(), payload, identityFile)

  if (existing) {
    const updated = ops.updateTarget(existing.id, {
      label,
      host: payload.host,
      port: payload.port,
      username: payload.username,
      identityFile,
      identitiesOnly: true
    })
    if (!updated) {
      return { ok: false, code: 'update_failed', message: '更新已存在的众高云主机配置失败' }
    }
    return {
      ok: true,
      target: updated,
      repoReadoptions: [],
      upgradedToKey,
      identityFile,
      updatedExisting: true,
      ...(payload.message ? { message: payload.message } : {})
    }
  }

  const added = ops.addTarget({
    label,
    host: payload.host,
    port: payload.port,
    username: payload.username,
    identityFile,
    identitiesOnly: true,
    source: 'manual'
  })
  return {
    ok: true,
    target: added.target,
    repoReadoptions: added.repoReadoptions,
    upgradedToKey,
    identityFile,
    updatedExisting: false,
    ...(payload.message ? { message: payload.message } : {})
  }
}

export async function listZgfaCloudHosts(): Promise<ZgfaCloudEcsListResult> {
  const res = await listZgfaCloudEcsInstances(getProfileUserDataPath())
  if (!res.ok) {
    return res
  }
  return {
    ok: true,
    vaultReady: res.data.vaultReady,
    instances: res.data.instances
  }
}

export async function importZgfaCloudHost(
  instanceId: number,
  ops: ZgfaSshTargetOps
): Promise<ZgfaCloudEcsImportResult> {
  if (!Number.isInteger(instanceId) || instanceId <= 0) {
    return { ok: false, code: 'invalid_instance_id', message: '服务器实例参数无效' }
  }
  const res = await fetchZgfaCloudEcsKey(getProfileUserDataPath(), instanceId)
  if (!res.ok) {
    return res
  }
  try {
    return await commitZgfaCloudTarget(res.data, false, ops)
  } catch (error) {
    return {
      ok: false,
      code: 'key_write_failed',
      message: error instanceof Error ? `保存本机密钥文件失败：${error.message}` : '保存本机密钥文件失败'
    }
  }
}

export async function upgradeAndImportZgfaCloudHost(
  instanceId: number,
  ops: ZgfaSshTargetOps
): Promise<ZgfaCloudEcsImportResult> {
  if (!Number.isInteger(instanceId) || instanceId <= 0) {
    return { ok: false, code: 'invalid_instance_id', message: '服务器实例参数无效' }
  }
  const res = await enableZgfaCloudEcsKey(getProfileUserDataPath(), instanceId)
  if (!res.ok) {
    return res
  }
  try {
    return await commitZgfaCloudTarget(res.data, true, ops)
  } catch (error) {
    return {
      ok: false,
      code: 'key_write_failed',
      message: error instanceof Error ? `保存本机密钥文件失败：${error.message}` : '保存本机密钥文件失败'
    }
  }
}
