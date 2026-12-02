import type { ZgfaCloudEcsInstance } from '../../../shared/remote-runtime/ssh/zgfa-cloud-ecs-types'
import { getMainHttpClient } from '../../network/http-client'
import { ensureActiveOrcaProfile } from '../../orca-profiles/profile-index-store'
import { readCloudSession } from '../../orca-profiles/cloud-session/profile-cloud-session-owner'
import {
  buildZgfaDeviceMeta,
  getZgfaAuthEndpoints
} from '../../orca-profiles/zgfa-auth/zgfa-auth-config'

const LIST_TIMEOUT_MS = 20_000
const FETCH_KEY_TIMEOUT_MS = 20_000
// Server-side key/port migration takes ~1-2 minutes including external probe and rollback safety.
const ENABLE_KEY_TIMEOUT_MS = 300_000

type ZgfaApiEnvelope<T> =
  | { ok: true; data: T }
  | { ok: false; error?: { code?: string; message?: string } }

export type ZgfaCloudApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: string; message: string }

export type ZgfaCloudEcsKeyPayload = {
  id: number
  instanceName: string
  regionName: string
  host: string
  port: number
  username: string
  privateKey: string
  fingerprint: string
  message?: string
}

function getWorkbenchEcsEndpoint(): string {
  const { baseUrl } = getZgfaAuthEndpoints()
  const origin = new URL(baseUrl).origin
  return `${origin}/api/workbench_ecs.php`
}

function resolveZgfaAccessContext(
  userDataPath: string
): { ok: true; token: string; deviceId: string } | { ok: false; code: string; message: string } {
  const active = ensureActiveOrcaProfile(userDataPath)
  const stored = readCloudSession(active.profile.id, userDataPath)
  if (stored.status !== 'found' || !stored.session.accessToken) {
    return { ok: false, code: 'unauthorized', message: '请先登录众高账号后再导入众高云主机' }
  }
  const deviceMeta = buildZgfaDeviceMeta(userDataPath, active.profile.id)
  return { ok: true, token: stored.session.accessToken, deviceId: deviceMeta.device_id }
}

async function requestWorkbenchEcs<T>(
  action: string,
  options: { method: 'GET' | 'POST'; token: string; body?: unknown; timeoutMs: number }
): Promise<ZgfaCloudApiResult<T>> {
  const url = `${getWorkbenchEcsEndpoint()}?action=${encodeURIComponent(action)}`
  try {
    const response = await getMainHttpClient().fetch(url, {
      method: options.method,
      headers: {
        accept: 'application/json',
        authorization: `Bearer ${options.token}`,
        ...(options.body !== undefined ? { 'content-type': 'application/json' } : {})
      },
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      redirect: 'error',
      signal: AbortSignal.timeout(options.timeoutMs)
    })
    const contentType = response.headers.get('content-type')?.toLowerCase() ?? ''
    if (!contentType.includes('application/json')) {
      await response.body?.cancel().catch(() => undefined)
      return {
        ok: false,
        code: `http_${response.status}`,
        message:
          response.status === 404
            ? '众高云工作台接口尚未部署上线（/api/workbench_ecs.php）'
            : '众高云服务返回异常，请稍后重试'
      }
    }
    const payload = (await response.json()) as ZgfaApiEnvelope<T>
    if (payload && payload.ok === true) {
      return { ok: true, data: payload.data }
    }
    const errCode = payload && !payload.ok ? payload.error?.code : undefined
    const errMsg = payload && !payload.ok ? payload.error?.message : undefined
    return {
      ok: false,
      code: errCode || `http_${response.status}`,
      message: errMsg || '请求众高云服务失败，请稍后重试'
    }
  } catch (error) {
    const isTimeout = error instanceof Error && error.name === 'TimeoutError'
    return {
      ok: false,
      code: isTimeout ? 'network_timeout' : 'network_error',
      message: isTimeout ? '连接众高云服务超时，请稍后重试' : '无法连接众高云服务，请检查网络'
    }
  }
}

