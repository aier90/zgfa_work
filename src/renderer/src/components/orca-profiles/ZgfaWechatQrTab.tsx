import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertCircle, ArrowLeft, Loader2, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { ZgfaAuthSuccessPayload } from '../../../../shared/orca-profiles/zgfa-auth-types'

type Props = {
  onAuthenticated: (payload: Omit<ZgfaAuthSuccessPayload, 'ok'>) => void
}

type BindState = {
  bindToken: string
  nickname: string
  avatar: string
}

const PHONE_RE = /^1[3-9]\d{9}$/

export function ZgfaWechatQrTab({ onAuthenticated }: Props): React.JSX.Element {
  const [qrUrl, setQrUrl] = useState<string | null>(null)
  const [stateToken, setStateToken] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [expired, setExpired] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [bindState, setBindState] = useState<BindState | null>(null)

  const [phone, setPhone] = useState('')
  const [smsCode, setSmsCode] = useState('')
  const [inviteCode, setInviteCode] = useState('')
  const [sendingSms, setSendingSms] = useState(false)
  const [cooldown, setCooldown] = useState(0)
  const [submittingBind, setSubmittingBind] = useState(false)

  const mountedRef = useRef(true)
  const onAuthRef = useRef(onAuthenticated)
  onAuthRef.current = onAuthenticated

  const loadQr = useCallback(async () => {
    setLoading(true)
    setExpired(false)
    setError(null)
    setBindState(null)
    const res = await window.api.orcaProfiles.zgfaCreateWechatQr()
    if (!mountedRef.current) {
      return
    }
    setLoading(false)
    if (!res.ok) {
      setQrUrl(null)
      setStateToken(null)
      setError(res.message)
      return
    }
    setQrUrl(res.qrUrl)
    setStateToken(res.state)
  }, [])

  useEffect(() => {
    mountedRef.current = true
    void loadQr()
    return () => {
      mountedRef.current = false
    }
  }, [loadQr])

  useEffect(() => {
    if (!stateToken || expired || bindState) {
      return
    }
    let cancelled = false
    let inFlight = false
    const timer = window.setInterval(() => {
      if (cancelled || inFlight) {
        return
      }
      inFlight = true
      void window.api.orcaProfiles
        .zgfaPollWechatStatus({ state: stateToken })
        .then((res) => {
          if (cancelled || !mountedRef.current) {
            return
          }
          if (!res.ok) {
            if (res.code === 'expired' || res.code === 'invalid_state') {
              setExpired(true)
              setStateToken(null)
            } else {
              setError(res.message)
            }
            return
          }
          if (res.status === 'need_bind') {
            setBindState({
              bindToken: res.bindToken,
              nickname: res.nickname,
              avatar: res.avatar
            })
            setStateToken(null)
            return
          }
          if (res.status === 'success') {
            setStateToken(null)
            onAuthRef.current({
              auth: res.auth,
              activeProfileId: res.activeProfileId,
              profiles: res.profiles,
              user: res.user
            })
          }
        })
        .finally(() => {
          inFlight = false
        })
    }, 1500)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [stateToken, expired, bindState])

  useEffect(() => {
    if (cooldown <= 0) {
      return
    }
    const timer = window.setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000)
    return () => window.clearTimeout(timer)
  }, [cooldown])

  const handleSendBindSms = async (): Promise<void> => {
    const trimmed = phone.trim()
    if (!PHONE_RE.test(trimmed)) {
      setError('请输入正确的 11 位手机号')
      return
    }
    setError(null)
    setSendingSms(true)
    const res = await window.api.orcaProfiles.zgfaSendSms({ phone: trimmed, purpose: 'bind' })
    setSendingSms(false)
    if (!res.ok) {
      setError(res.message)
      return
    }
    setCooldown(60)
  }

  const handleBindSubmit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault()
    if (!bindState) {
      return
    }
    const trimmedPhone = phone.trim()
    const trimmedCode = smsCode.trim()
    if (!PHONE_RE.test(trimmedPhone)) {
      setError('请输入正确的 11 位手机号')
      return
    }
    if (!/^\d{4,8}$/.test(trimmedCode)) {
      setError('请输入短信验证码')
      return
    }
    setError(null)
    setSubmittingBind(true)
    const res = await window.api.orcaProfiles.zgfaBindWechatPhone({
      bindToken: bindState.bindToken,
      phone: trimmedPhone,
      smsCode: trimmedCode,
      ...(inviteCode.trim() ? { inviteCode: inviteCode.trim() } : {})
    })
    setSubmittingBind(false)
    if (!res.ok) {
      setError(res.message)
      return
    }
    onAuthRef.current({
      auth: res.auth,
      activeProfileId: res.activeProfileId,
      profiles: res.profiles,
      user: res.user
    })
  }

  if (bindState) {
    return (
      <form onSubmit={(e) => void handleBindSubmit(e)} className="space-y-4">
        <div className="flex items-center gap-3 rounded-lg border border-border bg-muted/40 p-3">
          {bindState.avatar ? (
            <img
              src={bindState.avatar}
              alt=""
              className="size-10 shrink-0 rounded-full object-cover"
            />
          ) : null}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-foreground">
              {bindState.nickname || '微信用户'}
            </p>
            <p className="text-xs text-muted-foreground">首次微信登录请绑定手机号完成注册</p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => void loadQr()}
            aria-label="返回微信扫码"
          >
            <ArrowLeft className="size-4" />
          </Button>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-muted-foreground" htmlFor="zgfa-bind-phone">
            手机号
          </label>
          <Input
            id="zgfa-bind-phone"
            type="tel"
            inputMode="numeric"
            maxLength={11}
            placeholder="请输入 11 位手机号"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            disabled={submittingBind}
            autoFocus
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-muted-foreground" htmlFor="zgfa-bind-sms">
            短信验证码
          </label>
          <div className="flex gap-2">
            <Input
              id="zgfa-bind-sms"
              type="text"
              inputMode="numeric"
              maxLength={8}
              placeholder="6 位验证码"
              value={smsCode}
              onChange={(e) => setSmsCode(e.target.value)}
              disabled={submittingBind}
            />
            <Button
              type="button"
              variant="outline"
              className="shrink-0"
              disabled={sendingSms || cooldown > 0 || submittingBind}
              onClick={() => void handleSendBindSms()}
            >
              {sendingSms ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : cooldown > 0 ? (
                `${cooldown}s`
              ) : (
                '获取验证码'
              )}
            </Button>
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-muted-foreground" htmlFor="zgfa-bind-invite">
            推荐码（选填）
          </label>
          <Input
            id="zgfa-bind-invite"
            type="text"
            placeholder="有推荐码可填写，无则留空"
            value={inviteCode}
            onChange={(e) => setInviteCode(e.target.value)}
            disabled={submittingBind}
          />
        </div>

        {error ? (
          <p className="flex items-center gap-1.5 text-xs text-destructive" role="alert">
            <AlertCircle className="size-3.5 shrink-0" />
            <span>{error}</span>
          </p>
        ) : null}

        <Button type="submit" className="w-full" disabled={submittingBind}>
          {submittingBind ? (
            <>
              <Loader2 className="size-4 animate-spin" />
              绑定并登录…
            </>
          ) : (
            '绑定并进入工作台'
          )}
        </Button>
      </form>
    )
  }

  return (
    <div className="flex flex-col items-center space-y-3 py-1">
      <div className="relative flex h-[264px] w-[264px] items-center justify-center overflow-hidden rounded-xl border border-border bg-white shadow-xs">
        {loading ? (
          <div className="flex flex-col items-center gap-2 text-xs text-zinc-500">
            <Loader2 className="size-5 animate-spin" />
            <span>正在加载微信二维码…</span>
          </div>
        ) : qrUrl ? (
          <iframe
            src={qrUrl}
            title="微信扫码登录"
            className="h-[264px] w-[264px] border-0 bg-white"
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
          />
        ) : (
          <div className="flex flex-col items-center gap-3 px-4 text-center text-xs text-zinc-600">
            <AlertCircle className="size-5 text-destructive" />
            <span>{error || '微信二维码加载失败'}</span>
            <Button type="button" size="sm" variant="outline" onClick={() => void loadQr()}>
              <RefreshCw className="size-3.5" />
              重试
            </Button>
          </div>
        )}

        {expired && qrUrl ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-background/90 backdrop-blur-[2px]">
            <p className="text-xs font-medium text-foreground">二维码已过期</p>
            <Button type="button" size="sm" onClick={() => void loadQr()}>
              <RefreshCw className="size-3.5" />
              刷新二维码
            </Button>
          </div>
        ) : null}
      </div>

      <p className="text-center text-xs text-muted-foreground">
        打开手机微信扫一扫，安全快捷登录众高账号
      </p>

      {error && qrUrl ? (
        <p className="flex items-center gap-1.5 text-xs text-destructive" role="alert">
          <AlertCircle className="size-3.5 shrink-0" />
          <span>{error}</span>
        </p>
      ) : null}
    </div>
  )
}
