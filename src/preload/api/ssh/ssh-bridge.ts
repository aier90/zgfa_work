import { ipcRenderer } from 'electron'
import type {
  SshConnectionState,
  SshConfigHostListArgs,
  SshConfigHostListResult,
  SshConfigHostResolution,
  SshConfigImportResult,
  SshTargetAddResult,
  SshTargetCreateInput,
  SshTarget,
  SshTargetUpdateInput,
  PortForwardEntry,
  UnrestoredPortForward,
  EnrichedDetectedPort
} from '../../../shared/remote-runtime/ssh/ssh-types'
import {
  admitSshConnectionStateForAuthorityReconciliation,
  admitSshDetectedPorts
} from '../../../shared/remote-runtime/ssh/ssh-retained-payload-admission'
import type { FilesystemPathFlavor } from '../../../shared/file-access/filesystem-path-flavor'
import type {
  ZgfaCloudEcsImportArgs,
  ZgfaCloudEcsImportResult,
  ZgfaCloudEcsListResult
} from '../../../shared/remote-runtime/ssh/zgfa-cloud-ecs-types'
import type {
  BotZgfaCloudSshBinding,
  ProjectCloudDirListResult,
  ProjectCloudGitProbeResult,
  ProjectCloudInitArgs,
  ProjectCloudPullArgs,
  ProjectCloudPushArgs,
  ProjectCloudSyncMode,
  ProjectCloudSyncResult,
  ProjectZgfaCloudBinding
} from '../../../shared/remote-runtime/ssh/zgfa-cloud-ssh-bindings-types'
import type { PreloadApi } from '../../api-types'

