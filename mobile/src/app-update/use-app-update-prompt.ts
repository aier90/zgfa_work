import { useEffect, useRef } from 'react'
import { Alert, Platform } from 'react-native'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { undismissedAppUpdate } from './app-update-checker'
import { appUpdateChecker, openAppUpdate, useAppUpdateState } from './app-update-runtime'

/** Shows a one-time native update prompt when a newer undismissed app release is available. */
export function useAppUpdatePrompt(): void {
  const t = useMobileTranslation()
  const state = useAppUpdateState()
  const available = undismissedAppUpdate(state)
  const promptedVersionRef = useRef<string | null>(null)

  useEffect(() => {
    if (!available || promptedVersionRef.current === available.version) {
      return
    }
    promptedVersionRef.current = available.version
    const title = t('home.appUpdateCard.title', '发现新版本 v{{version}}', {
      version: available.version
    })
    const message =
      Platform.OS === 'ios'
        ? t(
            'home.appUpdatePrompt.iosMessage',
            '检测到众高AI工作台新版本，点击「立即更新」前往 App Store 更新。'
          )
        : t(
            'home.appUpdatePrompt.androidMessage',
            '检测到众高AI工作台新版本，点击「立即更新」下载安装包即可直接覆盖升级。'
          )
    Alert.alert(
      title,
      message,
      [
        {
          text: t('home.appUpdatePrompt.later', '暂不更新'),
          style: 'cancel',
          onPress: () => appUpdateChecker.dismiss(available.version)
        },
        {
          text: t('home.appUpdateCard.update', '立即更新'),
          onPress: () => openAppUpdate(available.url)
        }
      ],
      { cancelable: true }
    )
  }, [available, t])
}
