import { BrowserWindow, session, type Session, type WebContents } from 'electron'
import {
  ZGFA_CLOUD_CONSOLE_ACTION_CHANNEL,
  ZGFA_CLOUD_CONSOLE_HOME_URL,
  ZGFA_CLOUD_CONSOLE_ORIGIN,
  ZGFA_CLOUD_CONSOLE_PARTITION,
  ZGFA_CLOUD_CONSOLE_UA_TOKEN,
  type ZgfaCloudConsoleActionEvent,
  type ZgfaCloudConsoleSessionResult
} from '../../../shared/zgfa/zgfa-cloud-console-types'
import { readCloudSession } from '../../orca-profiles/cloud-session/profile-cloud-session-owner'
import { ensureActiveOrcaProfile } from '../../orca-profiles/profile-index-store'
import { getProfileUserDataPath } from '../../orca-profiles/profile-storage-paths'
import { getZgfaAuthEndpoints } from '../../orca-profiles/zgfa-auth/zgfa-auth-config'

const SSO_TIMEOUT_MS = 12_000
const SESSION_FRESH_TTL_MS = 10 * 60 * 1000
const COOKIE_LIFETIME_SECONDS = 10 * 365 * 24 * 60 * 60

type CachedSsoState = {
  profileKey: string
  token: string
  verifiedAt: number
}

let cachedSso: CachedSsoState | null = null
let inflightPrepare: Promise<ZgfaCloudConsoleSessionResult> | null = null
const activeGuests = new Set<WebContents>()
const openPopupWindows = new Set<BrowserWindow>()

function consoleSession(): Session {
  return session.fromPartition(ZGFA_CLOUD_CONSOLE_PARTITION)
}

export function isZgfaCloudConsolePartition(partition: string): boolean {
  return partition === ZGFA_CLOUD_CONSOLE_PARTITION
}

export function isZgfaCloudConsoleSession(ses: Session): boolean {
  return ses === consoleSession()
}

export function isAllowedZgfaCloudConsoleUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim()
  if (trimmed === 'about:blank') {
    return true
  }
  try {
    const parsed = new URL(trimmed)
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'yun.zgfa.com' || parsed.hostname.endsWith('.zgfa.com'))
    )
  } catch {
    return false
  }
}

export function registerZgfaCloudConsoleGuest(guest: WebContents): void {
  activeGuests.add(guest)
  guest.on('destroyed', () => {
    activeGuests.delete(guest)
  })
}

export function registerZgfaCloudConsolePopup(popup: BrowserWindow): void {
  openPopupWindows.add(popup)
  popup.on('closed', () => {
    openPopupWindows.delete(popup)
  })
}

export function broadcastZgfaCloudConsoleAction(event: ZgfaCloudConsoleActionEvent): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
      win.webContents.send(ZGFA_CLOUD_CONSOLE_ACTION_CHANNEL, event)
    }
  }
}

function extractPhpSessId(headers: Headers): string | null {
  const rawList: string[] = []
  const withGetSetCookie = headers as Headers & { getSetCookie?: () => string[] }
  if (typeof withGetSetCookie.getSetCookie === 'function') {
    rawList.push(...withGetSetCookie.getSetCookie())
  }
  const combined = headers.get('set-cookie')
  if (combined) {
    rawList.push(combined)
  }
  for (const entry of rawList) {
    const match = /\bPHPSESSID=([A-Za-z0-9,-]+)/.exec(entry)
    if (match?.[1]) {
      return match[1]
    }
  }
  return null
}

function resolveSsoBootstrapUrl(): string {
  const { verifyTokenUrl } = getZgfaAuthEndpoints()
  const origin = new URL(verifyTokenUrl).origin
  return `${origin}/auth/sso_bootstrap.php`
}

async function hasConsoleSessionCookie(ses: Session): Promise<boolean> {
  const cookies = await ses.cookies
    .get({ url: ZGFA_CLOUD_CONSOLE_ORIGIN, name: 'PHPSESSID' })
    .catch(() => [])
  return cookies.some((cookie) => Boolean(cookie.value))
}

async function storeConsoleSessionCookie(ses: Session, sessId: string): Promise<boolean> {
  await ses.cookies.set({
    url: ZGFA_CLOUD_CONSOLE_ORIGIN,
    domain: '.zgfa.com',
    name: 'PHPSESSID',
    value: sessId,
    path: '/',
    secure: true,
    httpOnly: true,
    sameSite: 'lax',
    expirationDate: Math.floor(Date.now() / 1000) + COOKIE_LIFETIME_SECONDS
  })
  return hasConsoleSessionCookie(ses)
}

