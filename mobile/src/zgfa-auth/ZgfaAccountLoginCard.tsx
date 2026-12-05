import { Pressable, Text, TextInput, View } from 'react-native'
import { OrcaLogo } from '../components/icons/OrcaLogo'
import { SheetPrimaryButton } from '../components/sheets/SheetPrimaryButton'
import { pressedStyle } from '../theme/mobile-theme'
import { useThemedStyles } from '../theme/themed-styles'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import { zgfaAccountStylesSheet } from './zgfa-account-styles'

type Props = {
  loginMode: 'sms' | 'password'
  phone: string
  smsCode: string
  password: string
  smsCountdown: number
  sendingSms: boolean
  submitting: boolean
  errorMessage: string
  infoMessage: string
  onChangeMode: (mode: 'sms' | 'password') => void
  onChangePhone: (value: string) => void
  onChangeSmsCode: (value: string) => void
  onChangePassword: (value: string) => void
  onSendSms: () => void
  onSubmit: () => void
}

export function ZgfaAccountLoginCard(props: Props) {
  const styles = useThemedStyles(zgfaAccountStylesSheet)
  const colors = useMobileColors()

  return (
    <View style={styles.card}>
      <View style={styles.brandRow}>
        <OrcaLogo size={40} />
        <View style={styles.brandText}>
          <Text style={styles.title}>登录众高账号</Text>
          <Text style={styles.subtitle}>登录后自动发现并直连你的电脑，无需扫码或配对码</Text>
        </View>
      </View>

      <View style={styles.segmentRow}>
        <Pressable
          style={[styles.segmentBtn, props.loginMode === 'sms' && styles.segmentBtnActive]}
          onPress={() => props.onChangeMode('sms')}
        >
          <Text style={[styles.segmentText, props.loginMode === 'sms' && styles.segmentTextActive]}>
            验证码登录
          </Text>
        </Pressable>
        <Pressable
          style={[styles.segmentBtn, props.loginMode === 'password' && styles.segmentBtnActive]}
          onPress={() => props.onChangeMode('password')}
        >
          <Text
            style={[styles.segmentText, props.loginMode === 'password' && styles.segmentTextActive]}
          >
            密码登录
          </Text>
        </Pressable>
      </View>

      <Text style={styles.label}>手机号</Text>
      <TextInput
        style={styles.input}
        value={props.phone}
        onChangeText={props.onChangePhone}
        placeholder="请输入手机号"
        placeholderTextColor={colors.textMuted}
        keyboardType="phone-pad"
        autoComplete="tel"
        maxLength={15}
      />

      {props.loginMode === 'sms' ? (
        <>
          <Text style={styles.label}>短信验证码</Text>
          <View style={styles.smsRow}>
            <TextInput
              style={[styles.input, styles.smsInput]}
              value={props.smsCode}
              onChangeText={props.onChangeSmsCode}
              placeholder="6 位验证码"
              placeholderTextColor={colors.textMuted}
              keyboardType="number-pad"
              autoComplete="sms-otp"
              maxLength={8}
              onSubmitEditing={props.onSubmit}
            />
            <Pressable
              style={({ pressed }) => [
                styles.smsBtn,
                (props.sendingSms || props.smsCountdown > 0) && styles.disabledBtn,
                pressed && pressedStyle
              ]}
              disabled={props.sendingSms || props.smsCountdown > 0}
              onPress={props.onSendSms}
            >
              <Text style={styles.smsBtnText}>
                {props.sendingSms
                  ? '发送中...'
                  : props.smsCountdown > 0
                    ? `${props.smsCountdown}s`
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
            value={props.password}
            onChangeText={props.onChangePassword}
            placeholder="请输入众高账号密码"
            placeholderTextColor={colors.textMuted}
            secureTextEntry
            autoComplete="password"
            onSubmitEditing={props.onSubmit}
          />
        </>
      )}

      {props.errorMessage ? <Text style={styles.errorText}>{props.errorMessage}</Text> : null}
      {props.infoMessage ? <Text style={styles.infoText}>{props.infoMessage}</Text> : null}

      <View style={styles.submitWrap}>
        <SheetPrimaryButton
          label="登录并自动连接电脑"
          busy={props.submitting}
          disabled={props.submitting}
          onPress={props.onSubmit}
        />
      </View>
    </View>
  )
}
