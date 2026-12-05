import { Laptop, LogOut, RefreshCw } from 'lucide-react-native'
import { ActivityIndicator, Pressable, Text, View } from 'react-native'
import { pressedStyle } from '../theme/mobile-theme'
import { useThemedStyles } from '../theme/themed-styles'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import {
  formatZgfaPlatform,
  maskZgfaPhone,
  type ZgfaAccountHost,
  type ZgfaAccountSession
} from './zgfa-account-storage'
import { zgfaAccountStylesSheet } from './zgfa-account-styles'

type Props = {
  session: ZgfaAccountSession
  hosts: ZgfaAccountHost[]
  refreshing: boolean
  connectingHostId: string | null
  connectingLabel: string
  errorMessage: string
  onRefresh: () => void
  onLogout: () => void
  onConnectHost: (host: ZgfaAccountHost) => void
}

export function ZgfaAccountHostsCard(props: Props) {
  const styles = useThemedStyles(zgfaAccountStylesSheet)
  const colors = useMobileColors()
  const { user } = props.session

  return (
    <View style={styles.card}>
      <View style={styles.accountHeader}>
        <View style={styles.brandText}>
          <Text style={styles.title}>
            {user.name || (user.phone ? maskZgfaPhone(user.phone) : `ZGFA${user.uid}`)}
          </Text>
          <Text style={styles.subtitle}>
            {user.phone ? `${maskZgfaPhone(user.phone)} · UID ${user.uid}` : `UID ${user.uid}`}
          </Text>
        </View>
        <View style={styles.accountActions}>
          <Pressable
            style={({ pressed }) => [styles.iconChip, pressed && pressedStyle]}
            disabled={props.refreshing}
            onPress={props.onRefresh}
          >
            <RefreshCw size={15} color={colors.textPrimary} />
          </Pressable>
          <Pressable
            style={({ pressed }) => [styles.iconChip, pressed && pressedStyle]}
            onPress={props.onLogout}
          >
            <LogOut size={15} color={colors.textSecondary} />
          </Pressable>
        </View>
      </View>

      {props.connectingLabel ? (
        <View style={styles.connectingBanner}>
          <ActivityIndicator size="small" color={colors.accentBlue} />
          <Text style={styles.connectingText}>{props.connectingLabel}</Text>
        </View>
      ) : null}

      {props.errorMessage ? <Text style={styles.errorText}>{props.errorMessage}</Text> : null}

      {props.hosts.length === 0 ? (
        <View style={styles.emptyHostsBox}>
          <Laptop size={28} color={colors.textMuted} />
          <Text style={styles.emptyHostsTitle}>正在查找你的在线电脑</Text>
          <Text style={styles.emptyHostsSub}>
            请在电脑上打开「众高AI工作台」并登录同一众高账号，App 将自动发现并直连。
          </Text>
        </View>
      ) : (
        <View style={styles.hostList}>
          {props.hosts.map((item) => {
            const busy = props.connectingHostId === item.relayHostId
            const platformLabel = formatZgfaPlatform(item.platform)
            const detail = item.online
              ? `${platformLabel}${item.appVersion ? ` · v${item.appVersion}` : ''} · 在线`
              : `${platformLabel} · 离线`
            return (
              <Pressable
                key={item.relayHostId}
                style={({ pressed }) => [styles.hostRow, pressed && pressedStyle]}
                disabled={Boolean(props.connectingHostId)}
                onPress={() => props.onConnectHost(item)}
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
                  <Text style={item.autoPairSupported ? styles.connectBadge : styles.upgradeBadge}>
                    {item.autoPairSupported ? '连接' : '需升级电脑端'}
                  </Text>
                ) : null}
              </Pressable>
            )
          })}
        </View>
      )}
    </View>
  )
}
