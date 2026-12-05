import { Clipboard, ScanQrCode } from 'lucide-react-native'
import { useState, type ReactNode } from 'react'
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View
} from 'react-native'
import { TextInputModal } from '../components/sheets/TextInputModal'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { pressedStyle } from '../theme/mobile-theme'
import { useThemedStyles } from '../theme/themed-styles'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import { useZgfaAccountConnect } from './use-zgfa-account-connect'
import { ZgfaAccountHostsCard } from './ZgfaAccountHostsCard'
import { ZgfaAccountLoginCard } from './ZgfaAccountLoginCard'
import { zgfaAccountStylesSheet } from './zgfa-account-styles'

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
  const styles = useThemedStyles(zgfaAccountStylesSheet)
  const colors = useMobileColors()
  const t = useMobileTranslation()
  const [pasting, setPasting] = useState(false)
  const state = useZgfaAccountConnect(autoConnectOnSingle)
  const activeSession = state.session

  const wide =
    isWideLayout && contentMaxWidth
      ? { maxWidth: contentMaxWidth, width: '100%' as const, alignSelf: 'center' as const }
      : undefined

  return (
    <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={[styles.scrollContent, wide]} keyboardShouldPersistTaps="handled">
        {headerExtra}
        {!state.sessionLoaded ? (
          <View style={styles.loadingWrap}>
            <ActivityIndicator size="small" color={colors.textSecondary} />
          </View>
        ) : !activeSession ? (
          <ZgfaAccountLoginCard
            loginMode={state.loginMode}
            phone={state.phone}
            smsCode={state.smsCode}
            password={state.password}
            smsCountdown={state.smsCountdown}
            sendingSms={state.sendingSms}
            submitting={state.submitting}
            errorMessage={state.errorMessage}
            infoMessage={state.infoMessage}
            onChangeMode={state.setLoginMode}
            onChangePhone={state.setPhone}
            onChangeSmsCode={state.setSmsCode}
            onChangePassword={state.setPassword}
            onSendSms={() => void state.sendSms()}
            onSubmit={() => void state.submitLogin()}
          />
        ) : (
          <ZgfaAccountHostsCard
            session={activeSession}
            hosts={state.hosts}
            refreshing={state.refreshingHosts}
            connectingHostId={state.connectingHostId}
            connectingLabel={state.connectingLabel}
            errorMessage={state.errorMessage}
            onRefresh={() => void state.refreshHosts(activeSession, { allowAutoConnect: false })}
            onLogout={() => void state.logout()}
            onConnectHost={(h) => void state.connectHost(activeSession, h)}
          />
        )}

        <View style={styles.fallbackSection}>
          <Text style={styles.fallbackHint}>连接他人电脑或旧版桌面端</Text>
          <View style={styles.fallbackRow}>
            <Pressable
              style={({ pressed }) => [styles.fallbackBtn, pressed && pressedStyle]}
              onPress={onScanCode}
            >
              <ScanQrCode size={15} color={colors.textSecondary} />
              <Text style={styles.fallbackBtnText}>{t('app.pairScan.scanCode', 'Scan code')}</Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [styles.fallbackBtn, pressed && pressedStyle]}
              onPress={() => setPasting(true)}
            >
              <Clipboard size={15} color={colors.textSecondary} />
              <Text style={styles.fallbackBtnText}>{t('app.pairScan.pasteCode', 'Paste code')}</Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>

      <TextInputModal
        visible={pasting}
        title={t('app.pairScan.pasteCodeTitle', 'Paste pairing code')}
        message={t('app.pairScan.pasteCodeMessage', 'Copy the code shown under the QR on your computer.')}
        placeholder={t('app.pairScan.pasteCodePlaceholder', 'zgfa://pair?code=... or paste the code')}
        onSubmit={(code) => {
          setPasting(false)
          onPasteCode(code)
        }}
        onCancel={() => setPasting(false)}
      />
    </KeyboardAvoidingView>
  )
}
