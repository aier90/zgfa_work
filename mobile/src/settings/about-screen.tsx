import { useState, type ReactNode } from 'react'
import { View, Text } from 'react-native'
import { Globe, Smartphone } from 'lucide-react-native'
import { OrcaLogo } from '../components/icons/OrcaLogo'
import { LIST_LEADING_INSET, ListRow } from '../components/list/ListGroup'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { spacing, type, typography } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import { SettingsScreen, SettingsSection } from './settings-screen-frame'

export default function AboutScreen({
  onBack,
  openExternal,
  versionLabel,
  children
}: {
  onBack: () => void
  openExternal: (url: string) => Promise<unknown>
  versionLabel: string
  /** The app's update rows, under the links. */
  children?: ReactNode
}) {
  const t = useMobileTranslation()
  const colors = useMobileColors()
  const styles = useThemedStyles(stylesSheet)
  const [error, setError] = useState(false)
  const openLink = (url: string) => {
    setError(false)
    void openExternal(url).catch(() => setError(true))
  }

  return (
    <SettingsScreen title={t('settings.aboutScreen.title', 'About')} onBack={onBack}>
      <View style={styles.brand}>
        <OrcaLogo size={36} />
        <Text style={styles.brandName}>众高AI工作台</Text>
        <Text style={styles.brandSub}>
          {t('settings.aboutScreen.tagline', 'AI 智能体开发工作台')}
        </Text>
      </View>

      <SettingsSection first separatorInset={LIST_LEADING_INSET}>
        <ListRow
          key="website"
          title="ade.zgfa.com"
          leading={<Globe size={18} color={colors.textSecondary} />}
          accessibilityLabel={t('settings.aboutScreen.website', 'ZGFA website')}
          onPress={() => openLink('https://ade.zgfa.com')}
        />
        <ListRow
          key="mobile-portal"
          title="m.zgfa.com"
          leading={<Smartphone size={18} color={colors.textSecondary} />}
          accessibilityLabel={t('settings.aboutScreen.mobilePortal', 'ZGFA Mobile portal')}
          onPress={() => openLink('https://m.zgfa.com')}
        />
      </SettingsSection>

      {children}

      <Text style={styles.versionText}>{versionLabel}</Text>
      {error && (
        <Text accessibilityRole="alert" style={styles.errorText}>
          {t('settings.aboutScreen.openLinkFailed', 'Could not open the link. Try again.')}
        </Text>
      )}
    </SettingsScreen>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  brand: {
    alignItems: 'center',
    paddingVertical: spacing.xl
  },
  brandName: {
    ...type.pageTitle,
    color: colors.textPrimary,
    marginTop: spacing.sm
  },
  brandSub: {
    fontSize: 13,
    color: colors.textMuted,
    marginTop: spacing.xs
  },
  versionText: {
    marginTop: spacing.lg,
    textAlign: 'center',
    fontSize: typography.metaSize,
    color: colors.textMuted
  },
  errorText: {
    marginTop: spacing.sm,
    textAlign: 'center',
    fontSize: typography.metaSize,
    color: colors.statusRed
  }
}))
