import type {
  EnrichedDetectedPort,
  PortForwardEntry,
  UnrestoredPortForward,
  SshConfigHostListArgs,
  SshConfigHostListResult,
  SshConfigHostResolution,
  SshConfigImportResult,
  SshConnectionState,
  SshTarget,
  SshTargetAddResult,
  SshTargetCreateInput,
  SshTargetUpdateInput
} from '../../../shared/remote-runtime/ssh/ssh-types'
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

export type SshApi = {
  listTargets: () => Promise<SshTarget[]>
  // Last known labels keyed by removed target ID, for workspaces still pinned to them.
  listRemovedTargetLabels: () => Promise<Record<string, string>>
  addTarget: (args: { target: SshTargetCreateInput }) => Promise<SshTargetAddResult>
  updateTarget: (args: { id: string; updates: SshTargetUpdateInput }) => Promise<SshTarget>
  removeTarget: (args: { id: string }) => Promise<void>
  /** Rejects with the refusal removeTarget would give right now; changes nothing. */
  checkRemoveTarget: (args: { id: string }) => Promise<void>
  importConfig: (args?: { reAdopt?: boolean }) => Promise<SshConfigImportResult>
  listConfigHosts: (args?: SshConfigHostListArgs) => Promise<SshConfigHostListResult>
  resolveConfigHost: (args: { alias: string }) => Promise<SshConfigHostResolution | null>
  listZgfaCloudHosts: () => Promise<ZgfaCloudEcsListResult>
  importZgfaCloudHost: (args: ZgfaCloudEcsImportArgs) => Promise<ZgfaCloudEcsImportResult>
  upgradeAndImportZgfaCloudHost: (args: ZgfaCloudEcsImportArgs) => Promise<ZgfaCloudEcsImportResult>
  getBotCloudBindings: (args: { botId: string }) => Promise<BotZgfaCloudSshBinding[]>
  setBotCloudBindings: (args: {
    botId: string
    bindings: BotZgfaCloudSshBinding[]
  }) => Promise<BotZgfaCloudSshBinding[]>
  getProjectCloudBinding: (args: { repoId: string }) => Promise<ProjectZgfaCloudBinding | null>
  listProjectCloudBindings: () => Promise<ProjectZgfaCloudBinding[]>
  setProjectCloudSyncMode: (args: {
    repoId: string
    syncMode: ProjectCloudSyncMode
  }) => Promise<ProjectZgfaCloudBinding | null>
  removeProjectCloudBinding: (args: { repoId: string }) => Promise<boolean>
  listProjectCloudDirs: (args: {
    targetId: string
    basePath?: string
    localPath?: string
    projectName?: string
  }) => Promise<ProjectCloudDirListResult>
  probeProjectCloudGit: (args: {
    localPath: string
    targetId: string
    remotePath: string
  }) => Promise<ProjectCloudGitProbeResult>
  initProjectCloudGit: (args: ProjectCloudInitArgs) => Promise<ProjectCloudSyncResult>
  pushProjectCloudGit: (args: ProjectCloudPushArgs) => Promise<ProjectCloudSyncResult>
  pullProjectCloudGit: (args: ProjectCloudPullArgs) => Promise<ProjectCloudSyncResult>
  syncProjectCloudLive: (args: { repoId: string }) => Promise<ProjectCloudSyncResult>
  /** `automatic`: a connect no user asked for; it never lifts a cancelled sign-in. */
  connect: (args: { targetId: string; automatic?: boolean }) => Promise<SshConnectionState | null>
  disconnect: (args: { targetId: string }) => Promise<void>
  getState: (args: { targetId: string }) => Promise<SshConnectionState | null>
  needsPassphrasePrompt: (args: { targetId: string }) => Promise<boolean>
  testConnection: (args: {
    targetId: string
  }) => Promise<{ success: boolean; error?: string; state?: SshConnectionState }>
  onStateChanged: (
    callback: (data: { targetId: string; state: SshConnectionState }) => void
  ) => () => void
  onTargetRemoved: (callback: (data: { targetId: string }) => void) => () => void
  addPortForward: (args: {
    targetId: string
    localPort: number
    remoteHost: string
    remotePort: number
    label?: string
  }) => Promise<PortForwardEntry>
  /** Desktop only: the forward of the host's localhost port, started on the same port here when free. */
  ensurePortForward?: (args: {
    targetId: string
    remotePort: number
    remoteHost?: string
  }) => Promise<{ entry: PortForwardEntry; created: boolean }>
  updatePortForward: (args: {
    id: string
    targetId: string
    localPort: number
    remoteHost: string
    remotePort: number
    label?: string
  }) => Promise<PortForwardEntry>
  removePortForward: (args: { id: string }) => Promise<PortForwardEntry | null>
  listPortForwards: (args?: { targetId?: string }) => Promise<PortForwardEntry[]>
  listUnrestoredPortForwards: (args: { targetId: string }) => Promise<UnrestoredPortForward[]>
  removeSavedPortForward: (args: {
    targetId: string
    localPort: number
    remoteHost: string
    remotePort: number
  }) => Promise<void>
  listDetectedPorts: (args: { targetId: string }) => Promise<EnrichedDetectedPort[]>
  onPortForwardsChanged: (
    callback: (data: {
      targetId: string
      forwards: PortForwardEntry[]
      unrestored?: UnrestoredPortForward[]
    }) => void
  ) => () => void
  onDetectedPortsChanged: (
    callback: (data: { targetId: string; ports: EnrichedDetectedPort[] }) => void
  ) => () => void
  browseDir: (args: { targetId: string; dirPath: string }) => Promise<{
    entries: { name: string; isDirectory: boolean }[]
    resolvedPath: string
    pathFlavor: FilesystemPathFlavor
  }>
  onCredentialRequest: (
    callback: (data: {
      requestId: string
      targetId: string
      kind: 'passphrase' | 'password' | 'keyboard-interactive'
      detail: string
      echo?: boolean
    }) => void
  ) => () => void
  onCredentialResolved: (callback: (data: { requestId: string }) => void) => () => void
  submitCredential: (args: { requestId: string; value: string | null }) => Promise<void>
}
