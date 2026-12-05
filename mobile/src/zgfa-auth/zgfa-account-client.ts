import AsyncStorage from '@react-native-async-storage/async-storage'
import Constants from 'expo-constants'
import * as SecureStore from 'expo-secure-store'
import { Platform } from 'react-native'

export const ZGFA_RELAY_BASE_URL = 'https://relay.zgfa.com'
const SESSION_KEY = 'zgfa_mobile_account_session_v1'
const DEVICE_ID_KEY = 'zgfa_mobile_account_device_id_v1'
const REQUEST_TIMEOUT_MS = 15_000

export type ZgfaAccountUser = {
  id: number
  uid: number
  phone: string
  name: string
  avatar?: string | null
}

export type ZgfaAccountSession = {
  token: string
  user: ZgfaAccountUser
  savedAt: number
}

export type ZgfaAccountHost = {
  relayHostId: string
  hostName: string
  platform: string
  appVersion: string
  online: boolean
  autoPairSupported: boolean
  lastSeenAt: number
}

export type ZgfaApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: string; message: string; status?: number }

function normalizeUser(raw: unknown): ZgfaAccountUser | null {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const r = raw as Record<string, unknown>
  const id = Number(r.id)
  if (!Number.isFinite(id) || id <= 0) {
    return null
  }
  const uid = Number(r.uid)
  return {
    id,
    uid: Number.isFinite(uid) && uid > 0 ? uid : 1_000_000 + id,
    phone: typeof r.phone === 'string' ? r.phone.trim() : '',
    name: typeof r.name === 'string' ? r.name.trim() : '',
    avatar: typeof r.avatar === 'string' && r.avatar.trim() ? r.avatar.trim() : null
  }
}

async function readSecret(key: string): Promise<string | null> {
  if (Platform.OS !== 'web') {
    try {
      const value = await SecureStore.getItemAsync(key)
      if (value) {
        return value
      }
    } catch {
      // Fall through to AsyncStorage if keychain is unavailable.
    }
  }
  return await AsyncStorage.getItem(key).catch(() => null)
}

async function writeSecret(key: string, value: string): Promise<void> {
  if (Platform.OS !== 'web') {
    try {
      await SecureStore.setItemAsync(key, value)
      return
    } catch {
      // Fall through to AsyncStorage.
    }
  }
  await AsyncStorage.setItem(key, value).catch(() => undefined)
}

async function deleteSecret(key: string): Promise<void> {
  if (Platform.OS !== 'web') {
    await SecureStore.deleteItemAsync(key).catch(() => undefined)
  }
  await AsyncStorage.removeItem(key).catch(() => undefined)
}

async function getOrCreateMobileDeviceId(): Promise<string> {
  const existing = await AsyncStorage.getItem(DEVICE_ID_KEY).catch(() => null)
  if (existing && existing.length >= 16) {
    return existing
  }
  const randomPart = `${Date.now().toString(16)}${Math.random().toString(16).slice(2, 14)}`
  const fresh = `zgfa-mob-${randomPart}`
  await AsyncStorage.setItem(DEVICE_ID_KEY, fresh).catch(() => undefined)
  return fresh
}

async function buildMobileDeviceMeta(): Promise<Record<string, string>> {
  const deviceId = await getOrCreateMobileDeviceId()
  const platform = Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web'
  const deviceName =
    Platform.OS === 'ios' ? '众高 iPhone 客户端' : Platform.OS === 'android' ? '众高安卓客户端' : '众高移动端'
  const appVersion =
    typeof Constants.expoConfig?.version === 'string' && Constants.expoConfig.version.trim()
      ? Constants.expoConfig.version.trim()
      : '0.0.1'
  return {
    device_id: deviceId,
    device_name: deviceName,
    device_type: 'mobile',
    platform,
    os_version: String(Platform.Version ?? ''),
    app_version: appVersion
  }
}

export async function loadZgfaAccountSession(): Promise<ZgfaAccountSession | null> {
  const raw = await readSecret(SESSION_KEY)
  if (!raw) {
    return null
  }
  try {
    const parsed = JSON.parse(raw) as Partial<ZgfaAccountSession>
    const user = normalizeUser(parsed?.user)
    const token = typeof parsed?.token === 'string' ? parsed.token.trim() : ''
    if (!user || !token) {
      return null
    }
    return { token, user, savedAt: Number(parsed?.savedAt) || Date.now() }
  } catch {
    return null
  }
}

