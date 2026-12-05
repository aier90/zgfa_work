import { Image, type ImageSourcePropType } from 'react-native'

const ZGFA_LOGO_SOURCE: ImageSourcePropType = require('../../../assets/splash-icon.png')

type Props = {
  size?: number
  color?: string
}

export function OrcaLogo({ size = 24 }: Props) {
  return (
    <Image
      source={ZGFA_LOGO_SOURCE}
      style={{ width: size, height: size }}
      resizeMode="contain"
      accessibilityIgnoresInvertColors
    />
  )
}
