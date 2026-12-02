import type { ZgfaAuthUser } from '../../../shared/orca-profiles/zgfa-auth-types'
import { getMainHttpClient } from '../../network/http-client'
import { getZgfaAuthEndpoints, type ZgfaDeviceMeta } from './zgfa-auth-config'

const ZGFA_REQUEST_TIMEOUT_MS = 15_000

type ZgfaApiEnvelope<T> =
  | { ok: true; data: T }
  | { ok: false; error?: { code?: string; message?: string } }

export type ZgfaApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: string; message: string; statusCode?: number }

function normalizeZgfaUser(raw: unknown): ZgfaAuthUser | null {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const record = raw as Record<string, unknown>
  const id = Number(record.id)
  const uid = Number(record.uid)
  if (!Number.isFinite(id) || id <= 0) {
    return null
  }
  return {
    id,
    uid: Number.isFinite(uid) && uid > 0 ? uid : 1_000_000 + id,
    phone: typeof record.phone === 'string' ? record.phone.trim() : '',
    name: typeof record.name === 'string' ? record.name.trim() : '',
    avatar: typeof record.avatar === 'string' && record.avatar.trim() ? record.avatar.trim() : null,
    type: record.type === 'admin' ? 'admin' : 'user'
  }
}

async function requestZgfaJson<T>(
  url: string,
  options: { method: 'GET' | 'POST'; body?: unknown; token?: string }
): Promise<ZgfaApiResult<T>> {
  try {
    const response = await getMainHttpClient().fetch(url, {
      method: options.method,
      headers: {
        accept: 'application/json',
        ...(options.body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(options.token ? { authorization: `Bearer ${options.token}` } : {})
      },
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      redirect: 'error',
      signal: AbortSignal.timeout(ZGFA_REQUEST_TIMEOUT_MS)
    })
    const contentType = response.headers.get('content-type')?.toLowerCase() ?? ''
    if (!contentType.includes('application/json')) {
      await response.body?.cancel().catch(() => undefined)
      return {
        ok: false,
        code: `http_${response.status}`,
        message: '认证服务返回异常，请稍后重试',
        statusCode: response.status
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
      message: errMsg || '请求失败，请稍后重试',
      statusCode: response.status
    }
  } catch (error) {
    const isTimeout = error instanceof Error && error.name === 'TimeoutError'
    return {
      ok: false,
      code: isTimeout ? 'network_timeout' : 'network_error',
      message: isTimeout ? '连接众高认证服务超时，请检查网络' : '无法连接众高认证服务，请检查网络'
    }
  }
}

export async function zgfaPasswordLogin(
  phone: string,
  password: string,
  deviceMeta: ZgfaDeviceMeta
): Promise<ZgfaApiResult<{ user: ZgfaAuthUser; token: string }>> {
  const { passwordUrl } = getZgfaAuthEndpoints()
  const res = await requestZgfaJson<{ user?: unknown; token?: unknown }>(passwordUrl, {
    method: 'POST',
    body: { phone, password, ...deviceMeta }
  })
  if (!res.ok) {
    return res
  }
  const user = normalizeZgfaUser(res.data?.user)
  const token = typeof res.data?.token === 'string' ? res.data.token.trim() : ''
  if (!user || !token) {
    return { ok: false, code: 'invalid_response', message: '登录响应缺少用户信息或令牌' }
  }
  return { ok: true, data: { user, token } }
}

export async function zgfaSendSmsCode(
  phone: string,
  purpose: 'login' | 'bind'
): Promise<ZgfaApiResult<{ expiresIn: number }>> {
  const { smsSendUrl } = getZgfaAuthEndpoints()
  const res = await requestZgfaJson<{ sent?: boolean; expires_in?: number }>(smsSendUrl, {
    method: 'POST',
    body: { phone, purpose }
  })
  if (!res.ok) {
    return res
  }
  const expiresIn =
    typeof res.data?.expires_in === 'number' && Number.isFinite(res.data.expires_in)
      ? res.data.expires_in
      : 300
  return { ok: true, data: { expiresIn } }
}

export async function zgfaVerifySmsLogin(
  phone: string,
  smsCode: string,
  deviceMeta: ZgfaDeviceMeta,
  inviteCode?: string
): Promise<ZgfaApiResult<{ user: ZgfaAuthUser; token: string }>> {
  const { smsVerifyUrl } = getZgfaAuthEndpoints()
  const res = await requestZgfaJson<{ user?: unknown; token?: unknown }>(smsVerifyUrl, {
    method: 'POST',
    body: {
      phone,
      sms_code: smsCode,
      mode: 'desktop',
      ...(inviteCode?.trim() ? { invite_code: inviteCode.trim() } : {}),
      ...deviceMeta
    }
  })
  if (!res.ok) {
    return res
  }
  const user = normalizeZgfaUser(res.data?.user)
  const token = typeof res.data?.token === 'string' ? res.data.token.trim() : ''
  if (!user || !token) {
    return { ok: false, code: 'invalid_response', message: '验证码登录未返回有效令牌' }
  }
  return { ok: true, data: { user, token } }
}

export async function zgfaCreateWechatQr(
  deviceMeta: ZgfaDeviceMeta
): Promise<ZgfaApiResult<{ qrUrl: string; state: string; expiresAt: number }>> {
  const { qrUrl: endpoint } = getZgfaAuthEndpoints()
  const res = await requestZgfaJson<{
    qr_url?: unknown
    state?: unknown
    expires_at?: unknown
  }>(endpoint, {
    method: 'POST',
    body: { mode: 'desktop', ...deviceMeta }
  })
  if (!res.ok) {
    return res
  }
  const qrUrl = typeof res.data?.qr_url === 'string' ? res.data.qr_url.trim() : ''
  const state = typeof res.data?.state === 'string' ? res.data.state.trim() : ''
  const expiresAt =
    typeof res.data?.expires_at === 'number' && Number.isFinite(res.data.expires_at)
      ? res.data.expires_at * 1000
      : Date.now() + 300_000
  if (!qrUrl || !state) {
    return { ok: false, code: 'invalid_response', message: '获取微信登录二维码失败' }
  }
  return { ok: true, data: { qrUrl, state, expiresAt } }
}

export type ZgfaWechatPollData =
  | { status: 'pending' }
  | { status: 'need_bind'; bindToken: string; nickname: string; avatar: string }
  | { status: 'success'; user: ZgfaAuthUser; token: string }

export async function zgfaPollWechatStatus(
  state: string
): Promise<ZgfaApiResult<ZgfaWechatPollData>> {
  const { statusUrl } = getZgfaAuthEndpoints()
  const url = `${statusUrl}?state=${encodeURIComponent(state)}`
  const res = await requestZgfaJson<{
    status?: unknown
    bind_token?: unknown
    nickname?: unknown
    avatar?: unknown
    user?: unknown
    token?: unknown
  }>(url, { method: 'GET' })
  if (!res.ok) {
    return res
  }
  const status = res.data?.status
  if (status === 'need_bind') {
    const bindToken = typeof res.data?.bind_token === 'string' ? res.data.bind_token.trim() : ''
    if (!bindToken) {
      return { ok: false, code: 'invalid_state', message: '绑定凭据缺失，请重新扫码' }
    }
    return {
      ok: true,
      data: {
        status: 'need_bind',
        bindToken,
        nickname: typeof res.data?.nickname === 'string' ? res.data.nickname : '',
        avatar: typeof res.data?.avatar === 'string' ? res.data.avatar : ''
      }
    }
  }
  if (status === 'success') {
    const user = normalizeZgfaUser(res.data?.user)
    const token = typeof res.data?.token === 'string' ? res.data.token.trim() : ''
    if (!user || !token) {
      return { ok: false, code: 'invalid_response', message: '微信登录未返回有效令牌' }
    }
    return { ok: true, data: { status: 'success', user, token } }
  }
  if (status === 'expired') {
    return { ok: false, code: 'expired', message: '二维码已过期，请刷新重试' }
  }
  return { ok: true, data: { status: 'pending' } }
}

export async function zgfaBindWechatPhone(
  bindToken: string,
  phone: string,
  smsCode: string,
  inviteCode?: string
): Promise<ZgfaApiResult<{ user: ZgfaAuthUser; token: string }>> {
  const { bindUrl } = getZgfaAuthEndpoints()
  const res = await requestZgfaJson<{ user?: unknown; token?: unknown }>(bindUrl, {
    method: 'POST',
    body: {
      bind_token: bindToken,
      phone,
      sms_code: smsCode,
      ...(inviteCode?.trim() ? { invite_code: inviteCode.trim() } : {})
    }
  })
  if (!res.ok) {
    return res
  }
  const user = normalizeZgfaUser(res.data?.user)
  const token = typeof res.data?.token === 'string' ? res.data.token.trim() : ''
  if (!user || !token) {
    return { ok: false, code: 'invalid_response', message: '绑定手机号成功但未返回有效令牌' }
  }
  return { ok: true, data: { user, token } }
}

export async function zgfaFetchCurrentUser(
  token: string
): Promise<ZgfaApiResult<{ user: ZgfaAuthUser | null }>> {
  const { meUrl } = getZgfaAuthEndpoints()
  const res = await requestZgfaJson<{ user?: unknown }>(meUrl, { method: 'GET', token })
  if (!res.ok) {
    return res
  }
  return { ok: true, data: { user: normalizeZgfaUser(res.data?.user) } }
}

/** Triggers ZGFA's 90-day rolling renewal when <30 days remain; failures never drop an otherwise valid session. */
export async function zgfaTouchTokenRenewal(token: string): Promise<void> {
  const { verifyTokenUrl } = getZgfaAuthEndpoints()
  try {
    const response = await getMainHttpClient().fetch(
      `${verifyTokenUrl}?token=${encodeURIComponent(token)}`,
      {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(10_000)
      }
    )
    await response.body?.cancel().catch(() => undefined)
  } catch {
    // Best-effort sliding window renewal.
  }
}

export async function zgfaLogoutToken(token: string): Promise<void> {
  const { logoutUrl } = getZgfaAuthEndpoints()
  await requestZgfaJson(logoutUrl, { method: 'POST', token }).catch(() => undefined)
}
