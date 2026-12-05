import { useRouter } from 'expo-router'
import { ChevronLeft } from 'lucide-react-native'
import { useCallback } from 'react'
import { SafeAreaView } from 'react-native-safe-area-context'
import { NavBar } from '../src/components/nav-bar/NavBar'
import { NavBarButton } from '../src/components/nav-bar/NavBarButton'
import { useMobileTranslation } from '../src/i18n/use-mobile-translation'
import { useResponsiveLayout } from '../src/layout/responsive-layout'
import { handOffPastedPairingCode } from '../src/pairing/pasted-pairing-code'
import { themedStyleSheet, useThemedStyles } from '../src/theme/themed-styles'
import { ZgfaAccountConnectView } from '../src/zgfa-auth/ZgfaAccountConnectView'

export default function ZgfaAccountScreen() {
  const styles = useThemedStyles(stylesSheet)
  const router = useRouter()
  const t = useMobileTranslation()
  const { isWideLayout, contentMaxWidth } = useResponsiveLayout()

  const goBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back()
    } else {
      router.replace('/')
    }
  }, [router])

  const openScanner = useCallback(() => {
    router.push('/pair-scan')
  }, [router])

  const handlePaste = useCallback(
    (code: string) => {
      handOffPastedPairingCode(code)
      router.push('/pair-scan')
    },
    [router]
  )

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <NavBar
        title="众高账号与电脑"
        leading={
          <NavBarButton
            icon={ChevronLeft}
            accessibilityLabel={t('common.back', 'Back')}
            onPress={goBack}
          />
        }
      />
      <ZgfaAccountConnectView
        autoConnectOnSingle={false}
        isWideLayout={isWideLayout}
        contentMaxWidth={contentMaxWidth}
        onScanCode={openScanner}
        onPasteCode={handlePaste}
      />
    </SafeAreaView>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  container: {
    flex: 1,
    backgroundColor: colors.bgBase
  }
}))