export async function saveZgfaAccountSession(session: ZgfaAccountSession): Promise<void> {
  await writeSecret(SESSION_KEY, JSON.stringify(session))
}

export async function clearZgfaAccountSession(): Promise<void> {
  await deleteSecret(SESSION_KEY)
}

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
      return {
        ok: true,
        data: (payload.data !== undefined ? payload.data : payload) as T
      }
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
  if (!res.ok) {
    return res
  }
  const expiresIn =
    typeof res.data?.expires_in === 'number' && Number.isFinite(res.data.expires_in)
      ? res.data.expires_in
      : 60
  return { ok: true, data: { expiresIn } }
}

export async function loginZgfaWithSms(
  phone: string,
  smsCode: string
): Promise<ZgfaApiResult<ZgfaAccountSession>> {
  const meta = await buildMobileDeviceMeta()
  const res = await requestRelayJson<{ user?: unknown; token?: unknown }>('/v1/zgfa/auth/sms-verify', {
    method: 'POST',
    body: {
      phone: phone.trim(),
      sms_code: smsCode.trim(),
      mode: 'desktop',
      ...meta
    }
  })
  if (!res.ok) {
    return res
  }
  const user = normalizeUser(res.data?.user)
  const token = typeof res.data?.token === 'string' ? res.data.token.trim() : ''
  if (!user || !token) {
    return { ok: false, code: 'invalid_response', message: '登录响应异常，请重试' }
  }
  const session: ZgfaAccountSession = { token, user, savedAt: Date.now() }
  await saveZgfaAccountSession(session)
  return { ok: true, data: session }
}

export async function loginZgfaWithPassword(
  phone: string,
  password: string
): Promise<ZgfaApiResult<ZgfaAccountSession>> {
  const meta = await buildMobileDeviceMeta()
  const res = await requestRelayJson<{ user?: unknown; token?: unknown }>('/v1/zgfa/auth/password', {
    method: 'POST',
    body: {
      phone: phone.trim(),
      password,
      ...meta
    }
  })
  if (!res.ok) {
    return res
  }
  const user = normalizeUser(res.data?.user)
  const token = typeof res.data?.token === 'string' ? res.data.token.trim() : ''
  if (!user || !token) {
    return { ok: false, code: 'invalid_response', message: '登录响应异常，请重试' }
  }
  const session: ZgfaAccountSession = { token, user, savedAt: Date.now() }
  await saveZgfaAccountSession(session)
  return { ok: true, data: session }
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
  if (!res.ok) {
    return res
  }
  const user = normalizeUser(res.data?.user)
  const hosts = Array.isArray(res.data?.hosts) ? res.data.hosts : []
  return {
    ok: true,
    data: {
      user: user ?? { id: 0, uid: 0, phone: '', name: '' },
      hosts
    }
  }
}

export async function requestZgfaHostAutoPair(
  token: string,
  relayHostId: string
): Promise<
  ZgfaApiResult<{
    relayHostId: string
    hostName: string
    platform: string
    pairingUrl: string
  }>
> {
  const meta = await buildMobileDeviceMeta()
  return await requestRelayJson<{
    relayHostId: string
    hostName: string
    platform: string
    pairingUrl: string
  }>(`/v1/account/hosts/${encodeURIComponent(relayHostId)}/auto-pair`, {
    method: 'POST',
    token,
    body: { deviceName: meta.device_name }
  })
}

export function maskZgfaPhone(phone: string): string {
  const clean = phone.trim()
  if (/^1\d{10}$/.test(clean)) {
    return `${clean.slice(0, 3)}****${clean.slice(7)}`
  }
  return clean
}

export function formatZgfaPlatform(platform: string): string {
  switch (platform) {
    case 'win32':
      return 'Windows'
    case 'darwin':
      return 'macOS'
    case 'linux':
      return 'Linux'
    default:
      return '桌面端'
  }
}
