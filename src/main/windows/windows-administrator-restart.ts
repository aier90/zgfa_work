import { existsSync } from 'node:fs'
import { win32 } from 'node:path'
import { app } from 'electron'
import { quoteWindowsArgument } from '@orca/process-host/windows-command-line'
import { getWindowsAdministratorStatus } from './windows-administrator-status'
import { BACKGROUND_OPEN_ARG } from '../../shared/app-lifecycle/launch/background-open-argv'

const RESTART_LOCAL_TERMINALS_ARG = '--orca-restart-local-terminals-as-administrator'

export function getWindowsAdministratorRelaunchOptions(): Electron.RelaunchOptions | undefined {
  if (
    process.platform !== 'win32' ||
    !app.commandLine.hasSwitch(RESTART_LOCAL_TERMINALS_ARG.slice(2))
  ) {
    return undefined
  }
  // Electron's default relaunch retains native startup arguments after JS consumes the request.
  return { args: process.argv.slice(1).filter((arg) => arg !== RESTART_LOCAL_TERMINALS_ARG) }
}

export function prepareWindowsAdministratorRestart(): Electron.RelaunchOptions {
  if (process.platform !== 'win32' || !app.isPackaged) {
    throw new Error('Administrator restart requires the installed Windows app.')
  }
  // The elevation helper stays in resources/bin. The public CLI is resources/cli/zgfade.exe,
  // so the helper must not be found by sitting beside a command named `orca`.
  const launcher = win32.join(process.resourcesPath, 'bin', 'orca-administrator-restart.exe')
  if (!existsSync(launcher)) {
    throw new Error('The Windows administrator launcher is unavailable.')
  }
  // The user asked for this restart, so the elevated window comes forward even when `orca open` started this one.
  const args = process.argv
    .slice(1)
    .filter((arg) => arg !== RESTART_LOCAL_TERMINALS_ARG && arg !== BACKGROUND_OPEN_ARG)
  return {
    execPath: launcher,
    args: [
      '--orca-restart-as-administrator',
      process.execPath,
      [...args, RESTART_LOCAL_TERMINALS_ARG].map(quoteWindowsArgument).join(' '),
      args.map(quoteWindowsArgument).join(' ')
    ]
  }
}

export async function restartLocalTerminalsAfterElevation(signal: AbortSignal): Promise<void> {
  if (process.platform !== 'win32' || !process.argv.includes(RESTART_LOCAL_TERMINALS_ARG)) {
    return
  }
  // Consume the request so an unrelated later app restart cannot end terminal work again.
  process.argv = process.argv.filter((arg) => arg !== RESTART_LOCAL_TERMINALS_ARG)
  if (signal.aborted || (await getWindowsAdministratorStatus()) !== true || signal.aborted) {
    return
  }
  const { restartDaemon } = await import('../daemon/providers/lifecycle/daemon-provider-restart')
  await restartDaemon()
}
