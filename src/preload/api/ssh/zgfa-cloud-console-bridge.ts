import { ipcRenderer } from 'electron'
import {
  ZGFA_CLOUD_CONSOLE_ACTION_CHANNEL,
  type ZgfaCloudConsoleActionEvent,
  type ZgfaCloudConsoleApi,
  type ZgfaCloudConsoleSessionResult,
  type ZgfaCloudConsoleSyncResult
} from '../../../shared/zgfa/zgfa-cloud-console-types'

export const zgfaCloudConsoleApi: ZgfaCloudConsoleApi = {
  prepareSession: (args?: { forceRefresh?: boolean }): Promise<ZgfaCloudConsoleSessionResult> =>
    ipcRenderer.invoke('zgfaCloudConsole:prepareSession', args),

  clearSession: (): Promise<void> => ipcRenderer.invoke('zgfaCloudConsole:clearSession'),

  syncHosts: (): Promise<ZgfaCloudConsoleSyncResult> =>
    ipcRenderer.invoke('zgfaCloudConsole:syncHosts'),

  onAction: (callback: (event: ZgfaCloudConsoleActionEvent) => void): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      payload: ZgfaCloudConsoleActionEvent
    ): void => {
      callback(payload)
    }
    ipcRenderer.on(ZGFA_CLOUD_CONSOLE_ACTION_CHANNEL, listener)
    return () => {
      ipcRenderer.removeListener(ZGFA_CLOUD_CONSOLE_ACTION_CHANNEL, listener)
    }
  }
}
