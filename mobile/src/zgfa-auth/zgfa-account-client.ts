import {
  buildZgfaMobileDeviceMeta,
  clearZgfaAccountSession,
  normalizeZgfaUser,
  saveZgfaAccountSession,
  type ZgfaAccountHost,
  type ZgfaAccountSession,
  type ZgfaAccountUser,
  type ZgfaApiResult
} from './zgfa-account-storage'

export const ZGFA_RELAY_BASE_URL = 'https://relay.zgfa.com'
const REQUEST_TIMEOUT_MS = 15_000

async function requestRelayJson<T>(
  path: string,
  options: { method?: 'GET' | 'POST'; body?: unknown; token?: string } = {}
): Promise<ZgfaApiResult<T>> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    const response = await fetch(`${ZGFA_RELAY_BASE_URL}${path}`, {
      method: options.method ?? 'GET',
      headers: {
        accept: 'application/json',
        ...(options.body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(options.token ? { authorization: `Bearer ${options.token}` } : {})
      },
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      signal: controller.signal
    })
    const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null
    if (response.ok && payload && payload.ok === true) {
      return { ok: true, data: (payload.data !== undefined ? payload.data : payload) as T }
    }
    const errObj = payload?.error
    const code =
      typeof errObj === 'string'
        ? errObj
        : errObj &&
            typeof errObj === 'object' &&
            typeof (errObj as Record<string, unknown>).code === 'string'
          ? String((errObj as Record<string, unknown>).code)
          : `http_${response.status}`
    const message =
      typeof payload?.message === 'string'
        ? payload.message
        : errObj &&
            typeof errObj === 'object' &&
            typeof (errObj as Record<string, unknown>).message === 'string'
          ? String((errObj as Record<string, unknown>).message)
          : '请求失败，请稍后重试'
    return { ok: false, code, message, status: response.status }
  } catch {
    return { ok: false, code: 'network_error', message: '网络连接失败，请检查网络后重试' }
  } finally {
    clearTimeout(timer)
  }
}

export async function sendZgfaSmsCode(phone: string): Promise<ZgfaApiResult<{ expiresIn: number }>> {
  const res = await requestRelayJson<{ expires_in?: number }>('/v1/zgfa/auth/sms-send', {
    method: 'POST',
    body: { phone: phone.trim(), purpose: 'login' }
  })
  if (!res.ok) { return res }
  const expiresIn =
    typeof res.data?.expires_in === 'number' && Number.isFinite(res.data.expires_in)
      ? res.data.expires_in
      : 60
  return { ok: true, data: { expiresIn } }
}

async function finishLogin(
  res: ZgfaApiResult<{ user?: unknown; token?: unknown }>
): Promise<ZgfaApiResult<ZgfaAccountSession>> {
  if (!res.ok) { return res }
  const user = normalizeZgfaUser(res.data?.user)
  const token = typeof res.data?.token === 'string' ? res.data.token.trim() : ''
  if (!user || !token) {
    return { ok: false, code: 'invalid_response', message: '登录响应异常，请重试' }
  }
  const session: ZgfaAccountSession = { token, user, savedAt: Date.now() }
  await saveZgfaAccountSession(session)
  return { ok: true, data: session }
}

export async function loginZgfaWithSms(
  phone: string,
  smsCode: string
): Promise<ZgfaApiResult<ZgfaAccountSession>> {
  const meta = await buildZgfaMobileDeviceMeta()
  const res = await requestRelayJson<{ user?: unknown; token?: unknown }>('/v1/zgfa/auth/sms-verify', {
    method: 'POST',
    body: { phone: phone.trim(), sms_code: smsCode.trim(), mode: 'desktop', ...meta }
  })
  return await finishLogin(res)
}

export async function loginZgfaWithPassword(
  phone: string,
  password: string
): Promise<ZgfaApiResult<ZgfaAccountSession>> {
  const meta = await buildZgfaMobileDeviceMeta()
  const res = await requestRelayJson<{ user?: unknown; token?: unknown }>('/v1/zgfa/auth/password', {
    method: 'POST',
    body: { phone: phone.trim(), password, ...meta }
  })
  return await finishLogin(res)
}

export async function logoutZgfaAccount(token: string): Promise<void> {
  await clearZgfaAccountSession()
  await requestRelayJson('/v1/zgfa/auth/logout', { method: 'POST', token }).catch(() => undefined)
}

export async function fetchZgfaAccountHosts(
  token: string
): Promise<ZgfaApiResult<{ user: ZgfaAccountUser; hosts: ZgfaAccountHost[] }>> {
  const res = await requestRelayJson<{ user?: unknown; hosts?: ZgfaAccountHost[] }>(
    '/v1/account/hosts',
    { method: 'GET', token }
  )
  if (!res.ok) { return res }
  const user = normalizeZgfaUser(res.data?.user)
  const hosts = Array.isArray(res.data?.hosts) ? res.data.hosts : []
  return { ok: true, data: { user: user ?? { id: 0, uid: 0, phone: '', name: '' }, hosts } }
}

export async function requestZgfaHostAutoPair(
  token: string,
  relayHostId: string
): Promise<
  ZgfaApiResult<{ relayHostId: string; hostName: string; platform: string; pairingUrl: string }>
> {
  const meta = await buildZgfaMobileDeviceMeta()
  return await requestRelayJson(`/v1/account/hosts/${encodeURIComponent(relayHostId)}/auto-pair`, {
    method: 'POST',
    token,
    body: { deviceName: meta.device_name }
  })
}