async function runPrepareSession(
  userDataPath: string,
  forceRefresh: boolean
): Promise<ZgfaCloudConsoleSessionResult> {
  const active = ensureActiveOrcaProfile(userDataPath)
  const storedSession = readCloudSession(active.profile.id, userDataPath)
  const cloudProfileId = active.profile.cloud?.cloudProfileId ?? ''
  const profileKey = cloudProfileId || active.profile.id
  const token =
    storedSession.status === 'found' ? (storedSession.session.accessToken?.trim() ?? '') : ''
  if (!token || (cloudProfileId && !cloudProfileId.startsWith('zgfa:'))) {
    await clearZgfaCloudConsoleSession()
    return { ok: false, code: 'not_signed_in', message: '请先登录众高账号后再访问众高云控制台' }
  }

  const ses = consoleSession()
  if (
    !forceRefresh &&
    cachedSso &&
    cachedSso.profileKey === profileKey &&
    cachedSso.token === token &&
    Date.now() - cachedSso.verifiedAt < SESSION_FRESH_TTL_MS &&
    (await hasConsoleSessionCookie(ses))
  ) {
    return {
      ok: true,
      url: ZGFA_CLOUD_CONSOLE_HOME_URL,
      partition: ZGFA_CLOUD_CONSOLE_PARTITION,
      userAgentSuffix: ZGFA_CLOUD_CONSOLE_UA_TOKEN
    }
  }

  if (cachedSso && cachedSso.profileKey !== profileKey) {
    await ses.clearStorageData().catch(() => undefined)
  }

  const ssoUrl = resolveSsoBootstrapUrl()
  const requestInit: RequestInit = {
    method: 'POST',
    headers: {
      accept: 'application/json',
      authorization: `Bearer ${token}`,
      'content-type': 'application/x-www-form-urlencoded'
    },
    body: `token=${encodeURIComponent(token)}`,
    redirect: 'error',
    signal: AbortSignal.timeout(SSO_TIMEOUT_MS)
  }

  try {
    // Primary path: partition session.fetch lets Chromium store Set-Cookie: PHPSESSID(.zgfa.com) natively.
    const response = await ses.fetch(ssoUrl, { ...requestInit, credentials: 'include' })
    const payload = (await response.json().catch(() => null)) as {
      ok?: boolean
      error?: string
    } | null
    if (!response.ok || !payload?.ok) {
      return {
        ok: false,
        code: payload?.error || `http_${response.status}`,
        message: '众高云自动登录校验失败，请点击重试或重新登录众高账号'
      }
    }
    let cookieReady = await hasConsoleSessionCookie(ses)
    if (!cookieReady) {
      const fromHeader = extractPhpSessId(response.headers)
      if (fromHeader) {
        cookieReady = await storeConsoleSessionCookie(ses, fromHeader)
      }
    }
    if (!cookieReady) {
      // Fallback: Node fetch preserves raw Set-Cookie headers when Electron net.fetch omits them.
      const nodeRes = await globalThis.fetch(ssoUrl, requestInit)
      const nodeSessId = extractPhpSessId(nodeRes.headers)
      await nodeRes.body?.cancel().catch(() => undefined)
      if (nodeRes.ok && nodeSessId) {
        cookieReady = await storeConsoleSessionCookie(ses, nodeSessId)
      }
    }
    if (!cookieReady) {
      return {
        ok: false,
        code: 'missing_session_cookie',
        message: '众高云会话写入失败，请点击重试或重新登录众高账号'
      }
    }
    await ses.cookies.flushStore().catch(() => undefined)
    cachedSso = { profileKey, token, verifiedAt: Date.now() }
    return {
      ok: true,
      url: ZGFA_CLOUD_CONSOLE_HOME_URL,
      partition: ZGFA_CLOUD_CONSOLE_PARTITION,
      userAgentSuffix: ZGFA_CLOUD_CONSOLE_UA_TOKEN
    }
  } catch (error) {
    const isTimeout = error instanceof Error && error.name === 'TimeoutError'
    return {
      ok: false,
      code: isTimeout ? 'network_timeout' : 'network_error',
      message: isTimeout ? '连接众高云超时，请检查网络后重试' : '无法连接众高云服务，请检查网络后重试'
    }
  }
}

export async function prepareZgfaCloudConsoleSession(
  userDataPath = getProfileUserDataPath(),
  forceRefresh = false
): Promise<ZgfaCloudConsoleSessionResult> {
  if (!forceRefresh && inflightPrepare) {
    return inflightPrepare
  }
  const run = runPrepareSession(userDataPath, forceRefresh).finally(() => {
    if (inflightPrepare === run) {
      inflightPrepare = null
    }
  })
  inflightPrepare = run
  return run
}

export async function clearZgfaCloudConsoleSession(): Promise<void> {
  cachedSso = null
  for (const popup of Array.from(openPopupWindows)) {
    if (!popup.isDestroyed()) {
      popup.close()
    }
  }
  openPopupWindows.clear()
  for (const guest of Array.from(activeGuests)) {
    if (!guest.isDestroyed()) {
      void guest.loadURL('about:blank').catch(() => undefined)
    }
  }
  const ses = consoleSession()
  await ses.clearStorageData().catch(() => undefined)
  await ses.clearAuthCache().catch(() => undefined)
  broadcastZgfaCloudConsoleAction({ type: 'session-cleared' })
}
