import { MobileHomeAppMoveBanner } from './MobileHomeAppMoveBanner'
import { ZgfaAccountConnectView } from '../zgfa-auth/ZgfaAccountConnectView'

/** Feed with nothing paired: ZGFA account login & zero-QR auto-connect, with QR/paste fallback. */
export function MobileHomeEmptyState(props: {
  contentMaxWidth: number
  isWideLayout: boolean
  onScanCode: () => void
  onPasteCode: (code: string) => void
}) {
  return (
    <ZgfaAccountConnectView
      autoConnectOnSingle
      contentMaxWidth={props.contentMaxWidth}
      isWideLayout={props.isWideLayout}
      onScanCode={props.onScanCode}
      onPasteCode={props.onPasteCode}
      headerExtra={<MobileHomeAppMoveBanner />}
    />
  )
}
