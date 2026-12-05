import { useRouter } from 'expo-router'
import { Clipboard, Laptop, LogOut, RefreshCw, ScanQrCode } from 'lucide-react-native'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View
} from 'react-native'
import { OrcaLogo } from '../components/icons/OrcaLogo'
import { SheetPrimaryButton } from '../components/sheets/SheetPrimaryButton'
import { TextInputModal } from '../components/sheets/TextInputModal'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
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
import { pressedStyle, radii, spacing, type as textType } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import { useRefreshHostClient } from '../transport/connection/host-client-hooks'
import {
  clearZgfaAccountSession,
  fetchZgfaAccountHosts,
  formatZgfaPlatform,
  loadZgfaAccountSession,
  loginZgfaWithPassword,
  loginZgfaWithSms,
  logoutZgfaAccount,
  maskZgfaPhone,
  requestZgfaHostAutoPair,
  sendZgfaSmsCode,
  type ZgfaAccountHost,
  type ZgfaAccountSession
} from './zgfa-account-client'

const AUTO_PAIR_TIMEOUT_MS = 25_000
const POLL_INTERVAL_MS = 5_000

type Props = {
  autoConnectOnSingle?: boolean
  contentMaxWidth?: number
  isWideLayout?: boolean
  onScanCode: () => void
  onPasteCode: (code: string) => void
  headerExtra?: ReactNode
}

