export type BotSshPermissionMode = 'readonly' | 'standard' | 'full'

export type BotZgfaCloudSshBinding = {
  targetId: string
  permission: BotSshPermissionMode
  addedAt: number
}

export type ProjectCloudSyncMode = 'git' | 'live'

export type ProjectZgfaCloudBinding = {
  repoId: string
  localPath: string
  targetId: string
  remotePath: string
  branch: string
  syncMode: ProjectCloudSyncMode
  lastSyncAt?: number
  lastSyncCommit?: string
  lastSyncError?: string | null
  updatedAt: number
}

export type ProjectCloudGitProbeResult =
  | {
      ok: true
      localIsGit: boolean
      localHasFiles: boolean
      localBranch: string | null
      localDirtyCount: number
      localHead: string | null
      remoteExists: boolean
      remoteIsGit: boolean
      remoteHasFiles: boolean
      remoteBranch: string | null
      remoteDirtyCount: number
      remoteHead: string | null
      gitInstalledRemote: boolean
    }
  | {
      ok: false
      message: string
    }

export type ProjectCloudMatchConfidence = 'high' | 'medium'

export type ProjectCloudDirMatch = {
  path: string
  confidence: ProjectCloudMatchConfidence
  score: number
  reasons: string[]
  domains?: string[]
  packageName?: string | null
  htmlTitle?: string | null
}

export type ProjectCloudDirListResult =
  | {
      ok: true
      basePath: string
      dirs: string[]
      localHasFiles?: boolean
      matches?: ProjectCloudDirMatch[]
    }
  | {
      ok: false
      message: string
    }

export type ProjectCloudGitInitDirection = 'local-to-remote' | 'remote-to-local'

export type ProjectCloudSyncResult =
  | {
      ok: true
      action: 'init' | 'push' | 'pull' | 'live'
      commit?: string
      branch?: string
      message: string
      binding?: ProjectZgfaCloudBinding
    }
  | {
      ok: false
      code: string
      message: string
      remoteDirtyFiles?: string[]
    }

export type ProjectCloudInitArgs = {
  repoId: string
  localPath: string
  targetId: string
  remotePath: string
  branch?: string
  direction: ProjectCloudGitInitDirection
  syncMode?: ProjectCloudSyncMode
}

export type ProjectCloudPushArgs = {
  repoId: string
  autoCommitMessage?: string
  forceBackupAndOverwriteRemote?: boolean
}

export type ProjectCloudPullArgs = {
  repoId: string
  commitRemoteChanges?: boolean
}

export const BOT_SSH_PERMISSION_LABELS: Record<BotSshPermissionMode, string> = {
  readonly: '只读排查',
  standard: '标准运维',
  full: '完全信任（完全信任Bot）'
}
