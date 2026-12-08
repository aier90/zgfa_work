import { getProfileUserDataPath } from '../../orca-profiles/profile-storage-paths'
import {
  autoSyncZgfaCloudManagedHosts,
  resetZgfaCloudKeyAutofetchCache
} from '../../ssh/zgfa-cloud/zgfa-cloud-key-autofetch'
import {
  clearZgfaCloudConsoleSession,
  prepareZgfaCloudConsoleSession
} from '../../ssh/zgfa-cloud/zgfa-cloud-console-session'
import type { RegisterSshRequest } from '../../ssh/application/ssh-application-requests'

export function registerZgfaCloudConsoleHandlers(handle: RegisterSshRequest): void {
  handle('zgfaCloudConsole:prepareSession', (args?: { forceRefresh?: boolean }) =>
    prepareZgfaCloudConsoleSession(getProfileUserDataPath(), args?.forceRefresh === true)
  )

  handle('zgfaCloudConsole:clearSession', () => clearZgfaCloudConsoleSession())

  handle('zgfaCloudConsole:syncHosts', async () => {
    try {
      resetZgfaCloudKeyAutofetchCache()
      await autoSyncZgfaCloudManagedHosts()
      return { ok: true, message: '已同步众高云服务器与 SSH 密钥' }
    } catch (error) {
      return {
        ok: false,
        message: error instanceof Error ? error.message : '同步众高云服务器失败'
      }
    }
  })
}
