import { getAppEnvironment, hasAppEnvironment } from '../app-lifecycle/app-environment'

export function getOrcaCliCommandNameForPlatform(_platform: NodeJS.Platform): string {
  // Official Orca owns `orca`, `orca.cmd`, and `orca-ide` on PATH.
  return 'zgfade'
}

/** The GNOME-conflict `orca-ide` rename is desktop-only: SSH relays and headless Orca servers put plain `orca` on PATH. */
export function skipsLinuxOrcaCliRename(isRemote: boolean | undefined): boolean {
  if (isRemote) {
    return true
  }
  // Only a headless server publishes its own launcher; Windows ones (WSL launches) keep the rename.
  const launcher = hasAppEnvironment() ? getAppEnvironment().getCliLauncherPath?.() : null
  return launcher?.endsWith('/orca') ?? false
}
