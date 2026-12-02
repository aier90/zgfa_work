import { homedir } from 'node:os'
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

type SshTargetOps = {
  addTarget: (input: SshTargetCreateInput) => SshTargetAddResult
  updateTarget: (id: string, updates: SshTargetUpdateInput) => SshTarget | null
}

function zgfaManagedKeyPath(instanceId: number): string {
  return join(homedir(), '.ssh', 'zgfa', `ecs-${instanceId}.pem`)
}

function writeManagedKeyFile(instanceId: number, privateKey: string): string {
  const keyPath = zgfaManagedKeyPath(instanceId)
  // OpenSSH requires a trailing newline and owner-only permissions on private key files.
  const normalized = `${privateKey.replace(/\r\n/g, '\n').trimEnd()}\n`
  writeSecureFile(keyPath, normalized, { durable: true })
  return keyPath
}

function commitZgfaCloudTarget(
  payload: ZgfaCloudEcsKeyPayload,
  upgradedToKey: boolean,
  ops: SshTargetOps
): ZgfaCloudEcsImportResult {
  const store = getSshTargetRegistryStore()
  if (!store) {
    return { ok: false, code: 'registry_unavailable', message: 'SSH 主机存储尚未就绪' }
  }
  const identityFile = writeManagedKeyFile(payload.id, payload.privateKey)
  const label = payload.instanceName || `众高云 ${payload.host}`
  const existing = store.listTargets().find(
    (target) =>
      target.source !== 'ssh-config' &&
      (target.identityFile === identityFile ||
        (target.host === payload.host &&
          target.port === payload.port &&
          target.username === payload.username))
  )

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
  ops: SshTargetOps
): Promise<ZgfaCloudEcsImportResult> {
  if (!Number.isInteger(instanceId) || instanceId <= 0) {
    return { ok: false, code: 'invalid_instance_id', message: '服务器实例参数无效' }
  }
  const res = await fetchZgfaCloudEcsKey(getProfileUserDataPath(), instanceId)
  if (!res.ok) {
    return res
  }
  try {
    return commitZgfaCloudTarget(res.data, false, ops)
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
  ops: SshTargetOps
): Promise<ZgfaCloudEcsImportResult> {
  if (!Number.isInteger(instanceId) || instanceId <= 0) {
    return { ok: false, code: 'invalid_instance_id', message: '服务器实例参数无效' }
  }
  const res = await enableZgfaCloudEcsKey(getProfileUserDataPath(), instanceId)
  if (!res.ok) {
    return res
  }
  try {
    return commitZgfaCloudTarget(res.data, true, ops)
  } catch (error) {
    return {
      ok: false,
      code: 'key_write_failed',
      message: error instanceof Error ? `保存本机密钥文件失败：${error.message}` : '保存本机密钥文件失败'
    }
  }
}
