export const ZGFA_CLOUD_CONSOLE_PARTITION = 'persist:zgfa-cloud-console'
export const ZGFA_CLOUD_CONSOLE_ORIGIN = 'https://yun.zgfa.com'
export const ZGFA_CLOUD_CONSOLE_HOME_URL = `${ZGFA_CLOUD_CONSOLE_ORIGIN}/servers?embed=zgfa-workbench`
export const ZGFA_CLOUD_CONSOLE_UA_TOKEN = 'ZgfaWorkbenchEmbed/1'
export const ZGFA_CLOUD_CONSOLE_ACTION_CHANNEL = 'zgfaCloudConsole:action'

export type ZgfaCloudConsoleSessionResult =
  | {
      ok: true
      url: string
      partition: string
      userAgentSuffix: string
    }
  | {
      ok: false
      code: string
      message: string
    }

export type ZgfaCloudConsoleSyncResult = {
  ok: boolean
  message: string
}

export type ZgfaCloudConsoleActionEvent =
  | {
      type: 'sync-host-request'
      instanceId: number
      name: string
      ip: string
      keyReady: boolean
    }
  | { type: 'reauth-required' }
  | { type: 'session-cleared' }

export type ZgfaCloudConsoleSettings = {
  /** Toggles the App Rail shortcut for the embedded ZGFA Cloud console (default shown). */
  showZgfaCloudButton?: boolean
}

export type ZgfaCloudConsoleApi = {
  prepareSession: (args?: { forceRefresh?: boolean }) => Promise<ZgfaCloudConsoleSessionResult>
  clearSession: () => Promise<void>
  syncHosts: () => Promise<ZgfaCloudConsoleSyncResult>
  onAction: (callback: (event: ZgfaCloudConsoleActionEvent) => void) => () => void
}
