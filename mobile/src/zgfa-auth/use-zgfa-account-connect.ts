import { useRouter } from 'expo-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { loadHostCatalog } from '../host-catalog/host-store'
import {
  loadMobileOnboardingSteps,
  mobileOnboardingDestination
} from '../onboarding/mobile-onboarding-plan'
import { parsePairingCode } from '../pairing/pairing'
import {
  startPreProfilePairing,
  type PreProfilePairingAttempt
} from '../pairing/pre-profile-pairing-coordinator'
import { triggerError, triggerSuccess } from '../platform/haptics/haptics'
import { useRefreshHostClient } from '../transport/connection/host-client-hooks'
import {
  fetchZgfaAccountHosts,
  loginZgfaWithPassword,
  loginZgfaWithSms,
  logoutZgfaAccount,
  requestZgfaHostAutoPair,
  sendZgfaSmsCode
} from './zgfa-account-client'
import {
  clearZgfaAccountSession,
  loadZgfaAccountSession,
  normalizeChinaPhone,
  type ZgfaAccountHost,
  type ZgfaAccountSession
} from './zgfa-account-storage'

const AUTO_PAIR_TIMEOUT_MS = 25_000
const POLL_INTERVAL_MS = 5_000

// Prevent auto-reconnecting a computer immediately after the user explicitly removed it on Home.
let autoConnectConsumedInProcess = false