function normalizeEcsInstance(raw: unknown): ZgfaCloudEcsInstance | null {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const r = raw as Record<string, unknown>
  const id = Number(r.id)
  if (!Number.isFinite(id) || id <= 0) {
    return null
  }
  const rawPort = Number(r.login_port)
  return {
    id,
    instanceName: typeof r.instance_name === 'string' ? r.instance_name.trim() : '',
    regionId: typeof r.region_id === 'string' ? r.region_id.trim() : '',
    regionName: typeof r.region_name === 'string' ? r.region_name.trim() : '',
    imageName: typeof r.image_name === 'string' ? r.image_name.trim() : '',
    isWindows: r.is_windows === true,
    flavorCpu: Number.isFinite(Number(r.flavor_cpu)) ? Number(r.flavor_cpu) : 0,
    flavorRam: Number.isFinite(Number(r.flavor_ram)) ? Number(r.flavor_ram) : 0,
    bandwidth: Number.isFinite(Number(r.bandwidth)) ? Number(r.bandwidth) : 0,
    publicIp: typeof r.public_ip === 'string' ? r.public_ip.trim() : '',
    privateIp: typeof r.private_ip === 'string' ? r.private_ip.trim() : '',
    loginUser:
      typeof r.login_user === 'string' && r.login_user.trim() ? r.login_user.trim() : 'root',
    loginPort: Number.isFinite(rawPort) && rawPort > 0 && rawPort <= 65535 ? rawPort : 22,
    loginAuth: r.login_auth === 'key' ? 'key' : 'password',
    keySource: typeof r.key_source === 'string' ? r.key_source.trim() : '',
    keyStatus: typeof r.key_status === 'string' ? r.key_status.trim() : '',
    loginKeyFp: typeof r.login_key_fp === 'string' ? r.login_key_fp.trim() : '',
    hasManagedKey: r.has_managed_key === true,
    status: typeof r.status === 'string' ? r.status.trim().toLowerCase() : '',
    expireTime: typeof r.expire_time === 'string' && r.expire_time.trim() ? r.expire_time : null
  }
}

function normalizeKeyPayload(raw: unknown): ZgfaCloudEcsKeyPayload | null {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const r = raw as Record<string, unknown>
  const id = Number(r.id)
  const host = typeof r.host === 'string' ? r.host.trim() : ''
  const username = typeof r.username === 'string' ? r.username.trim() : ''
  const privateKey = typeof r.private_key === 'string' ? r.private_key.trim() : ''
  const rawPort = Number(r.port)
  if (!Number.isFinite(id) || id <= 0 || !host || !username || !privateKey) {
    return null
  }
  return {
    id,
    instanceName: typeof r.instance_name === 'string' ? r.instance_name.trim() : '',
    regionName: typeof r.region_name === 'string' ? r.region_name.trim() : '',
    host,
    port: Number.isFinite(rawPort) && rawPort > 0 && rawPort <= 65535 ? rawPort : 1993,
    username,
    privateKey,
    fingerprint: typeof r.fingerprint === 'string' ? r.fingerprint.trim() : '',
    ...(typeof r.message === 'string' && r.message.trim() ? { message: r.message.trim() } : {})
  }
}

export async function listZgfaCloudEcsInstances(
  userDataPath: string
): Promise<ZgfaCloudApiResult<{ vaultReady: boolean; instances: ZgfaCloudEcsInstance[] }>> {
  const auth = resolveZgfaAccessContext(userDataPath)
  if (!auth.ok) {
    return auth
  }
  const res = await requestWorkbenchEcs<{ vault_ready?: unknown; instances?: unknown }>('list', {
    method: 'GET',
    token: auth.token,
    timeoutMs: LIST_TIMEOUT_MS
  })
  if (!res.ok) {
    return res
  }
  const rawList = Array.isArray(res.data?.instances) ? res.data.instances : []
  const instances = rawList
    .map(normalizeEcsInstance)
    .filter((item): item is ZgfaCloudEcsInstance => item !== null)
  return {
    ok: true,
    data: {
      vaultReady: res.data?.vault_ready === true,
      instances
    }
  }
}

export async function fetchZgfaCloudEcsKey(
  userDataPath: string,
  instanceId: number
): Promise<ZgfaCloudApiResult<ZgfaCloudEcsKeyPayload>> {
  const auth = resolveZgfaAccessContext(userDataPath)
  if (!auth.ok) {
    return auth
  }
  const res = await requestWorkbenchEcs<unknown>('fetch-key', {
    method: 'POST',
    token: auth.token,
    body: { instance_id: instanceId, device_id: auth.deviceId },
    timeoutMs: FETCH_KEY_TIMEOUT_MS
  })
  if (!res.ok) {
    return res
  }
  const payload = normalizeKeyPayload(res.data)
  if (!payload) {
    return { ok: false, code: 'invalid_response', message: '众高云返回的密钥信息不完整' }
  }
  return { ok: true, data: payload }
}

export async function enableZgfaCloudEcsKey(
  userDataPath: string,
  instanceId: number
): Promise<ZgfaCloudApiResult<ZgfaCloudEcsKeyPayload>> {
  const auth = resolveZgfaAccessContext(userDataPath)
  if (!auth.ok) {
    return auth
  }
  const res = await requestWorkbenchEcs<unknown>('enable-key', {
    method: 'POST',
    token: auth.token,
    body: { instance_id: instanceId, device_id: auth.deviceId },
    timeoutMs: ENABLE_KEY_TIMEOUT_MS
  })
  if (!res.ok) {
    return res
  }
  const payload = normalizeKeyPayload(res.data)
  if (!payload) {
    return { ok: false, code: 'invalid_response', message: '密钥升级完成，但未返回有效私钥' }
  }
  return { ok: true, data: payload }
}