export function ZgfaAccountConnectView({
  autoConnectOnSingle = false,
  contentMaxWidth,
  isWideLayout = false,
  onScanCode,
  onPasteCode,
  headerExtra
}: Props) {
  const styles = useThemedStyles(stylesSheet)
  const colors = useMobileColors()
  const t = useMobileTranslation()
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
  const [pasting, setPasting] = useState(false)

  const mountedRef = useRef(true)
  const activeAttemptRef = useRef<PreProfilePairingAttempt | null>(null)
  const connectingRef = useRef(false)
  const autoConnectTriedRef = useRef(false)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      activeAttemptRef.current?.dispose()
      activeAttemptRef.current = null
    }
  }, [])

  useEffect(() => {
    if (smsCountdown <= 0) {
      return undefined
    }
    const timer = setTimeout(() => setSmsCountdown((prev) => Math.max(0, prev - 1)), 1000)
    return () => clearTimeout(timer)
  }, [smsCountdown])

  const connectHost = useCallback(
    async (activeSession: ZgfaAccountSession, target: ZgfaAccountHost) => {
      if (connectingRef.current) {
        return
      }
      if (!target.online) {
        setErrorMessage('这台电脑当前未在线，请先在电脑上打开「众高AI工作台」。')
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
        if (!mountedRef.current) {
          return
        }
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
        setConnectingLabel(`正在建立端到端加密通道...`)
        activeAttemptRef.current?.dispose()
        const attempt = startPreProfilePairing({
          offer,
          timeoutMs: AUTO_PAIR_TIMEOUT_MS
        })
        activeAttemptRef.current = attempt
        const { hostId } = await attempt.result
        attempt.dispose()
        if (activeAttemptRef.current === attempt) {
          activeAttemptRef.current = null
        }
        if (!mountedRef.current) {
          return
        }
        refreshHostClient(hostId)
        triggerSuccess()
        const onboardingSteps = await loadMobileOnboardingSteps()
        if (!mountedRef.current) {
          return
        }
        router.replace(mobileOnboardingDestination(onboardingSteps, hostId))
      } catch (err) {
        activeAttemptRef.current?.dispose()
        activeAttemptRef.current = null
        if (!mountedRef.current) {
          return
        }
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
      if (!options.silent) {
        setRefreshingHosts(true)
      }
      try {
        const res = await fetchZgfaAccountHosts(activeSession.token)
        if (!mountedRef.current) {
          return
        }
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
        if (
          options.allowAutoConnect &&
          !autoConnectTriedRef.current &&
          !connectingRef.current
        ) {
          const connectable = res.data.hosts.filter((h) => h.online && h.autoPairSupported)
          if (connectable.length === 1 && connectable[0]) {
            autoConnectTriedRef.current = true
            await connectHost(activeSession, connectable[0])
          }
        }
      } finally {
        if (mountedRef.current && !options.silent) {
          setRefreshingHosts(false)
        }
      }
    },
    [connectHost]
  )

  useEffect(() => {
    let cancelled = false
    void loadZgfaAccountSession().then((loaded) => {
      if (cancelled) {
        return
      }
      setSession(loaded)
      setSessionLoaded(true)
      if (loaded) {
        void refreshHosts(loaded, { allowAutoConnect: autoConnectOnSingle })
      }
    })
    return () => {
      cancelled = true
    }
  }, [autoConnectOnSingle, refreshHosts])

  useEffect(() => {
    if (!session) {
      return undefined
    }
    const timer = setInterval(() => {
      if (!connectingRef.current) {
        void refreshHosts(session, {
          allowAutoConnect: autoConnectOnSingle,
          silent: true
        })
      }
    }, POLL_INTERVAL_MS)
    return () => clearInterval(timer)
  }, [autoConnectOnSingle, refreshHosts, session])

  const handleSendSms = async () => {
    const cleanPhone = phone.trim()
    if (!/^1\d{10}$/.test(cleanPhone)) {
      setErrorMessage('请输入正确的 11 位手机号')
      return
    }
    setSendingSms(true)
    setErrorMessage('')
    setInfoMessage('')
    try {
      const res = await sendZgfaSmsCode(cleanPhone)
      if (!mountedRef.current) {
        return
      }
      if (!res.ok) {
        setErrorMessage(res.message)
        return
      }
      setInfoMessage('验证码已发送，请查收短信')
      setSmsCountdown(60)
    } finally {
      if (mountedRef.current) {
        setSendingSms(false)
      }
    }
  }

  const handleLogin = async () => {
    const cleanPhone = phone.trim()
    if (!/^1\d{10}$/.test(cleanPhone)) {
      setErrorMessage('请输入正确的 11 位手机号')
      return
    }
    if (loginMode === 'sms' && smsCode.trim().length < 4) {
      setErrorMessage('请输入短信验证码')
      return
    }
    if (loginMode === 'password' && !password) {
      setErrorMessage('请输入登录密码')
      return
    }
    setSubmitting(true)
    setErrorMessage('')
    setInfoMessage('')
    try {
      const res =
        loginMode === 'sms'
          ? await loginZgfaWithSms(cleanPhone, smsCode.trim())
          : await loginZgfaWithPassword(cleanPhone, password)
      if (!mountedRef.current) {
        return
      }
      if (!res.ok) {
        triggerError()
        setErrorMessage(res.message)
        return
      }
      triggerSuccess()
      autoConnectTriedRef.current = false
      setSession(res.data)
      setSmsCode('')
      setPassword('')
      await refreshHosts(res.data, { allowAutoConnect: true })
    } finally {
      if (mountedRef.current) {
        setSubmitting(false)
      }
    }
  }

  const handleLogout = async () => {
    if (!session) {
      return
    }
    const token = session.token
    setSession(null)
    setHosts([])
    setErrorMessage('')
    setInfoMessage('')
    autoConnectTriedRef.current = false
    await logoutZgfaAccount(token)
  }

  const wide =
    isWideLayout && contentMaxWidth
      ? { maxWidth: contentMaxWidth, width: '100%' as const, alignSelf: 'center' as const }
      : undefined

  return (
    <KeyboardAvoidingView
      style={styles.fill}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={[styles.scrollContent, wide]}
        keyboardShouldPersistTaps="handled"
      >
        {headerExtra}

        {!sessionLoaded ? (
          <View style={styles.loadingWrap}>
            <ActivityIndicator size="small" color={colors.textSecondary} />
          </View>
        ) : !session ? (
          <View style={styles.card}>
            <View style={styles.brandRow}>
              <OrcaLogo size={40} />
              <View style={styles.brandText}>
                <Text style={styles.title}>登录众高账号</Text>
                <Text style={styles.subtitle}>
                  登录后自动发现并直连你的电脑，无需扫码或配对码
                </Text>
              </View>
            </View>

            <View style={styles.segmentRow}>
              <Pressable
                style={[styles.segmentBtn, loginMode === 'sms' && styles.segmentBtnActive]}
                onPress={() => {
                  setLoginMode('sms')
                  setErrorMessage('')
                }}
              >
                <Text
                  style={[styles.segmentText, loginMode === 'sms' && styles.segmentTextActive]}
                >
                  验证码登录
                </Text>
              </Pressable>
              <Pressable
                style={[styles.segmentBtn, loginMode === 'password' && styles.segmentBtnActive]}
                onPress={() => {
                  setLoginMode('password')
                  setErrorMessage('')
                }}
              >
                <Text
                  style={[
                    styles.segmentText,
                    loginMode === 'password' && styles.segmentTextActive
                  ]}
                >
                  密码登录
                </Text>
              </Pressable>
            </View>

            <Text style={styles.label}>手机号</Text>
            <TextInput
              style={styles.input}
              value={phone}
              onChangeText={setPhone}
              placeholder="请输入手机号"
              placeholderTextColor={colors.textMuted}
              keyboardType="phone-pad"
              autoComplete="tel"
              maxLength={15}
            />

            {loginMode === 'sms' ? (
              <>
                <Text style={styles.label}>短信验证码</Text>
                <View style={styles.smsRow}>
                  <TextInput
                    style={[styles.input, styles.smsInput]}
                    value={smsCode}
                    onChangeText={setSmsCode}
                    placeholder="6 位验证码"
                    placeholderTextColor={colors.textMuted}
                    keyboardType="number-pad"
                    autoComplete="sms-otp"
                    maxLength={8}
                    onSubmitEditing={() => void handleLogin()}
                  />
                  <Pressable
                    style={({ pressed }) => [
                      styles.smsBtn,
                      (sendingSms || smsCountdown > 0) && styles.disabledBtn,
                      pressed && pressedStyle
                    ]}
                    disabled={sendingSms || smsCountdown > 0}
                    onPress={() => void handleSendSms()}
                  >
                    <Text style={styles.smsBtnText}>
                      {sendingSms
                        ? '发送中...'
                        : smsCountdown > 0
                          ? `${smsCountdown}s`
                          : '获取验证码'}
                    </Text>
                  </Pressable>
                </View>
              </>
            ) : (
              <>
                <Text style={styles.label}>登录密码</Text>
                <TextInput
                  style={styles.input}
                  value={password}
                  onChangeText={setPassword}
                  placeholder="请输入众高账号密码"
                  placeholderTextColor={colors.textMuted}
                  secureTextEntry
                  autoComplete="password"
                  onSubmitEditing={() => void handleLogin()}
                />
              </>
            )}

            {errorMessage ? <Text style={styles.errorText}>{errorMessage}</Text> : null}
            {infoMessage ? <Text style={styles.infoText}>{infoMessage}</Text> : null}

            <View style={styles.submitWrap}>
              <SheetPrimaryButton
                label="登录并自动连接电脑"
                busy={submitting}
                disabled={submitting}
                onPress={() => void handleLogin()}
              />
            </View>
          </View>
        ) : (
          <View style={styles.card}>
            <View style={styles.accountHeader}>
              <View style={styles.brandText}>
                <Text style={styles.title}>
                  {session.user.name ||
                    (session.user.phone
                      ? maskZgfaPhone(session.user.phone)
                      : `ZGFA${session.user.uid}`)}
                </Text>
                <Text style={styles.subtitle}>
                  {session.user.phone
                    ? `${maskZgfaPhone(session.user.phone)} · UID ${session.user.uid}`
                    : `UID ${session.user.uid}`}
                </Text>
              </View>
              <View style={styles.accountActions}>
                <Pressable
                  style={({ pressed }) => [styles.iconChip, pressed && pressedStyle]}
                  disabled={refreshingHosts}
                  onPress={() => void refreshHosts(session, { allowAutoConnect: false })}
                >
                  <RefreshCw size={15} color={colors.textPrimary} />
                </Pressable>
                <Pressable
                  style={({ pressed }) => [styles.iconChip, pressed && pressedStyle]}
                  onPress={() => void handleLogout()}
                >
                  <LogOut size={15} color={colors.textSecondary} />
                </Pressable>
              </View>
            </View>

            {connectingLabel ? (
              <View style={styles.connectingBanner}>
                <ActivityIndicator size="small" color={colors.accentBlue} />
                <Text style={styles.connectingText}>{connectingLabel}</Text>
              </View>
            ) : null}

            {errorMessage ? <Text style={styles.errorText}>{errorMessage}</Text> : null}

            {hosts.length === 0 ? (
              <View style={styles.emptyHostsBox}>
                <Laptop size={28} color={colors.textMuted} />
                <Text style={styles.emptyHostsTitle}>正在查找你的在线电脑</Text>
                <Text style={styles.emptyHostsSub}>
                  请在电脑上打开「众高AI工作台」并登录同一众高账号，App 将自动发现并直连。
                </Text>
              </View>
            ) : (
              <View style={styles.hostList}>
                {hosts.map((item) => {
                  const busy = connectingHostId === item.relayHostId
                  const platformLabel = formatZgfaPlatform(item.platform)
                  const detail = item.online
                    ? `${platformLabel}${item.appVersion ? ` · v${item.appVersion}` : ''} · 在线`
                    : `${platformLabel} · 离线`
                  return (
                    <Pressable
                      key={item.relayHostId}
                      style={({ pressed }) => [styles.hostRow, pressed && pressedStyle]}
                      disabled={Boolean(connectingHostId)}
                      onPress={() => void connectHost(session, item)}
                    >
                      <View
                        style={[
                          styles.statusDot,
                          item.online ? styles.statusDotOnline : styles.statusDotOffline
                        ]}
                      />
                      <View style={styles.hostInfo}>
                        <Text style={styles.hostName} numberOfLines={1}>
                          {item.hostName || '我的电脑'}
                        </Text>
                        <Text style={styles.hostSub} numberOfLines={1}>
                          {detail}
                        </Text>
                      </View>
                      {busy ? (
                        <ActivityIndicator size="small" color={colors.accentBlue} />
                      ) : item.online ? (
                        <Text
                          style={
                            item.autoPairSupported ? styles.connectBadge : styles.upgradeBadge
                          }
                        >
                          {item.autoPairSupported ? '连接' : '需升级电脑端'}
                        </Text>
                      ) : null}
                    </Pressable>
                  )
                })}
              </View>
            )}
          </View>
        )}

        {/* Secondary fallback for QR / manual pairing code */}
        <View style={styles.fallbackSection}>
          <Text style={styles.fallbackHint}>连接他人电脑或旧版桌面端</Text>
          <View style={styles.fallbackRow}>
            <Pressable
              style={({ pressed }) => [styles.fallbackBtn, pressed && pressedStyle]}
              onPress={onScanCode}
            >
              <ScanQrCode size={15} color={colors.textSecondary} />
              <Text style={styles.fallbackBtnText}>
                {t('app.pairScan.scanCode', 'Scan code')}
              </Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [styles.fallbackBtn, pressed && pressedStyle]}
              onPress={() => setPasting(true)}
            >
              <Clipboard size={15} color={colors.textSecondary} />
              <Text style={styles.fallbackBtnText}>
                {t('app.pairScan.pasteCode', 'Paste code')}
              </Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>

      <TextInputModal
        visible={pasting}
        title={t('app.pairScan.pasteCodeTitle', 'Paste pairing code')}
        message={t(
          'app.pairScan.pasteCodeMessage',
          'Copy the code shown under the QR on your computer.'
        )}
        placeholder={t(
          'app.pairScan.pasteCodePlaceholder',
          'zgfa://pair?code=... or paste the code'
        )}
        onSubmit={(code) => {
          setPasting(false)
          onPasteCode(code)
        }}
        onCancel={() => setPasting(false)}
      />
    </KeyboardAvoidingView>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  fill: {
    flex: 1
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.xl,
    gap: spacing.lg
  },
  loadingWrap: {
    paddingVertical: spacing.xl,
    alignItems: 'center'
  },
  card: {
    backgroundColor: colors.bgPanel,
    borderRadius: radii.surface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    padding: spacing.lg
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: spacing.lg
  },
  brandText: {
    flex: 1
  },
  title: {
    ...textType.detailTitle,
    color: colors.textPrimary
  },
  subtitle: {
    ...textType.footnote,
    color: colors.textSecondary,
    marginTop: 2
  },
  segmentRow: {
    flexDirection: 'row',
    backgroundColor: colors.bgRaised,
    borderRadius: radii.control,
    padding: 3,
    marginBottom: spacing.md
  },
  segmentBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: radii.control - 2
  },
  segmentBtnActive: {
    backgroundColor: colors.bgPanel
  },
  segmentText: {
    ...textType.buttonCompact,
    color: colors.textSecondary
  },
  segmentTextActive: {
    color: colors.textPrimary
  },
  label: {
    ...textType.sectionHeader,
    color: colors.textSecondary,
    marginBottom: 6,
    marginTop: spacing.sm
  },
  input: {
    ...textType.field,
    backgroundColor: colors.bgRaised,
    borderColor: colors.borderSubtle,
    borderWidth: 1,
    borderRadius: radii.control,
    color: colors.textPrimary,
    paddingHorizontal: spacing.md,
    paddingVertical: 10
  },
  smsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm
  },
  smsInput: {
    flex: 1
  },
  smsBtn: {
    backgroundColor: colors.bgRaised,
    borderColor: colors.borderSubtle,
    borderWidth: 1,
    borderRadius: radii.control,
    paddingHorizontal: spacing.md,
    paddingVertical: 12
  },
  disabledBtn: {
    opacity: 0.55
  },
  smsBtnText: {
    ...textType.buttonCompact,
    color: colors.textPrimary
  },
  submitWrap: {
    marginTop: spacing.lg
  },
  errorText: {
    ...textType.footnote,
    color: colors.statusRed,
    marginTop: spacing.sm
  },
  infoText: {
    ...textType.footnote,
    color: colors.agentDone,
    marginTop: spacing.sm
  },
  accountHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingBottom: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.separator
  },
  accountActions: {
    flexDirection: 'row',
    gap: spacing.xs
  },
  iconChip: {
    width: 34,
    height: 34,
    borderRadius: radii.control,
    backgroundColor: colors.bgRaised,
    alignItems: 'center',
    justifyContent: 'center'
  },
  connectingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.md,
    padding: spacing.sm + 2,
    borderRadius: radii.control,
    backgroundColor: colors.bgRaised
  },
  connectingText: {
    ...textType.footnote,
    color: colors.textPrimary,
    flex: 1
  },
  emptyHostsBox: {
    alignItems: 'center',
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.md,
    gap: spacing.xs
  },
  emptyHostsTitle: {
    ...textType.emptyTitle,
    color: colors.textPrimary,
    marginTop: spacing.xs
  },
  emptyHostsSub: {
    ...textType.footnote,
    color: colors.textSecondary,
    textAlign: 'center'
  },
  hostList: {
    marginTop: spacing.md,
    gap: spacing.sm
  },
  hostRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 2,
    backgroundColor: colors.bgRaised,
    borderRadius: radii.control,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 4
  },
  statusDot: {
    width: 9,
    height: 9,
    borderRadius: radii.pill
  },
  statusDotOnline: {
    backgroundColor: colors.agentDone
  },
  statusDotOffline: {
    backgroundColor: colors.textMuted
  },
  hostInfo: {
    flex: 1
  },
  hostName: {
    ...textType.rowTitle,
    color: colors.textPrimary,
    fontWeight: '600'
  },
  hostSub: {
    ...textType.rowSubtitle,
    color: colors.textSecondary,
    marginTop: 2
  },
  connectBadge: {
    ...textType.buttonCompact,
    color: colors.accentBlue
  },
  upgradeBadge: {
    ...textType.buttonCompact,
    color: colors.statusAmberText
  },
  fallbackSection: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingTop: spacing.xs
  },
  fallbackHint: {
    ...textType.meta,
    color: colors.textMuted
  },
  fallbackRow: {
    flexDirection: 'row',
    gap: spacing.sm
  },
  fallbackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radii.control,
    backgroundColor: colors.bgPanel,
    borderWidth: 1,
    borderColor: colors.borderSubtle
  },
  fallbackBtnText: {
    ...textType.buttonCompact,
    color: colors.textSecondary
  }
}))
