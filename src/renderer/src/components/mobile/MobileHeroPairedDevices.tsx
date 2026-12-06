import { Copy, Download, QrCode, Smartphone, Trash2 } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { AndroidLogo, IosBrandIcon } from './MobileBrandIcons'
import type { Platform } from './MobileHero'
import type { InstallCopy } from './mobile-platform-copy'
import type { PairedMobileDevice } from './paired-mobile-devices'

type HeroPairedProps = {
  devices: readonly PairedMobileDevice[]
  platform: Platform
  onPlatformChange: (next: Platform) => void
  installQrUrl: string | null
  installCopy: InstallCopy
  onOpenInstallUrl: () => void
  onCopyInstallUrl: () => void
  onPairAnother: () => void
  onRevoke: (deviceId: string) => void
  revokingDeviceIds: readonly string[]
}

export function HeroPaired({
  devices,
  platform,
  onPlatformChange,
  installQrUrl,
  installCopy,
  onOpenInstallUrl,
  onCopyInstallUrl,
  onPairAnother,
  onRevoke,
  revokingDeviceIds
}: HeroPairedProps): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const isAndroid = platform === 'android'

  return (
    <div>
      <div className="mp-eyebrow-row">
        <span className="mp-eyebrow">
          {t('auto.components.mobile.MobileHero.5410d55d79', 'Orca Mobile')}
        </span>
      </div>
      <h1 className="mp-h1">
        {devices.length === 1
          ? t('auto.components.mobile.MobileHero.051978a785', 'Your phone is paired.')
          : t('auto.components.mobile.MobileHero.d0b52871ce', 'Your phones are paired.')}
      </h1>
      <p className="mp-lead-sm">
        {t(
          'auto.components.mobile.MobileHero.266c18c105',
          'Open Orca Mobile to pick up where you left off, or pair another device.'
        )}
      </p>

      <div className="mb-5 flex flex-col gap-4 rounded-xl border border-border bg-card/70 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1 space-y-2.5">
          <div className="text-sm font-semibold text-foreground">
            下载安卓 App 或打开手机网页版
          </div>
          <div className="mp-tab-toggle mb-0!">
            <button
              type="button"
              className={cn(isAndroid && 'is-active')}
              aria-pressed={isAndroid}
              onClick={() => onPlatformChange('android')}
            >
              <AndroidLogo />
              安卓 App（推荐）
            </button>
            <button
              type="button"
              className={cn(!isAndroid && 'is-active')}
              aria-pressed={!isAndroid}
              onClick={() => onPlatformChange('ios')}
            >
              <IosBrandIcon />
              苹果 / 网页版
            </button>
          </div>
          <p className="text-xs leading-5 text-muted-foreground">
            {isAndroid
              ? '手机扫码下载安装包，登录同一众高账号即可免扫码自动直连，支持推送与后台保活。'
              : '用微信或 Safari 扫码打开 m.zgfa.com，登录同一众高账号即可免扫码自动直连。'}
          </p>
          <div className="mp-inline-actions mt-1!">
            <button type="button" className="mp-ghost-action" onClick={onOpenInstallUrl}>
              <Download className="size-3.5" />
              {installCopy.ctaLabel}
            </button>
            <button type="button" className="mp-text-link" onClick={onCopyInstallUrl}>
              <Copy className="size-3.5" />
              复制链接
            </button>
          </div>
        </div>

        <div className="flex shrink-0 flex-col items-center gap-1.5">
          <div className="flex size-28 items-center justify-center rounded-lg border border-border bg-white p-1.5 shadow-xs">
            {installQrUrl ? (
              <img
                src={installQrUrl}
                alt={isAndroid ? '下载安卓 App 二维码' : '打开手机网页版二维码'}
                className="size-full rounded object-contain"
              />
            ) : null}
          </div>
          <span className="text-[11px] text-muted-foreground">
            {isAndroid ? '扫码下载安卓 APK' : '扫码打开 m.zgfa.com'}
          </span>
        </div>
      </div>

      <div className="mb-2 text-xs font-medium text-muted-foreground">
        已授权的手机设备（{devices.length}）
      </div>
      <ul className="mp-paired-list">
        {devices.map((device) => {
          const revoking = revokingDeviceIds.includes(device.deviceId)
          return (
            <li key={device.deviceId} className="mp-paired-row">
              <div className="mp-paired-icon">
                <Smartphone className="size-4" />
              </div>
              <div className="mp-paired-main">
                <div className="mp-paired-name">{device.name}</div>
                <div className="mp-paired-meta">
                  {t('auto.components.mobile.MobileHero.94829abdb1', 'Paired')}{' '}
                  {new Date(device.pairedAt).toLocaleDateString(intlLocale)}
                </div>
              </div>
              <button
                type="button"
                className="mp-paired-revoke"
                onClick={() => onRevoke(device.deviceId)}
                disabled={revoking}
                aria-label={t('auto.components.mobile.MobileHero.34f878d04f', 'Revoke {{value0}}', {
                  value0: device.name
                })}
                title={t('auto.components.mobile.MobileHero.f9cbf4bb53', 'Revoke device')}
              >
                <Trash2 className="size-3.5" />
              </button>
            </li>
          )
        })}
      </ul>
      <div className="mp-flow-actions">
        <button type="button" className="mp-secondary-action" onClick={onPairAnother}>
          <QrCode className="size-3.5" />
          连接其他账号设备（备用扫码）
        </button>
        <span />
      </div>
    </div>
  )
}
