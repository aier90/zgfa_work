import { useState } from 'react'
import { Check, CircleUserRound, ExternalLink, RefreshCw, ShieldCheck } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useOrcaProfileAuthStatusRefresh } from '@/components/orca-profiles/use-orca-profile-auth-status-refresh'
import { translate } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'
import { useAppStore } from '@/store/index'
import { OrcaProfileSignOutConfirmDialog } from '../../../orca-profiles/OrcaProfileSignOutConfirmDialog'

export function accountStatusCopy(
  state: 'local' | 'unconfigured' | 'connected' | 'reconnect-required' | undefined,
  email: string | undefined,
  t: Translate = translate
): string {
  if (state === 'connected') {
    return email ?? t('auto.components.settings.orcaAccount.connected', 'Connected')
  }
  if (state === 'reconnect-required') {
    return '登录状态已过期，请重新登录众高账号。'
  }
  if (state === 'unconfigured') {
    return '众高认证服务暂不可用。'
  }
  if (state === 'local') {
    return '未登录众高账号'
  }
  return t('auto.components.settings.orcaAccount.checking', 'Checking account status…')
}

export function OrcaAccountHeader({
  name,
  avatarUrl,
  connected,
  line,
  children
}: {
  name: string | undefined
  avatarUrl?: string
  connected: boolean
  line: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="flex flex-wrap items-center gap-4">
      <div className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted text-muted-foreground">
        {avatarUrl ? (
          <img src={avatarUrl} alt="" className="size-full object-cover" />
        ) : (
          <CircleUserRound className="size-5" />
        )}
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-medium">{name?.trim() || '众高账号'}</p>
          {connected ? (
            <Badge variant="outline" className="text-2xs text-muted-foreground">
              <Check />
              已登录
            </Badge>
          ) : null}
        </div>
        <p className="text-xs text-muted-foreground wrap-anywhere">{line}</p>
      </div>
      {children}
    </div>
  )
}

export function OrcaAccountSettingsPane(): React.JSX.Element {
  const t = useTranslate()
  const authStatus = useAppStore((state) => state.orcaProfileAuthStatus)
  const refreshAuth = useAppStore((state) => state.refreshCurrentOrcaProfileAuth)
  const signOut = useAppStore((state) => state.signOutCurrentOrcaProfile)
  const [signOutOpen, setSignOutOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [refreshing, setRefreshing] = useState(false)

  const connected = authStatus?.state === 'connected'
  const cloud = authStatus?.cloud
  const statusLine =
    connected && cloud?.zgfaUid
      ? `${cloud.email}${cloud.email.includes(String(cloud.zgfaUid)) ? '' : ` · UID ${cloud.zgfaUid}`}`
      : accountStatusCopy(authStatus?.state, cloud?.email, t)

  useOrcaProfileAuthStatusRefresh()

  const handleRefresh = async (): Promise<void> => {
    if (refreshing) {
      return
    }
    setRefreshing(true)
    await refreshAuth()
    setRefreshing(false)
  }

  const confirmSignOut = async (): Promise<void> => {
    if (signingOut) {
      return
    }
    setSigningOut(true)
    const result = await signOut()
    setSigningOut(false)
    if (result) {
      setSignOutOpen(false)
    }
  }

  return (
    <>
      <div className="space-y-6">
        <OrcaAccountHeader
          name={cloud?.displayName}
          avatarUrl={cloud?.avatarUrl}
          connected={connected}
          line={statusLine}
        >
          {connected ? (
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={refreshing || signingOut}
                onClick={() => void handleRefresh()}
              >
                <RefreshCw className={refreshing ? 'size-3.5 animate-spin' : 'size-3.5'} />
                刷新状态
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={signingOut}
                onClick={() => setSignOutOpen(true)}
              >
                {t('auto.components.settings.orcaAccount.signOut', 'Sign out')}
              </Button>
            </div>
          ) : null}
        </OrcaAccountHeader>

        <div className="space-y-3 border-t border-border/60 pt-5">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <div className="space-y-1">
              <p className="text-sm font-medium">众高（ZGFA）统一账号体系</p>
              <p className="text-xs leading-5 text-muted-foreground">
                当前工作台使用众高 Auth v2 认证体系，令牌通过系统加密存储保存（90 天滚动续期）。支持微信扫码、手机号短信验证码与账号密码登录；退出登录将自动吊销本机令牌并返回登录页。
              </p>
            </div>
          </div>

          <div className="pl-7">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => openAppHttpLink('https://www.zgfa.com', { destination: 'system' })}
            >
              前往 zgfa.com 管理账号与密码
              <ExternalLink className="size-3.5" />
            </Button>
          </div>
        </div>
      </div>

      <OrcaProfileSignOutConfirmDialog
        open={signOutOpen}
        onOpenChange={setSignOutOpen}
        onConfirm={() => void confirmSignOut()}
        signingOut={signingOut}
      />
    </>
  )
}
