import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertCircle, Cloud, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useAppStore } from '@/store'
import { moveFocusToRendererBeforeWebviewDetach } from '@/components/browser-pane/host-guest/webview-registry'
import {
  ZGFA_CLOUD_CONSOLE_HOME_URL,
  ZGFA_CLOUD_CONSOLE_ORIGIN,
  type ZgfaCloudConsoleActionEvent
} from '../../../../shared/zgfa/zgfa-cloud-console-types'
import { ZgfaCloudToolbar } from './ZgfaCloudToolbar'

function buildEmbedUrl(path: string): string {
  return `${ZGFA_CLOUD_CONSOLE_ORIGIN}${path}?embed=zgfa-workbench`
}

function pathnameFromUrl(rawUrl: string): string {
  try {
    return new URL(rawUrl).pathname
  } catch {
    return '/servers'
  }
}

export default function ZgfaCloudPage(): React.JSX.Element {
  const closeZgfaCloudPage = useAppStore((s) => s.closeZgfaCloudPage)
  const authStatus = useAppStore((s) => s.orcaProfileAuthStatus)
  const signedIn = authStatus?.state === 'connected'
  const authKey = signedIn ? (authStatus.cloud?.cloudProfileId ?? 'connected') : 'signed-out'

  const containerRef = useRef<HTMLDivElement | null>(null)
  const webviewRef = useRef<Electron.WebviewTag | null>(null)
  const [phase, setPhase] = useState<'preparing' | 'ready' | 'error' | 'signed-out'>('preparing')
  const [errorMessage, setErrorMessage] = useState('')
  const [pageLoading, setPageLoading] = useState(true)
  const [loadFailedMessage, setLoadFailedMessage] = useState<string | null>(null)
  const [currentUrl, setCurrentUrl] = useState(ZGFA_CLOUD_CONSOLE_HOME_URL)
  const [canGoBack, setCanGoBack] = useState(false)
  const [canGoForward, setCanGoForward] = useState(false)
  const [syncingHosts, setSyncingHosts] = useState(false)
  const [sessionAttempt, setSessionAttempt] = useState(0)

  const detachWebview = useCallback(() => {
    const existing = webviewRef.current
    if (!existing) {
      return
    }
    webviewRef.current = null
    moveFocusToRendererBeforeWebviewDetach(existing)
    existing.remove()
  }, [])

  const updateNavState = useCallback((view: Electron.WebviewTag) => {
    try {
      setCanGoBack(view.canGoBack())
      setCanGoForward(view.canGoForward())
      const url = view.getURL()
      if (url && url !== 'about:blank') {
        setCurrentUrl(url)
      }
    } catch {
      // Guest may still be initializing before first commit.
    }
  }, [])

  const handleSyncHosts = useCallback(async () => {
    const api = window.api.zgfaCloudConsole
    if (!api) {
      return
    }
    setSyncingHosts(true)
    try {
      const res = await api.syncHosts()
      if (res.ok) {
        toast.success(res.message)
      } else {
        toast.error(res.message)
      }
    } catch {
      toast.error('同步众高云服务器失败，请稍后重试')
    } finally {
      setSyncingHosts(false)
    }
  }, [])

  useEffect(() => {
    const api = window.api.zgfaCloudConsole
    if (!api) {
      setPhase('error')
      setErrorMessage('当前环境不支持内嵌众高云控制台，请点击右上角在浏览器中打开。')
      return
    }
    if (!signedIn) {
      detachWebview()
      setPhase('signed-out')
      return
    }

    let disposed = false
    setPhase('preparing')
    setErrorMessage('')
    setLoadFailedMessage(null)

    void api.prepareSession({ forceRefresh: sessionAttempt > 0 }).then((res) => {
      if (disposed) {
        return
      }
      if (!res.ok) {
        detachWebview()
        setPhase('error')
        setErrorMessage(res.message)
        return
      }
      const container = containerRef.current
      if (!container) {
        return
      }
      detachWebview()
      const view = document.createElement('webview') as Electron.WebviewTag
      view.setAttribute('partition', res.partition)
      view.setAttribute('allowpopups', 'true')
      view.setAttribute('aria-label', '众高云控制台')
      view.style.display = 'flex'
      view.style.width = '100%'
      view.style.height = '100%'
      view.style.border = 'none'

      const onStartLoading = (): void => {
        setPageLoading(true)
        setLoadFailedMessage(null)
      }
      const onStopLoading = (): void => {
        setPageLoading(false)
        updateNavState(view)
      }
      const onNavigated = (event: Electron.DidNavigateEvent): void => {
        if (event.url && event.url !== 'about:blank') {
          setCurrentUrl(event.url)
        }
        updateNavState(view)
      }
      const onNavigatedInPage = (event: Electron.DidNavigateInPageEvent): void => {
        if (event.isMainFrame && event.url && event.url !== 'about:blank') {
          setCurrentUrl(event.url)
        }
        updateNavState(view)
      }
      const onFailLoad = (event: Electron.DidFailLoadEvent): void => {
        if (!event.isMainFrame || event.errorCode === -3) {
          return
        }
        setPageLoading(false)
        setLoadFailedMessage(`页面加载失败（${event.errorDescription || event.errorCode}）`)
      }

      view.addEventListener('did-start-loading', onStartLoading)
      view.addEventListener('did-stop-loading', onStopLoading)
      view.addEventListener('did-navigate', onNavigated)
      view.addEventListener('did-navigate-in-page', onNavigatedInPage)
      view.addEventListener('did-fail-load', onFailLoad)

      container.appendChild(view)
      webviewRef.current = view
      setCurrentUrl(res.url)
      setPageLoading(true)
      setPhase('ready')
      view.setAttribute('src', res.url)
    })

    return () => {
      disposed = true
      detachWebview()
    }
  }, [authKey, signedIn, sessionAttempt, detachWebview, updateNavState])

  useEffect(() => {
    const api = window.api.zgfaCloudConsole
    if (!api) {
      return
    }
    return api.onAction((event: ZgfaCloudConsoleActionEvent) => {
      if (event.type === 'session-cleared') {
        detachWebview()
        setPhase('signed-out')
        return
      }
      if (event.type === 'reauth-required') {
        setSessionAttempt((n) => n + 1)
        return
      }
      if (event.type === 'sync-host-request') {
        const label = event.name ? `${event.name}${event.ip ? ` (${event.ip})` : ''}` : event.ip
        const toastId = toast.loading(`正在同步「${label}」到工作台 SSH…`)
        const op = event.keyReady
          ? window.api.ssh.importZgfaCloudHost({ instanceId: event.instanceId })
          : window.api.ssh.upgradeAndImportZgfaCloudHost({ instanceId: event.instanceId })
        void op
          .then((res) => {
            if (res.ok) {
              toast.success(`已同步「${label}」到工作台 SSH，可直接关联项目或新建云端终端`, {
                id: toastId
              })
            } else {
              toast.error(res.message || `同步「${label}」失败`, { id: toastId })
            }
          })
          .catch(() => {
            toast.error(`同步「${label}」失败，请稍后重试`, { id: toastId })
          })
      }
    })
  }, [detachWebview])

  // Leaving the cloud console silently refreshes the SSH host & key pool for immediate binding.
  useEffect(() => {
    return () => {
      void window.api.zgfaCloudConsole?.syncHosts().catch(() => undefined)
    }
  }, [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        closeZgfaCloudPage()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [closeZgfaCloudPage])

  const navigateToPath = (path: string): void => {
    const targetUrl = buildEmbedUrl(path)
    setCurrentUrl(targetUrl)
    setLoadFailedMessage(null)
    if (webviewRef.current) {
      void webviewRef.current.loadURL(targetUrl).catch(() => undefined)
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-background">
      <ZgfaCloudToolbar
        ready={phase === 'ready'}
        signedIn={signedIn}
        activePath={pathnameFromUrl(currentUrl)}
        pageLoading={pageLoading}
        canGoBack={canGoBack}
        canGoForward={canGoForward}
        syncingHosts={syncingHosts}
        onNavigatePath={navigateToPath}
        onBack={() => webviewRef.current?.goBack()}
        onForward={() => webviewRef.current?.goForward()}
        onReload={() => {
          setLoadFailedMessage(null)
          webviewRef.current?.reload()
        }}
        onSyncHosts={() => void handleSyncHosts()}
        onOpenExternal={() => void window.api.shell.openUrl(currentUrl)}
        onClose={closeZgfaCloudPage}
      />

      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
        {/* Keep container mounted and laid out so Chromium never freezes the guest webview at 0x0. */}
        <div ref={containerRef} className="flex h-full min-h-0 w-full flex-1" />

        {phase === 'preparing' ? (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-background text-muted-foreground">
            <Loader2 className="size-6 animate-spin text-primary" />
            <p className="text-sm">正在使用众高工作台账号自动登录众高云…</p>
          </div>
        ) : null}

        {phase === 'signed-out' ? (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-background px-6 text-center">
            <Cloud className="size-8 text-muted-foreground/60" />
            <p className="text-sm font-medium text-foreground">请先登录众高账号</p>
            <p className="max-w-sm text-xs text-muted-foreground">
              众高云控制台与工作台账号保持同步登录；退出工作台后会自动清除云控制台会话。
            </p>
          </div>
        ) : null}

        {phase === 'error' || loadFailedMessage ? (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-background px-6 text-center">
            <AlertCircle className="size-8 text-destructive/80" />
            <p className="text-sm font-medium text-foreground">
              {loadFailedMessage || errorMessage || '众高云控制台暂时无法加载'}
            </p>
            <div className="flex items-center gap-2 pt-1">
              <Button
                size="sm"
                onClick={() => {
                  setLoadFailedMessage(null)
                  setSessionAttempt((n) => n + 1)
                }}
              >
                重试连接
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void window.api.shell.openUrl(currentUrl)}
              >
                在外部浏览器打开
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}
