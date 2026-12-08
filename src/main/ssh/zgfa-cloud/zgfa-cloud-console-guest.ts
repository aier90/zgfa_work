import { BrowserWindow, shell, type WebContents, type WebPreferences } from 'electron'
import {
  ZGFA_CLOUD_CONSOLE_PARTITION,
  ZGFA_CLOUD_CONSOLE_UA_TOKEN
} from '../../../shared/zgfa/zgfa-cloud-console-types'
import {
  broadcastZgfaCloudConsoleAction,
  isAllowedZgfaCloudConsoleUrl,
  isZgfaCloudConsolePartition,
  prepareZgfaCloudConsoleSession,
  registerZgfaCloudConsoleGuest,
  registerZgfaCloudConsolePopup
} from './zgfa-cloud-console-session'

export function tryHandleZgfaCloudConsoleAttach(
  partition: string,
  src: string,
  webPreferences: WebPreferences,
  params: Record<string, string>
): 'not-zgfa' | 'allow' | 'deny' {
  if (!isZgfaCloudConsolePartition(partition)) {
    return 'not-zgfa'
  }
  if (!isAllowedZgfaCloudConsoleUrl(src)) {
    return 'deny'
  }
  delete params.preload
  delete webPreferences.preload
  delete (webPreferences as Record<string, unknown>).preloadURL
  webPreferences.nodeIntegration = false
  webPreferences.contextIsolation = true
  webPreferences.sandbox = true
  webPreferences.webSecurity = true
  webPreferences.allowRunningInsecureContent = false
  webPreferences.partition = partition
  return 'allow'
}

function handleWorkbenchBridgeUrl(rawUrl: string, guest: WebContents): boolean {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    return false
  }
  if (parsed.protocol !== 'zgfa-workbench:') {
    return false
  }
  const action = parsed.hostname || parsed.pathname.replace(/^\/+/, '')
  if (action === 'sync-host') {
    const instanceId = Number(parsed.searchParams.get('id'))
    if (Number.isInteger(instanceId) && instanceId > 0) {
      broadcastZgfaCloudConsoleAction({
        type: 'sync-host-request',
        instanceId,
        name: parsed.searchParams.get('name') ?? '',
        ip: parsed.searchParams.get('ip') ?? '',
        keyReady: parsed.searchParams.get('keyReady') === '1'
      })
    }
    return true
  }
  if (action === 'reauth') {
    void prepareZgfaCloudConsoleSession(undefined, true).then((res) => {
      if (res.ok && !guest.isDestroyed()) {
        guest.reload()
      } else {
        broadcastZgfaCloudConsoleAction({ type: 'reauth-required' })
      }
    })
    return true
  }
  return true
}

function openSharedSessionPopup(url: string, parent: BrowserWindow): void {
  const isPay = url.includes('alipay_pay.php')
  const popup = new BrowserWindow({
    parent: parent.isDestroyed() ? undefined : parent,
    width: isPay ? 1060 : 1220,
    height: isPay ? 760 : 820,
    autoHideMenuBar: true,
    title: isPay ? '众高云收银台' : '众高云控制台',
    webPreferences: {
      partition: ZGFA_CLOUD_CONSOLE_PARTITION,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true
    }
  })
  registerZgfaCloudConsolePopup(popup)
  popup.webContents.setWindowOpenHandler(({ url: nestedUrl }) => {
    if (/^https?:\/\//i.test(nestedUrl)) {
      void shell.openExternal(nestedUrl)
    }
    return { action: 'deny' }
  })
  void popup.loadURL(url)
}

export function attachZgfaCloudConsoleGuestPolicies(
  guest: WebContents,
  mainWindow: BrowserWindow
): void {
  registerZgfaCloudConsoleGuest(guest)
  const currentUa = guest.getUserAgent()
  if (!currentUa.includes(ZGFA_CLOUD_CONSOLE_UA_TOKEN)) {
    guest.setUserAgent(`${currentUa} ${ZGFA_CLOUD_CONSOLE_UA_TOKEN}`)
  }
  guest.on('will-navigate', (event, url) => {
    if (handleWorkbenchBridgeUrl(url, guest)) {
      event.preventDefault()
    }
  })
  guest.setWindowOpenHandler(({ url }) => {
    if (handleWorkbenchBridgeUrl(url, guest)) {
      return { action: 'deny' }
    }
    if (isAllowedZgfaCloudConsoleUrl(url) && url !== 'about:blank') {
      openSharedSessionPopup(url, mainWindow)
      return { action: 'deny' }
    }
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url)
    }
    return { action: 'deny' }
  })
}
