import { homedir } from 'node:os'
import { join } from 'node:path'

// ZGFA instances share one user-wide script path. Official Orca keeps ~/.zgfa/agent-hooks.
export function getSharedManagedScriptPath(scriptFileName: string): string {
  return join(homedir(), '.zgfa', 'agent-hooks', scriptFileName)
}