export const sshApi = {
  listTargets: (): Promise<SshTarget[]> => ipcRenderer.invoke('ssh:listTargets'),

  listRemovedTargetLabels: (): Promise<Record<string, string>> =>
    ipcRenderer.invoke('ssh:listRemovedTargetLabels'),

  addTarget: (args: { target: SshTargetCreateInput }): Promise<SshTargetAddResult> =>
    ipcRenderer.invoke('ssh:addTarget', args),

  updateTarget: (args: { id: string; updates: SshTargetUpdateInput }): Promise<SshTarget> =>
    ipcRenderer.invoke('ssh:updateTarget', args),

  removeTarget: (args: { id: string }): Promise<void> =>
    ipcRenderer.invoke('ssh:removeTarget', args),

  checkRemoveTarget: (args: { id: string }): Promise<void> =>
    ipcRenderer.invoke('ssh:checkRemoveTarget', args),

  importConfig: (args?: { reAdopt?: boolean }): Promise<SshConfigImportResult> =>
    ipcRenderer.invoke('ssh:importConfig', args),

  listConfigHosts: (args?: SshConfigHostListArgs): Promise<SshConfigHostListResult> =>
    ipcRenderer.invoke('ssh:listConfigHosts', args),

  resolveConfigHost: (args: { alias: string }): Promise<SshConfigHostResolution | null> =>
    ipcRenderer.invoke('ssh:resolveConfigHost', args),

  listZgfaCloudHosts: (): Promise<ZgfaCloudEcsListResult> =>
    ipcRenderer.invoke('ssh:listZgfaCloudHosts'),

  importZgfaCloudHost: (args: ZgfaCloudEcsImportArgs): Promise<ZgfaCloudEcsImportResult> =>
    ipcRenderer.invoke('ssh:importZgfaCloudHost', args),

  upgradeAndImportZgfaCloudHost: (
    args: ZgfaCloudEcsImportArgs
  ): Promise<ZgfaCloudEcsImportResult> =>
    ipcRenderer.invoke('ssh:upgradeAndImportZgfaCloudHost', args),

  getBotCloudBindings: (args: { botId: string }): Promise<BotZgfaCloudSshBinding[]> =>
    ipcRenderer.invoke('ssh:getBotCloudBindings', args),

  setBotCloudBindings: (args: {
    botId: string
    bindings: BotZgfaCloudSshBinding[]
  }): Promise<BotZgfaCloudSshBinding[]> => ipcRenderer.invoke('ssh:setBotCloudBindings', args),

  getProjectCloudBinding: (args: { repoId: string }): Promise<ProjectZgfaCloudBinding | null> =>
    ipcRenderer.invoke('ssh:getProjectCloudBinding', args),

  listProjectCloudBindings: (): Promise<ProjectZgfaCloudBinding[]> =>
    ipcRenderer.invoke('ssh:listProjectCloudBindings'),

  setProjectCloudSyncMode: (args: {
    repoId: string
    syncMode: ProjectCloudSyncMode
  }): Promise<ProjectZgfaCloudBinding | null> =>
    ipcRenderer.invoke('ssh:setProjectCloudSyncMode', args),

  removeProjectCloudBinding: (args: { repoId: string }): Promise<boolean> =>
    ipcRenderer.invoke('ssh:removeProjectCloudBinding', args),

  listProjectCloudDirs: (args: {
    targetId: string
    basePath?: string
    localPath?: string
    projectName?: string
  }): Promise<ProjectCloudDirListResult> => ipcRenderer.invoke('ssh:listProjectCloudDirs', args),

  probeProjectCloudGit: (args: {
    localPath: string
    targetId: string
    remotePath: string
  }): Promise<ProjectCloudGitProbeResult> => ipcRenderer.invoke('ssh:probeProjectCloudGit', args),

  initProjectCloudGit: (args: ProjectCloudInitArgs): Promise<ProjectCloudSyncResult> =>
    ipcRenderer.invoke('ssh:initProjectCloudGit', args),

  pushProjectCloudGit: (args: ProjectCloudPushArgs): Promise<ProjectCloudSyncResult> =>
    ipcRenderer.invoke('ssh:pushProjectCloudGit', args),

  pullProjectCloudGit: (args: ProjectCloudPullArgs): Promise<ProjectCloudSyncResult> =>
    ipcRenderer.invoke('ssh:pullProjectCloudGit', args),

  syncProjectCloudLive: (args: { repoId: string }): Promise<ProjectCloudSyncResult> =>
    ipcRenderer.invoke('ssh:syncProjectCloudLive', args),

  connect: async (args: {
    targetId: string
    automatic?: boolean
  }): Promise<SshConnectionState | null> => {
    const state: unknown = await ipcRenderer.invoke('ssh:connect', args)
    return state ? admitSshConnectionStateForAuthorityReconciliation(state, args.targetId) : null
  },

  disconnect: (args: { targetId: string }): Promise<void> =>
    ipcRenderer.invoke('ssh:disconnect', args),

  getState: async (args: { targetId: string }): Promise<SshConnectionState | null> => {
    const state: unknown = await ipcRenderer.invoke('ssh:getState', args)
    return state ? admitSshConnectionStateForAuthorityReconciliation(state, args.targetId) : null
  },

  needsPassphrasePrompt: (args: { targetId: string }): Promise<boolean> =>
    ipcRenderer.invoke('ssh:needsPassphrasePrompt', args),

  testConnection: async (args: {
    targetId: string
  }): Promise<{ success: boolean; error?: string; state?: SshConnectionState }> => {
    const result: { success: boolean; error?: string; state?: unknown } = await ipcRenderer.invoke(
      'ssh:testConnection',
      args
    )
    const state = result.state
      ? admitSshConnectionStateForAuthorityReconciliation(result.state, args.targetId)
      : null
    return { ...result, ...(state ? { state } : { state: undefined }) }
  },

  onStateChanged: (
    callback: (data: { targetId: string; state: SshConnectionState }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { targetId: string; state: unknown }
    ): void => {
      const state = admitSshConnectionStateForAuthorityReconciliation(data.state, data.targetId)
      if (state) {
        callback({ targetId: data.targetId, state })
      }
    }
    ipcRenderer.on('ssh:state-changed', listener)
    return () => ipcRenderer.removeListener('ssh:state-changed', listener)
  },

  onTargetRemoved: (callback: (data: { targetId: string }) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, data: { targetId: string }): void =>
      callback(data)
    ipcRenderer.on('ssh:target-removed', listener)
    return () => ipcRenderer.removeListener('ssh:target-removed', listener)
  },

  addPortForward: (args: {
    targetId: string
    localPort: number
    remoteHost: string
    remotePort: number
    label?: string
  }): Promise<PortForwardEntry> => ipcRenderer.invoke('ssh:addPortForward', args),

  ensurePortForward: (args: {
    targetId: string
    remotePort: number
    remoteHost?: string
  }): Promise<{ entry: PortForwardEntry; created: boolean }> =>
    ipcRenderer.invoke('ssh:ensurePortForward', args),

  updatePortForward: (args: {
    id: string
    targetId: string
    localPort: number
    remoteHost: string
    remotePort: number
    label?: string
  }): Promise<PortForwardEntry> => ipcRenderer.invoke('ssh:updatePortForward', args),

  removePortForward: (args: { id: string }): Promise<PortForwardEntry | null> =>
    ipcRenderer.invoke('ssh:removePortForward', args),

  listPortForwards: (args?: { targetId?: string }): Promise<PortForwardEntry[]> =>
    ipcRenderer.invoke('ssh:listPortForwards', args),

  listUnrestoredPortForwards: (args: { targetId: string }): Promise<UnrestoredPortForward[]> =>
    ipcRenderer.invoke('ssh:listUnrestoredPortForwards', args),

  removeSavedPortForward: (args: {
    targetId: string
    localPort: number
    remoteHost: string
    remotePort: number
  }): Promise<void> => ipcRenderer.invoke('ssh:removeSavedPortForward', args),

  listDetectedPorts: async (args: { targetId: string }): Promise<EnrichedDetectedPort[]> =>
    admitSshDetectedPorts(await ipcRenderer.invoke('ssh:listDetectedPorts', args)),

  onPortForwardsChanged: (
    callback: (data: {
      targetId: string
      forwards: PortForwardEntry[]
      unrestored?: UnrestoredPortForward[]
    }) => void
  ): (() => void) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      data: { targetId: string; forwards: PortForwardEntry[]; unrestored?: UnrestoredPortForward[] }
    ) => callback(data)
    ipcRenderer.on('ssh:port-forwards-changed', handler)
    return () => ipcRenderer.removeListener('ssh:port-forwards-changed', handler)
  },

  onDetectedPortsChanged: (
    callback: (data: { targetId: string; ports: EnrichedDetectedPort[] }) => void
  ): (() => void) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      data: { targetId: string; ports: unknown }
    ) => callback({ targetId: data.targetId, ports: admitSshDetectedPorts(data.ports) })
    ipcRenderer.on('ssh:detected-ports-changed', handler)
    return () => ipcRenderer.removeListener('ssh:detected-ports-changed', handler)
  },

  browseDir: (args: {
    targetId: string
    dirPath: string
  }): Promise<{
    entries: { name: string; isDirectory: boolean }[]
    resolvedPath: string
    pathFlavor: FilesystemPathFlavor
  }> => ipcRenderer.invoke('ssh:browseDir', args),

  onCredentialRequest: (
    callback: (data: {
      requestId: string
      targetId: string
      kind: 'passphrase' | 'password' | 'keyboard-interactive'
      detail: string
      echo?: boolean
    }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: {
        requestId: string
        targetId: string
        kind: 'passphrase' | 'password' | 'keyboard-interactive'
        detail: string
        echo?: boolean
      }
    ) => callback(data)
    ipcRenderer.on('ssh:credential-request', listener)
    return () => ipcRenderer.removeListener('ssh:credential-request', listener)
  },

  onCredentialResolved: (callback: (data: { requestId: string }) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, data: { requestId: string }) =>
      callback(data)
    ipcRenderer.on('ssh:credential-resolved', listener)
    return () => ipcRenderer.removeListener('ssh:credential-resolved', listener)
  },

  submitCredential: (args: { requestId: string; value: string | null }): Promise<void> =>
    ipcRenderer.invoke('ssh:submitCredential', args)
} satisfies PreloadApi['ssh']
