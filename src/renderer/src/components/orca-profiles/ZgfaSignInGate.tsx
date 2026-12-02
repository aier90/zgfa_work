import { useCallback, useEffect, useState } from 'react'
import { Loader2, Lock, QrCode, Smartphone } from 'lucide-react'
import { toast } from 'sonner'
import logo from '../../../../../resources/logo.svg'
import { SecuritySurface } from '@/components/ui/security-surface'
import { cn } from '@/lib/class-names'
import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'
import { useAppStore } from '@/store/index'
import type { ZgfaAuthSuccessPayload } from '../../../../shared/orca-profiles/zgfa-auth-types'
import { ZgfaPasswordLoginForm, ZgfaSmsLoginForm } from './ZgfaPhoneAuthTabs'
import { ZgfaWechatQrTab } from './ZgfaWechatQrTab'

type LoginMethod = 'wechat' | 'sms' | 'password'

const LOGIN_TABS: readonly { id: LoginMethod; label: string; icon: typeof QrCode }[] = [
  { id: 'wechat', label: '微信扫码', icon: QrCode },
  { id: 'sms', label: '短信登录', icon: Smartphone },
  { id: 'password', label: '密码登录', icon: Lock }
]

export function ZgfaSignInGate(): React.JSX.Element | null {
  const authStatus = useAppStore((state) => state.orcaProfileAuthStatus)
  const fetchAuthStatus = useAppStore((state) => state.fetchOrcaProfileAuthStatus)
  const applyZgfaAuthSession = useAppStore((state) => state.applyZgfaAuthSession)
  const [method, setMethod] = useState<LoginMethod>('wechat')

  useEffect(() => {
    if (authStatus === null) {
      void fetchAuthStatus()
    }
  }, [authStatus, fetchAuthStatus])

  const handleAuthenticated = useCallback(
    (payload: Omit<ZgfaAuthSuccessPayload, 'ok'>) => {
      applyZgfaAuthSession({
        auth: payload.auth,
        activeProfileId: payload.activeProfileId,
        profiles: payload.profiles
      })
      const label = payload.user.name || payload.user.phone || `UID ${payload.user.uid}`
      toast.success(`欢迎回来，${label}`)
    },
    [applyZgfaAuthSession]
  )

  if (authStatus === null) {
    return (
      <SecuritySurface>
        <div
          aria-busy="true"
          data-testid="zgfa-signin-gate-loading"
          className="fixed inset-0 z-[120] flex flex-col bg-background text-foreground"
        >
          <div className="h-[var(--app-header-height,36px)] w-full shrink-0 [-webkit-app-region:drag]" />
          <div className="flex flex-1 flex-col items-center justify-center gap-3">
            <img src={logo} alt="" aria-hidden className="size-10 object-contain" />
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" />
              <span>正在检查众高账号登录状态…</span>
            </div>
          </div>
        </div>
      </SecuritySurface>
    )
  }

  if (authStatus.state === 'connected') {
    return null
  }

  const reconnectRequired = authStatus.state === 'reconnect-required'

  return (
    <SecuritySurface>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="zgfa-signin-gate-title"
        data-testid="zgfa-signin-gate"
        className="fixed inset-0 z-[120] flex flex-col bg-background text-foreground"
      >
        {/* Keep the top titlebar draggable and clear of macOS traffic lights / Windows controls. */}
        <div className="h-[var(--app-header-height,36px)] w-full shrink-0 [-webkit-app-region:drag]" />

        <div className="flex flex-1 items-center justify-center overflow-y-auto px-6 py-8">
          <div className="w-full max-w-[400px] rounded-xl border border-border bg-card p-7 shadow-floating">
            <div className="flex flex-col items-center text-center">
              <div className="mb-3 flex size-12 items-center justify-center rounded-xl border border-border bg-background shadow-xs">
                <img src={logo} alt="" aria-hidden className="size-8 object-contain" />
              </div>
              <h1
                id="zgfa-signin-gate-title"
                className="text-lg font-semibold tracking-tight text-foreground"
              >
                登录众高AI工作台
              </h1>
              <p className="mt-1 text-xs text-muted-foreground">
                {reconnectRequired
                  ? '登录状态已过期，请重新登录众高账号'
                  : '请使用众高（ZGFA）账号登录以进入工作台'}
              </p>
            </div>

            <div
              role="tablist"
              aria-label="登录方式"
              className="mt-6 grid grid-cols-3 gap-1 rounded-lg bg-muted p-1"
            >
              {LOGIN_TABS.map(({ id, label, icon: Icon }) => {
                const active = method === id
                return (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setMethod(id)}
                    className={cn(
                      'flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition-colors',
                      active
                        ? 'bg-background text-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    <Icon className="size-3.5 shrink-0" aria-hidden />
                    <span>{label}</span>
                  </button>
                )
              })}
            </div>

            <div className="mt-5">
              {method === 'wechat' ? (
                <ZgfaWechatQrTab onAuthenticated={handleAuthenticated} />
              ) : method === 'sms' ? (
                <ZgfaSmsLoginForm onAuthenticated={handleAuthenticated} />
              ) : (
                <ZgfaPasswordLoginForm onAuthenticated={handleAuthenticated} />
              )}
            </div>

            <div className="mt-6 border-t border-border/60 pt-4 text-center text-2xs text-muted-foreground">
              登录即表示使用您的众高（ZGFA）统一账号体系 ·{' '}
              <button
                type="button"
                onClick={() => openAppHttpLink('https://www.zgfa.com', { destination: 'system' })}
                className="font-medium text-foreground underline underline-offset-2 hover:opacity-80"
              >
                zgfa.com
              </button>
            </div>
          </div>
        </div>
      </div>
    </SecuritySurface>
  )
}
