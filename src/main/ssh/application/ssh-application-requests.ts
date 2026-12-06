/** Renderer requests the SSH application serves; the desktop adapter registers each one. */
export const SSH_APPLICATION_REQUESTS = [
  'ssh:listTargets',
  'ssh:listRemovedTargetLabels',
  'ssh:addTarget',
  'ssh:updateTarget',
  'ssh:removeTarget',
  'ssh:checkRemoveTarget',
  'ssh:importConfig',
  'ssh:listConfigHosts',
  'ssh:resolveConfigHost',
  'ssh:listZgfaCloudHosts',
  'ssh:importZgfaCloudHost',
  'ssh:upgradeAndImportZgfaCloudHost',
  'ssh:getBotCloudBindings',
  'ssh:setBotCloudBindings',
  'ssh:getProjectCloudBinding',
  'ssh:listProjectCloudBindings',
  'ssh:setProjectCloudSyncMode',
  'ssh:removeProjectCloudBinding',
  'ssh:listProjectCloudDirs',
  'ssh:probeProjectCloudGit',
  'ssh:initProjectCloudGit',
  'ssh:pushProjectCloudGit',
  'ssh:pullProjectCloudGit',
  'ssh:syncProjectCloudLive',
  'ssh:connect',
  'ssh:disconnect',
  'ssh:getState',
  'ssh:needsPassphrasePrompt',
  'ssh:testConnection',
  'ssh:addPortForward',
  'ssh:ensurePortForward',
  'ssh:updatePortForward',
  'ssh:removePortForward',
  'ssh:listPortForwards',
  'ssh:listUnrestoredPortForwards',
  'ssh:removeSavedPortForward',
  'ssh:listDetectedPorts'
] as const

export type SshApplicationRequest = (typeof SSH_APPLICATION_REQUESTS)[number]

// oxlint-disable-next-line typescript/no-explicit-any -- SAFETY: Renderer arguments arrive untyped; each operation declares and validates the shape it accepts.
export type SshOperation = (args: any) => unknown

export type RegisterSshRequest = (channel: SshApplicationRequest, operation: SshOperation) => void
