import type { ChangelogData } from '../../../shared/updater/update-status-types'

// ZGFA builds publish release notes on aier90/zgfa_work instead of upstream orca.dev.
export async function fetchChangelog(
  _incomingVersion: string,
  _localVersion: string
): Promise<ChangelogData | null> {
  return null
}
