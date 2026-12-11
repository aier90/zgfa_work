import { resolveAppImageRuntimeIdentity } from '../../updater/linux-package/appimage-runtime-identity'
import { prepareAppImageCopyForServe } from '../../cli/appimage/appimage-serve-preparation'
import { CliInstaller } from '../../cli/cli-installer'
import { removeLinuxBareOrcaDispatcher } from '../../cli/launchers/linux-bare-orca-dispatcher'

/** Headless serve has no renderer to run the normal cli:install flow, so it registers here. */
export async function registerCliForHeadlessServe(): Promise<void> {
  // Windows registry PATH installation cannot fix this server's existing child environments.
  if (process.platform !== 'darwin' && process.platform !== 'linux') {
    return
  }
  const appImagePath =
    process.platform === 'linux' ? (resolveAppImageRuntimeIdentity()?.appImagePath ?? null) : null
  let appImageDeadlineAt: number | undefined
  if (appImagePath) {
    // Share one bounded AppImage extraction across CLI install/dispatcher and report progress.
    const preparation = await prepareAppImageCopyForServe({ appImagePath })
    if (preparation.status === 'unavailable') {
      console.warn(`[serve] orca CLI install skipped: ${preparation.reason}`)
      return
    }
    appImageDeadlineAt = preparation.deadlineAt
  }
  try {
    // Headless serve cannot answer osascript elevation; user-local CLI installation needs none.
    const cliStatus = await new CliInstaller({
      privilegedRunner: async () => {
        throw new Error('serve CLI auto-install must not request administrator privileges')
      },
      ...(appImageDeadlineAt === undefined ? {} : { appImageDeadlineAt })
    }).install()
    console.log(
      `[serve] orca CLI install: ${cliStatus.state}${cliStatus.commandPath ? ` (${cliStatus.commandPath})` : ''}`
    )
  } catch (error) {
    console.warn(
      '[serve] orca CLI install skipped:',
      error instanceof Error ? error.message : String(error)
    )
  }
  // Official Orca owns ~/.local/bin/orca. Remove only a dispatcher this app wrote earlier.
  if (process.platform === 'linux') {
    try {
      const removed = await removeLinuxBareOrcaDispatcher()
      if (removed) {
        console.log('[serve] removed the bare orca dispatcher so Official Orca keeps that command')
      }
    } catch (error) {
      console.warn(
        '[serve] bare orca dispatcher removal skipped:',
        error instanceof Error ? error.message : String(error)
      )
    }
  }
}
