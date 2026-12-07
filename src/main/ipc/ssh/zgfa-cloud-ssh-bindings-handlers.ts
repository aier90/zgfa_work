import type {
  BotZgfaCloudSshBinding,
  ProjectCloudInitArgs,
  ProjectCloudPullArgs,
  ProjectCloudPushArgs,
  ProjectCloudSyncMode
} from '../../../shared/remote-runtime/ssh/zgfa-cloud-ssh-bindings-types'
import { botsRootFolder } from '../../bots/bot-home'
import type { RegisterSshRequest } from '../../ssh/application/ssh-application-requests'
import { refreshBotAgentsMdById } from '../../ssh/zgfa-cloud/zgfa-bot-ssh-prompt-section'
import { initializeProjectCloudGit } from '../../ssh/zgfa-cloud/zgfa-cloud-git-init'
import {
  clearLocalCloudRemoteConfig,
  listRemoteProjectDirs,
  probeProjectCloudGit
} from '../../ssh/zgfa-cloud/zgfa-cloud-git-probe'
import { pullProjectFromCloud, pushProjectToCloud } from '../../ssh/zgfa-cloud/zgfa-cloud-git-sync'
import {
  reconcileProjectLiveSyncWatcher,
  stopProjectLiveSyncWatcher,
  syncProjectFilesLiveOnce
} from '../../ssh/zgfa-cloud/zgfa-cloud-live-sync-watcher'
import {
  getBotZgfaCloudSshBindings,
  getProjectZgfaCloudBinding,
  listProjectZgfaCloudBindings,
  removeProjectZgfaCloudBinding,
  saveProjectZgfaCloudBinding,
  setBotZgfaCloudSshBindings
} from '../../ssh/zgfa-cloud/zgfa-cloud-ssh-bindings-store'

export function registerZgfaCloudSshBindingHandlers(handle: RegisterSshRequest): void {
  handle('ssh:getBotCloudBindings', async (args: { botId?: unknown }) => {
    const botId = typeof args?.botId === 'string' ? args.botId.trim() : ''
    return botId ? await getBotZgfaCloudSshBindings(botId) : []
  })

  handle(
    'ssh:setBotCloudBindings',
    async (args: { botId?: unknown; bindings?: BotZgfaCloudSshBinding[] }) => {
      const botId = typeof args?.botId === 'string' ? args.botId.trim() : ''
      if (!botId) {
        return []
      }
      const saved = await setBotZgfaCloudSshBindings(
        botId,
        Array.isArray(args.bindings) ? args.bindings : []
      )
      await refreshBotAgentsMdById(botId, botsRootFolder())
      return saved
    }
  )

  handle('ssh:getProjectCloudBinding', async (args: { repoId?: unknown }) => {
    const repoId = typeof args?.repoId === 'string' ? args.repoId.trim() : ''
    return repoId ? await getProjectZgfaCloudBinding(repoId) : null
  })

  handle('ssh:listProjectCloudBindings', async () => await listProjectZgfaCloudBindings())

  handle(
    'ssh:setProjectCloudSyncMode',
    async (args: { repoId?: unknown; syncMode?: ProjectCloudSyncMode }) => {
      const repoId = typeof args?.repoId === 'string' ? args.repoId.trim() : ''
      const existing = repoId ? await getProjectZgfaCloudBinding(repoId) : null
      if (!existing) {
        return null
      }
      const nextMode: ProjectCloudSyncMode = args.syncMode === 'live' ? 'live' : 'git'
      const saved = await saveProjectZgfaCloudBinding({ ...existing, syncMode: nextMode })
      await reconcileProjectLiveSyncWatcher(repoId)
      return saved
    }
  )

  handle('ssh:removeProjectCloudBinding', async (args: { repoId?: unknown }) => {
    const repoId = typeof args?.repoId === 'string' ? args.repoId.trim() : ''
    if (!repoId) {
      return false
    }
    const existing = await getProjectZgfaCloudBinding(repoId)
    stopProjectLiveSyncWatcher(repoId)
    const removed = await removeProjectZgfaCloudBinding(repoId)
    if (existing?.localPath) {
      await clearLocalCloudRemoteConfig(existing.localPath)
    }
    return removed
  })

  handle(
    'ssh:listProjectCloudDirs',
    (args: {
      targetId?: unknown
      basePath?: unknown
      localPath?: unknown
      projectName?: unknown
    }) =>
      listRemoteProjectDirs(
        String(args?.targetId ?? ''),
        typeof args?.basePath === 'string' ? args.basePath : undefined,
        typeof args?.localPath === 'string' ? args.localPath : undefined,
        typeof args?.projectName === 'string' ? args.projectName : undefined
      )
  )

  handle(
    'ssh:probeProjectCloudGit',
    (args: { localPath?: unknown; targetId?: unknown; remotePath?: unknown }) =>
      probeProjectCloudGit(
        String(args?.localPath ?? ''),
        String(args?.targetId ?? ''),
        String(args?.remotePath ?? '')
      )
  )

  handle('ssh:initProjectCloudGit', async (args: ProjectCloudInitArgs) => {
    const result = await initializeProjectCloudGit(args)
    if (result.ok && result.binding) {
      await reconcileProjectLiveSyncWatcher(result.binding.repoId)
    }
    return result
  })

  handle('ssh:pushProjectCloudGit', (args: ProjectCloudPushArgs) => pushProjectToCloud(args))

  handle('ssh:pullProjectCloudGit', (args: ProjectCloudPullArgs) => pullProjectFromCloud(args))

  handle('ssh:syncProjectCloudLive', (args: { repoId?: unknown }) =>
    syncProjectFilesLiveOnce(String(args?.repoId ?? ''))
  )
}
