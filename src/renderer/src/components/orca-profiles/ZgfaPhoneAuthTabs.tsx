import { useEffect, useState } from 'react'
import { AlertCircle, Eye, EyeOff, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { ZgfaAuthSuccessPayload } from '../../../../shared/orca-profiles/zgfa-auth-types'

type AuthSuccessCallback = (payload: Omit<ZgfaAuthSuccessPayload, 'ok'>) => void

const PHONE_RE = /^1[3-9]\d{9}$/

export function ZgfaSmsLoginForm({
  onAuthenticated
}: {
  onAuthenticated: AuthSuccessCallback
}): React.JSX.Element {
  const [phone, setPhone] = useState('')
  const [smsCode, setSmsCode] = useState('')
  const [inviteCode, setInviteCode] = useState('')
  const [sending, setSending] = useState(false)
  const [cooldown, setCooldown] = useState(0)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (cooldown <= 0) {
      return
    }
    const timer = window.setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000)
    return () => window.clearTimeout(timer)
  }, [cooldown])

  const handleSendSms = async (): Promise<void> => {
    const trimmed = phone.trim()
    if (!PHONE_RE.test(trimmed)) {
      setError('请输入正确的 11 位手机号')
      return
    }
    setError(null)
    setSending(true)
    const res = await window.api.orcaProfiles.zgfaSendSms({ phone: trimmed, purpose: 'login' })
    setSending(false)
    if (!res.ok) {
      setError(res.message)
      return
    }
    setCooldown(60)
  }

  const handleSubmit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault()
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
    setSubmitting(true)
    const res = await window.api.orcaProfiles.zgfaLoginSms({
      phone: trimmedPhone,
      smsCode: trimmedCode,
      ...(inviteCode.trim() ? { inviteCode: inviteCode.trim() } : {})
    })
    setSubmitting(false)
    if (!res.ok) {
      setError(res.message)
      return
    }
    onAuthenticated({
      auth: res.auth,
      activeProfileId: res.activeProfileId,
      profiles: res.profiles,
      user: res.user
    })
  }

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
      <div className="space-y-1.5">
        <label className="text-xs font-medium text-muted-foreground" htmlFor="zgfa-sms-phone">
          手机号
        </label>
        <Input
          id="zgfa-sms-phone"
          type="tel"
          inputMode="numeric"
          maxLength={11}
          placeholder="请输入 11 位手机号"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          disabled={submitting}
          autoFocus
        />
      </div>

      <div className="space-y-1.5">
        <label className="text-xs font-medium text-muted-foreground" htmlFor="zgfa-sms-code">
          短信验证码
        </label>
        <div className="flex gap-2">
          <Input
            id="zgfa-sms-code"
            type="text"
            inputMode="numeric"
            maxLength={8}
            placeholder="请输入 6 位验证码"
            value={smsCode}
            onChange={(e) => setSmsCode(e.target.value)}
            disabled={submitting}
          />
          <Button
            type="button"
            variant="outline"
            className="shrink-0"
            disabled={sending || cooldown > 0 || submitting}
            onClick={() => void handleSendSms()}
          >
            {sending ? (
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
        <label className="text-xs font-medium text-muted-foreground" htmlFor="zgfa-sms-invite">
          推荐码（选填，未注册手机号将自动创建账号）
        </label>
        <Input
          id="zgfa-sms-invite"
          type="text"
          placeholder="可留空"
          value={inviteCode}
          onChange={(e) => setInviteCode(e.target.value)}
          disabled={submitting}
        />
      </div>

      {error ? (
        <p className="flex items-center gap-1.5 text-xs text-destructive" role="alert">
          <AlertCircle className="size-3.5 shrink-0" />
          <span>{error}</span>
        </p>
      ) : null}

      <Button type="submit" className="w-full" disabled={submitting}>
        {submitting ? (
          <>
            <Loader2 className="size-4 animate-spin" />
            登录中…
          </>
        ) : (
          '登录 / 注册'
        )}
      </Button>
    </form>
  )
}

export function ZgfaPasswordLoginForm({
  onAuthenticated
}: {
  onAuthenticated: AuthSuccessCallback
}): React.JSX.Element {
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault()
    const trimmedPhone = phone.trim()
    if (!PHONE_RE.test(trimmedPhone)) {
      setError('请输入正确的 11 位手机号')
      return
    }
    if (!password) {
      setError('请输入密码')
      return
    }
    setError(null)
    setSubmitting(true)
    const res = await window.api.orcaProfiles.zgfaLoginPassword({
      phone: trimmedPhone,
      password
    })
    setSubmitting(false)
    if (!res.ok) {
      setError(res.message)
      return
    }
    onAuthenticated({
      auth: res.auth,
      activeProfileId: res.activeProfileId,
      profiles: res.profiles,
      user: res.user
    })
  }

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
      <div className="space-y-1.5">
        <label className="text-xs font-medium text-muted-foreground" htmlFor="zgfa-pwd-phone">
          手机号
        </label>
        <Input
          id="zgfa-pwd-phone"
          type="tel"
          inputMode="numeric"
          maxLength={11}
          placeholder="请输入 11 位手机号"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          disabled={submitting}
          autoFocus
        />
      </div>

      <div className="space-y-1.5">
        <label className="text-xs font-medium text-muted-foreground" htmlFor="zgfa-pwd-input">
          密码
        </label>
        <div className="relative">
          <Input
            id="zgfa-pwd-input"
            type={showPassword ? 'text' : 'password'}
            placeholder="请输入众高账号密码"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={submitting}
            className="pr-9"
          />
          <button
            type="button"
            tabIndex={-1}
            onClick={() => setShowPassword((prev) => !prev)}
            aria-label={showPassword ? '隐藏密码' : '显示密码'}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
          >
            {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        </div>
      </div>

      {error ? (
        <p className="flex items-center gap-1.5 text-xs text-destructive" role="alert">
          <AlertCircle className="size-3.5 shrink-0" />
          <span>{error}</span>
        </p>
      ) : null}

      <Button type="submit" className="w-full" disabled={submitting}>
        {submitting ? (
          <>
            <Loader2 className="size-4 animate-spin" />
            登录中…
          </>
        ) : (
          '立即登录'
        )}
      </Button>
    </form>
  )
}
