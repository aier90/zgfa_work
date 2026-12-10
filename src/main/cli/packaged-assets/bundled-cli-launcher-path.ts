import { join } from 'node:path'

// Isolated public CLI name for 众高AI工作台 (never collides with Official Orca's `orca` or GNOME Orca).
export const LINUX_CLI_COMMAND_NAME = 'zgfade'

/** Public launcher registered on global PATH (win: resources/cli/zgfade.exe, mac/linux: resources/bin/zgfade). */
export function getBundledPublicLauncherPath(
  platform: NodeJS.Platform,
  resourcesPath: string
): string | null {
  if (platform === 'darwin') {
    return join(resourcesPath, 'bin', 'zgfade')
  }
  if (platform === 'linux') {
    return join(resourcesPath, 'bin', LINUX_CLI_COMMAND_NAME)
  }
  if (platform === 'win32') {
    return join(resourcesPath, 'cli', 'zgfade.exe')
  }
  return null
}

// Keep path-only callers independent of cli-installer's Electron dependency.
export function getBundledLauncherPath(
  platform: NodeJS.Platform,
  resourcesPath: string
): string | null {
  if (platform === 'darwin') {
    return join(resourcesPath, 'bin', 'orca')
  }
  if (platform === 'linux') {
    return join(resourcesPath, 'bin', LINUX_CLI_COMMAND_NAME)
  }
  if (platform === 'win32') {
    return join(resourcesPath, 'bin', 'orca.exe')
  }
  return null
}
