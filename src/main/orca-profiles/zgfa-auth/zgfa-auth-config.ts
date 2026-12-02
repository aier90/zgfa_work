import { createHash } from 'node:crypto'
import os from 'node:os'
import { cleanCloudServiceUrl } from '../../../shared/network/cloud-service-url'
import { getAppEnvironment, hasAppEnvironment } from '../../../shared/app-lifecycle/app-environment'

export const DEFAULT_ZGFA_AUTH_BASE_URL = 'https://www.zgfa.com/auth/v2'
export const ZGFA_WORKBENCH_DEVICE_NAME = '众高AI工作台'
export const ZGFA_TOKEN_LIFETIME_MS = 90 * 24 * 60 * 60 * 1000

export type ZgfaAuthEndpoints = {
  baseUrl: string
  passwordUrl: string
  smsSendUrl: string
  smsVerifyUrl: string
  qrUrl: string
  statusUrl: string
  bindUrl: string
  meUrl: string
  logoutUrl: string
  verifyTokenUrl: string
}

export type ZgfaDeviceMeta = {
  device_id: string
  device_name: string
  device_type: 'desktop'
  platform: 'windows' | 'macos' | 'linux'
  os_version: string
  app_version: string
}

function isPackagedBuild(): boolean {
  return hasAppEnvironment() && getAppEnvironment().isPackaged()
}

function resolvePlatform(): 'windows' | 'macos' | 'linux' {
  if (process.platform === 'win32') {
    return 'windows'
  }
  if (process.platform === 'darwin') {
    return 'macos'
  }
  return 'linux'
}

export function getZgfaAuthEndpoints(
  env: NodeJS.ProcessEnv = process.env,
  packaged: boolean = isPackagedBuild()
): ZgfaAuthEndpoints {
  const rawOverride = env.ZGFA_AUTH_BASE_URL?.trim()
  const baseUrl =
    (rawOverride ? cleanCloudServiceUrl(rawOverride, !packaged) : null) ??
    DEFAULT_ZGFA_AUTH_BASE_URL
  const normalizedBase = baseUrl.replace(/\/+$/, '')
  const origin = new URL(normalizedBase).origin
  return {
    baseUrl: normalizedBase,
    passwordUrl: `${normalizedBase}/password.php`,
    smsSendUrl: `${normalizedBase}/sms-send.php`,
    smsVerifyUrl: `${normalizedBase}/sms-verify.php`,
    qrUrl: `${normalizedBase}/qr.php`,
    statusUrl: `${normalizedBase}/status.php`,
    bindUrl: `${normalizedBase}/bind.php`,
    meUrl: `${normalizedBase}/me.php`,
    logoutUrl: `${normalizedBase}/logout.php`,
    verifyTokenUrl: `${origin}/auth/verify_token.php`
  }
}

export function buildZgfaDeviceMeta(userDataPath: string, profileId: string): ZgfaDeviceMeta {
  // Stable per-host-per-profile device id lets ZGFA Auth v2 revoke stale tokens for this device on re-login.
  const digest = createHash('sha256')
    .update(`zgfa-workbench:${os.hostname()}:${process.platform}:${userDataPath}:${profileId}`)
    .digest('hex')
    .slice(0, 32)
  const appVersion =
    (hasAppEnvironment() ? getAppEnvironment().getVersion() : undefined) ??
    process.env.ORCA_APP_VERSION ??
    '1.0.0'
  return {
    device_id: `zgfa-wb-${digest}`,
    device_name: ZGFA_WORKBENCH_DEVICE_NAME,
    device_type: 'desktop',
    platform: resolvePlatform(),
    os_version: os.release().slice(0, 64),
    app_version: appVersion.slice(0, 32)
  }
}
