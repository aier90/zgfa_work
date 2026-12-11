import { basename } from 'node:path'
import { RuntimeClientError } from '../../runtime/connection/types'

export type PackagedCliCommandName = 'zgfade' | 'orca' | 'orca-ide' | 'orca-dev'

// A packaged launcher and a shared tool process publish ORCA_CLI_COMMAND as their executable's path.
function compatibilityCommand(raw: string | undefined): PackagedCliCommandName | undefined {
  const name = basename((raw ?? '').trim().replaceAll('\\', '/'))
    .replace(/\.(exe|cmd)$/i, '')
    .toLowerCase()
  return name === 'zgfade' || name === 'orca' || name === 'orca-ide' || name === 'orca-dev'
    ? name
    : undefined
}

export function resolveCompatibilityCliCommand(): PackagedCliCommandName {
  return compatibilityCommand(process.env.ORCA_CLI_COMMAND) ?? 'zgfade'
}

export function resolvePackagedWindowsCompatibilityCommand():
  | 'zgfade'
  | 'orca'
  | 'orca-ide'
  | undefined {
  if (process.env.ORCA_WINDOWS_PACKAGED_CLI_LAUNCHER !== '1') {
    return undefined
  }
  const command = compatibilityCommand(process.env.ORCA_CLI_COMMAND)
  if (command === 'zgfade' || command === 'orca' || command === 'orca-ide') {
    return command
  }
  throw new RuntimeClientError(
    'invalid_argument',
    'The packaged launcher did not provide a valid resume command. No question was created.'
  )
}

export async function flushOrchestrationStdout(): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    process.stdout.write('', (error) => {
      if (error) {
        reject(error)
      } else {
        resolve()
      }
    })
  })
}

export function isDevCliInvocation(): boolean {
  return (
    process.env.ORCA_DEV_CLI_INVOCATION === '1' ||
    (process.env.ORCA_USER_DATA_PATH?.includes('orca-dev') ?? false)
  )
}

// Help text names this app's command. Official Orca owns `orca` and `orca-ide`.
export function resolveInvokedCliCommand(): string {
  const configured = process.env.ORCA_CLI_COMMAND?.trim()
  if (configured) {
    const name = basename(configured).replace(/\.(exe|cmd)$/i, '')
    if (name === 'orca-dev' || name === 'zgfade') {
      return name
    }
  }
  if (isDevCliInvocation()) {
    return 'orca-dev'
  }
  return 'zgfade'
}
