import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync
} from 'node:fs'
import { join, win32 } from 'node:path'

/** Roaming profile directory for this fork. Official Orca keeps %APPDATA%\orca. */
const ZGFA_WINDOWS_PROFILE_DIRECTORY = 'zgfa'
const ZGFA_POSIX_PROFILE_DIRECTORY = 'zgfade'
const ZGFA_LEGACY_MAC_PROFILE_DIRECTORY = '众高AI工作台'
const LEGACY_ORCA_PROFILE_DIRECTORY = 'orca'

const SKIP_MIGRATION_ENTRIES = new Set([
  'Cache',
  'Code Cache',
  'Crashpad',
  'DawnGraphiteCache',
  'DawnWebGPUCache',
  'GPUCache',
  'GPUPersistentCache',
  'GrShaderCache',
  'ShaderCache',
  'SingletonCookie',
  'SingletonLock',
  'SingletonSocket',
  'acp-temp',
  'daemon',
  'lockfile',
  'logs'
])

export type WindowsAppDataPathHost = {
  getPath(name: 'appData'): string
  setPath(name: 'appData' | 'userData', value: string): void
  commandLine: { hasSwitch(name: string): boolean }
}

export function deriveWindowsAppDataPath(env: NodeJS.ProcessEnv): string {
  const appData = env.APPDATA?.trim()
  if (appData && win32.isAbsolute(appData)) {
    return appData
  }
  const userProfile = env.USERPROFILE?.trim()
  if (userProfile && win32.isAbsolute(userProfile)) {
    return win32.join(userProfile, 'AppData', 'Roaming')
  }
  throw new Error(
    'Orca could not find the Windows roaming AppData folder: Windows did not report it, and neither APPDATA nor USERPROFILE is set.'
  )
}

function readNativeAppDataPath(host: WindowsAppDataPathHost): string | null {
  try {
    return host.getPath('appData') || null
  } catch {
    return null
  }
}

function hasZgfaProfileMarkers(dir: string): boolean {
  try {
    if (
      existsSync(join(dir, 'Partitions', 'zgfa-cloud-console')) ||
      existsSync(join(dir, 'zgfa-cloud-ssh-bindings.json'))
    ) {
      return true
    }
    const indexPath = join(dir, 'orca-profile-index.json')
    if (existsSync(indexPath) && readFileSync(indexPath, 'utf8').includes('zgfa:')) {
      return true
    }
  } catch {
    // ignore unreadable marker probes
  }
  return false
}

function isOfficialOrcaInstalled(platform: NodeJS.Platform, env: NodeJS.ProcessEnv): boolean {
  try {
    if (platform === 'win32') {
      return (
        (Boolean(env.LOCALAPPDATA) &&
          existsSync(win32.join(env.LOCALAPPDATA!, 'Programs', 'orca', 'Orca.exe'))) ||
        (Boolean(env.ProgramFiles) && existsSync(win32.join(env.ProgramFiles!, 'Orca', 'Orca.exe')))
      )
    }
    if (platform === 'darwin') {
      return existsSync('/Applications/Orca.app')
    }
  } catch {
    // ignore fs probe failures
  }
  return false
}

/** One-time non-destructive copy from legacy `%APPDATA%\orca` for users upgrading from v1.4.306 or earlier. */
function maybeCopyLegacyZgfaProfileOnce(
  appData: string,
  targetDir: string,
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv
): void {
  if (existsSync(targetDir)) {
    return
  }
  const legacyDir =
    platform === 'win32'
      ? win32.join(appData, LEGACY_ORCA_PROFILE_DIRECTORY)
      : join(appData, LEGACY_ORCA_PROFILE_DIRECTORY)
  if (!existsSync(legacyDir)) {
    return
  }
  const hasProfileIndex = existsSync(join(legacyDir, 'orca-profile-index.json'))
  const shouldCopy =
    hasZgfaProfileMarkers(legacyDir) || (hasProfileIndex && !isOfficialOrcaInstalled(platform, env))
  if (!shouldCopy) {
    return
  }
  try {
    mkdirSync(targetDir, { recursive: true })
    for (const entry of readdirSync(legacyDir)) {
      if (SKIP_MIGRATION_ENTRIES.has(entry) || entry.endsWith('.lock') || entry.endsWith('.sock')) {
        continue
      }
      try {
        cpSync(join(legacyDir, entry), join(targetDir, entry), {
          recursive: true,
          force: false,
          errorOnExist: false
        })
      } catch {
        // Best-effort: skip locked files if Official Orca is concurrently running.
      }
    }
    writeFileSync(
      join(targetDir, '.zgfade-migrated-from-legacy-orca'),
      `${new Date().toISOString()}\n`,
      'utf8'
    )
  } catch {
    // Never block app startup on migration errors.
  }
}

/** Pin Windows profile paths before resolution: absent SSH/user profiles can make Chromium dereference null before Crashpad connects. */
export function ensureWindowsAppDataPath(
  host: WindowsAppDataPathHost,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
): void {
  if (platform !== 'win32') {
    return
  }
  let appData = readNativeAppDataPath(host)
  if (!appData) {
    appData = deriveWindowsAppDataPath(env)
    mkdirSync(appData, { recursive: true })
    host.setPath('appData', appData)
  }
  // Preserve userData already resolved from an explicit switch.
  if (host.commandLine.hasSwitch('user-data-dir')) {
    return
  }
  // Official Orca owns %APPDATA%\orca; keep this fork on %APPDATA%\zgfa and copy legacy v1.4.306 profiles once on first upgrade.
  const targetDir = win32.join(appData, ZGFA_WINDOWS_PROFILE_DIRECTORY)
  maybeCopyLegacyZgfaProfileOnce(appData, targetDir, platform, env)
  host.setPath('userData', targetDir)
}

/** Pin macOS/Linux packaged userData away from Official Orca's `orca` folder while preserving legacy macOS installs. */
export function ensureIsolatedNonWindowsAppDataPath(
  host: WindowsAppDataPathHost,
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env
): void {
  if (platform === 'win32' || host.commandLine.hasSwitch('user-data-dir')) {
    return
  }
  const appData = readNativeAppDataPath(host)
  if (!appData) {
    return
  }
  const target = join(appData, ZGFA_POSIX_PROFILE_DIRECTORY)
  if (platform === 'darwin' && !existsSync(target)) {
    const legacyMac = join(appData, ZGFA_LEGACY_MAC_PROFILE_DIRECTORY)
    if (existsSync(legacyMac)) {
      host.setPath('userData', legacyMac)
      return
    }
  }
  maybeCopyLegacyZgfaProfileOnce(appData, target, platform, env)
  host.setPath('userData', target)
}
