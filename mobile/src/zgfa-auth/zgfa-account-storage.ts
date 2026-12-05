import AsyncStorage from '@react-native-async-storage/async-storage'
import Constants from 'expo-constants'
import * as SecureStore from 'expo-secure-store'
import { Platform } from 'react-native'

const SESSION_KEY = 'zgfa_mobile_account_session_v1'
const DEVICE_ID_KEY = 'zgfa_mobile_account_device_id_v1'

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

export function normalizeZgfaUser(raw: unknown): ZgfaAccountUser | null {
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

export async function loadZgfaAccountSession(): Promise<ZgfaAccountSession | null> {
  let raw: string | null = null
  if (Platform.OS !== 'web') {
    try {
      raw = await SecureStore.getItemAsync(SESSION_KEY)
    } catch {
      raw = null
    }
  }
  raw ??= await AsyncStorage.getItem(SESSION_KEY).catch(() => null)
  if (!raw) {
    return null
  }
  try {
    const parsed = JSON.parse(raw) as Partial<ZgfaAccountSession>
    const user = normalizeZgfaUser(parsed?.user)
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
  const serialized = JSON.stringify(session)
  if (Platform.OS !== 'web') {
    try {
      await SecureStore.setItemAsync(SESSION_KEY, serialized)
      return
    } catch {
      // Fall through to AsyncStorage if keychain is unavailable.
    }
  }
  await AsyncStorage.setItem(SESSION_KEY, serialized).catch(() => undefined)
}

export async function clearZgfaAccountSession(): Promise<void> {
  if (Platform.OS !== 'web') {
    await SecureStore.deleteItemAsync(SESSION_KEY).catch(() => undefined)
  }
  await AsyncStorage.removeItem(SESSION_KEY).catch(() => undefined)
}

export async function buildZgfaMobileDeviceMeta(): Promise<Record<string, string>> {
  let deviceId = await AsyncStorage.getItem(DEVICE_ID_KEY).catch(() => null)
  if (!deviceId || deviceId.length < 16) {
    deviceId = `zgfa-mob-${Date.now().toString(16)}${Math.random().toString(16).slice(2, 14)}`
    await AsyncStorage.setItem(DEVICE_ID_KEY, deviceId).catch(() => undefined)
  }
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

export function normalizeChinaPhone(raw: string): string {
  return raw.replace(/[\s-]+/g, '').replace(/^\+?86/, '').trim()
}

export function maskZgfaPhone(phone: string): string {
  const clean = phone.trim()
  return /^1\d{10}$/.test(clean) ? `${clean.slice(0, 3)}****${clean.slice(7)}` : clean
}

export function formatZgfaPlatform(platform: string): string {
  if (platform === 'win32') { return 'Windows' }
  if (platform === 'darwin') { return 'macOS' }
  if (platform === 'linux') { return 'Linux' }
  return '桌面端'
}