export function useZgfaAccountConnect(autoConnectOnSingle: boolean) {
  const router = useRouter()
  const refreshHostClient = useRefreshHostClient()

  const [sessionLoaded, setSessionLoaded] = useState(false)
  const [session, setSession] = useState<ZgfaAccountSession | null>(null)
  const [loginMode, setLoginMode] = useState<'sms' | 'password'>('sms')
  const [phone, setPhone] = useState('')
  const [smsCode, setSmsCode] = useState('')
  const [password, setPassword] = useState('')
  const [smsCountdown, setSmsCountdown] = useState(0)
  const [sendingSms, setSendingSms] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [hosts, setHosts] = useState<ZgfaAccountHost[]>([])
  const [refreshingHosts, setRefreshingHosts] = useState(false)
  const [connectingHostId, setConnectingHostId] = useState<string | null>(null)
  const [connectingLabel, setConnectingLabel] = useState('')
  const [errorMessage, setErrorMessage] = useState('')
  const [infoMessage, setInfoMessage] = useState('')

  const mountedRef = useRef(true)
  const activeAttemptRef = useRef<PreProfilePairingAttempt | null>(null)
  const connectingRef = useRef(false)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      activeAttemptRef.current?.dispose()
      activeAttemptRef.current = null
    }
  }, [])

  useEffect(() => {
    if (smsCountdown <= 0) { return undefined }
    const timer = setTimeout(() => setSmsCountdown((prev) => Math.max(0, prev - 1)), 1000)
    return () => clearTimeout(timer)
  }, [smsCountdown])

  const connectHost = useCallback(
    async (activeSession: ZgfaAccountSession, target: ZgfaAccountHost) => {
      if (connectingRef.current) { return }
      if (!target.online) {
        setErrorMessage('这台电脑当前未在线，请先在电脑上打开「众高AI工作台」。')
        return
      }
      // If this computer is already paired locally with valid credentials, open it directly.
      const existingCatalog = await loadHostCatalog().catch(() => [])
      const existing = existingCatalog.find(
        (entry) =>
          entry.credentialStatus === 'ready' &&
          entry.profile?.relay?.relayHostId === target.relayHostId
      )
      if (existing) {
        router.replace(`/h/${existing.id}`)
        return
      }
      if (!target.autoPairSupported) {
        setErrorMessage('请先在电脑端点击「检查更新」升级至最新版众高AI工作台，或点击下方扫码连接。')
        return
      }
      connectingRef.current = true
      setConnectingHostId(target.relayHostId)
      setConnectingLabel(`正在免扫码直连「${target.hostName || '我的电脑'}」...`)
      setErrorMessage('')
      setInfoMessage('')
      try {
        const res = await requestZgfaHostAutoPair(activeSession.token, target.relayHostId)
        if (!mountedRef.current) { return }
        if (!res.ok) {
          if (res.status === 401) {
            await clearZgfaAccountSession()
            if (mountedRef.current) {
              setSession(null)
              setHosts([])
            }
          }
          triggerError()
          setErrorMessage(res.message)
          return
        }
        const offer = parsePairingCode(res.data.pairingUrl)
        if (!offer) {
          triggerError()
          setErrorMessage('电脑端返回的连接凭证格式异常，请重试。')
          return
        }
        setConnectingLabel('正在建立端到端加密通道...')
        activeAttemptRef.current?.dispose()
        const attempt = startPreProfilePairing({ offer, timeoutMs: AUTO_PAIR_TIMEOUT_MS })
        activeAttemptRef.current = attempt
        const { hostId } = await attempt.result
        attempt.dispose()
        if (activeAttemptRef.current === attempt) { activeAttemptRef.current = null }
        if (!mountedRef.current) { return }
        autoConnectConsumedInProcess = true
        refreshHostClient(hostId)
        triggerSuccess()
        const onboardingSteps = await loadMobileOnboardingSteps()
        if (mountedRef.current) { router.replace(mobileOnboardingDestination(onboardingSteps, hostId)) }
      } catch (err) {
        activeAttemptRef.current?.dispose()
        activeAttemptRef.current = null
        if (!mountedRef.current) { return }
        triggerError()
        const msg = err instanceof Error && err.message ? err.message : '连接超时，请确认电脑在线后重试'
        setErrorMessage(`连接失败：${msg}`)
      } finally {
        connectingRef.current = false
        if (mountedRef.current) {
          setConnectingHostId(null)
          setConnectingLabel('')
        }
      }
    },
    [refreshHostClient, router]
  )

  const refreshHosts = useCallback(
    async (
      activeSession: ZgfaAccountSession,
      options: { allowAutoConnect?: boolean; silent?: boolean } = {}
    ) => {
      if (!options.silent) { setRefreshingHosts(true) }
      try {
        const res = await fetchZgfaAccountHosts(activeSession.token)
        if (!mountedRef.current) { return }
        if (!res.ok) {
          if (res.status === 401) {
            await clearZgfaAccountSession()
            if (mountedRef.current) {
              setSession(null)
              setHosts([])
              setErrorMessage('众高账号登录已过期，请重新登录。')
            }
          } else if (!options.silent) {
            setErrorMessage(res.message)
          }
          return
        }
        setErrorMessage('')
        setHosts(res.data.hosts)
        if (options.allowAutoConnect && !autoConnectConsumedInProcess && !connectingRef.current) {
          const connectable = res.data.hosts.filter((h) => h.online && h.autoPairSupported)
          if (connectable.length === 1 && connectable[0]) {
            autoConnectConsumedInProcess = true
            await connectHost(activeSession, connectable[0])
          }
        }
      } finally {
        if (mountedRef.current && !options.silent) { setRefreshingHosts(false) }
      }
    },
    [connectHost]
  )

  useEffect(() => {
    let cancelled = false
    void loadZgfaAccountSession().then((loaded) => {
      if (cancelled) { return }
      setSession(loaded)
      setSessionLoaded(true)
      if (loaded) { void refreshHosts(loaded, { allowAutoConnect: autoConnectOnSingle }) }
    })
    return () => { cancelled = true }
  }, [autoConnectOnSingle, refreshHosts])

  useEffect(() => {
    if (!session) { return undefined }
    const timer = setInterval(() => {
      if (AppState.currentState === 'active' && !connectingRef.current) {
        void refreshHosts(session, { allowAutoConnect: autoConnectOnSingle, silent: true })
      }
    }, POLL_INTERVAL_MS)
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active' && !connectingRef.current) {
        void refreshHosts(session, { allowAutoConnect: autoConnectOnSingle, silent: true })
      }
    })
    return () => {
      clearInterval(timer)
      sub.remove()
    }
  }, [autoConnectOnSingle, refreshHosts, session])

  const sendSms = async () => {
    const cleanPhone = normalizeChinaPhone(phone)
    if (!/^1[3-9]\d{9}$/.test(cleanPhone)) {
      setErrorMessage('请输入正确的 11 位手机号')
      return
    }
    setSendingSms(true)
    setErrorMessage('')
    setInfoMessage('')
    try {
      const res = await sendZgfaSmsCode(cleanPhone)
      if (!mountedRef.current) { return }
      if (!res.ok) {
        setErrorMessage(res.message)
        return
      }
      setInfoMessage('验证码已发送，请查收短信')
      setSmsCountdown(60)
    } finally {
      if (mountedRef.current) { setSendingSms(false) }
    }
  }

  const submitLogin = async () => {
    const cleanPhone = normalizeChinaPhone(phone)
    if (!/^1[3-9]\d{9}$/.test(cleanPhone)) { setErrorMessage('请输入正确的 11 位手机号'); return }
    if (loginMode === 'sms' && smsCode.trim().length < 4) { setErrorMessage('请输入短信验证码'); return }
    if (loginMode === 'password' && !password) { setErrorMessage('请输入登录密码'); return }
    setSubmitting(true)
    setErrorMessage('')
    setInfoMessage('')
    try {
      const res =
        loginMode === 'sms'
          ? await loginZgfaWithSms(cleanPhone, smsCode.trim())
          : await loginZgfaWithPassword(cleanPhone, password)
      if (!mountedRef.current) { return }
      if (!res.ok) {
        triggerError()
        setErrorMessage(res.message)
        return
      }
      triggerSuccess()
      autoConnectConsumedInProcess = false
      setSession(res.data)
      setSmsCode('')
      setPassword('')
      await refreshHosts(res.data, { allowAutoConnect: true })
    } finally {
      if (mountedRef.current) { setSubmitting(false) }
    }
  }

  const logout = async () => {
    if (!session) { return }
    const token = session.token
    setSession(null)
    setHosts([])
    setErrorMessage('')
    setInfoMessage('')
    autoConnectConsumedInProcess = false
    await logoutZgfaAccount(token)
  }

  return {
    sessionLoaded, session, loginMode, phone, setPhone, smsCode, setSmsCode,
    password, setPassword, smsCountdown, sendingSms, submitting, hosts,
    refreshingHosts, connectingHostId, connectingLabel, errorMessage, infoMessage,
    sendSms, submitLogin, logout, refreshHosts, connectHost,
    setLoginMode: (m: 'sms' | 'password') => {
      setLoginMode(m)
      setErrorMessage('')
    }
  }
}
