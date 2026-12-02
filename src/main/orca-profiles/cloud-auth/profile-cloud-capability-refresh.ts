import type { RefreshCurrentOrcaProfileAuthResult } from '../../../shared/orca-profiles/orca-profiles'
import { refreshZgfaAuthSession } from '../zgfa-auth/zgfa-auth-service'

export async function refreshCurrentOrcaProfileAuth(
  userDataPath: string
): Promise<RefreshCurrentOrcaProfileAuthResult> {
  return refreshZgfaAuthSession(userDataPath)
}
