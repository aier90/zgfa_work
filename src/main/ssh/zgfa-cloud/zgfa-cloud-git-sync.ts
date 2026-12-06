import type {
  ProjectCloudPullArgs,
  ProjectCloudPushArgs,
  ProjectCloudSyncResult
} from '../../../shared/remote-runtime/ssh/zgfa-cloud-ssh-bindings-types'
import {
  buildSshGitRemoteUrl,
  runLocalGit,
  runRemoteSshCommand,
  shellQuotePosix
} from './zgfa-cloud-ssh-command'
import {
  getProjectZgfaCloudBinding,
  saveProjectZgfaCloudBinding
} from './zgfa-cloud-ssh-bindings-store'
import {
  CLOUD_REMOTE_NAME,
  ensureLocalCloudRemote,
  ensureLocalGitIdentity,
  readLocalGitHead,
  resolveCloudSshTarget
} from './zgfa-cloud-git-probe'

export async function pushProjectToCloud(args: ProjectCloudPushArgs): Promise<ProjectCloudSyncResult> {
  const binding = await getProjectZgfaCloudBinding(args.repoId)
  if (!binding) {
    return { ok: false, code: 'not_bound', message: '该项目尚未关联众高云主机' }
  }
  const target = resolveCloudSshTarget(binding.targetId)
  if (!target) {
    return { ok: false, code: 'target_missing', message: '关联的众高云主机配置不存在' }
  }

  const statusRes = await runLocalGit(binding.localPath, ['status', '--porcelain'])
  if (statusRes.code === 0 && statusRes.stdout.trim()) {
    if (!args.autoCommitMessage) {
      return {
        ok: false,
        code: 'local_dirty',
        message: '本地有未提交更改，请先提交 Git 或勾选自动提交后再推送到云端'
      }
    }
    await ensureLocalGitIdentity(binding.localPath)
    await runLocalGit(binding.localPath, ['add', '-A'])
    const commitRes = await runLocalGit(binding.localPath, ['commit', '-m', args.autoCommitMessage])
    if (commitRes.code !== 0 && !commitRes.stdout.includes('nothing to commit')) {
      return { ok: false, code: 'local_commit_failed', message: `本地自动提交失败：${commitRes.stderr}` }
    }
  }

  const qPath = shellQuotePosix(binding.remotePath)
  const g = `git -c safe.directory=${qPath} -C ${qPath}`
  const dirtyCheck = await runRemoteSshCommand(target, `${g} status --porcelain`)
  if (dirtyCheck.code !== 0) {
    return { ok: false, code: 'ssh_error', message: `检测云端 Git 状态失败：${dirtyCheck.stderr.trim()}` }
  }
  const dirtyFiles = dirtyCheck.stdout.split('\n').map((l) => l.trim()).filter(Boolean)
  if (dirtyFiles.length > 0) {
    if (!args.forceBackupAndOverwriteRemote) {
      return {
        ok: false,
        code: 'remote_dirty',
        message: '云端目录存在未提交修改，为防止覆盖已暂停推送；请先拉取合并或选择“备份云端后覆盖”',
        remoteDirtyFiles: dirtyFiles.slice(0, 20)
      }
    }
    const backupScript = `${g} stash push -u -m "zgfa-backup-$(date +%Y%m%d-%H%M%S)"`
    const backupRes = await runRemoteSshCommand(target, backupScript)
    if (backupRes.code !== 0) {
      return { ok: false, code: 'remote_backup_failed', message: `备份云端改动失败：${backupRes.stderr.trim()}` }
    }
  }

  await runRemoteSshCommand(target, `${g} config receive.denyCurrentBranch updateInstead`)
  await ensureLocalCloudRemote(binding.localPath, buildSshGitRemoteUrl(target, binding.remotePath), target)
  const pushRes = await runLocalGit(binding.localPath, ['push', CLOUD_REMOTE_NAME, binding.branch], {
    target,
    timeoutMs: 120_000
  })
  if (pushRes.code !== 0) {
    const errMsg = pushRes.stderr.trim() || pushRes.stdout.trim() || 'Git 推送失败'
    await saveProjectZgfaCloudBinding({ ...binding, lastSyncError: errMsg })
    return { ok: false, code: 'push_failed', message: `推送到云端失败：${errMsg}` }
  }

  const commit = (await readLocalGitHead(binding.localPath)) ?? undefined
  const updated = await saveProjectZgfaCloudBinding({
    ...binding,
    lastSyncAt: Date.now(),
    lastSyncCommit: commit,
    lastSyncError: null
  })
  return {
    ok: true,
    action: 'push',
    commit,
    branch: binding.branch,
    binding: updated,
    message: `已推送到云端并同步工作目录（${commit ?? binding.branch}）`
  }
}

export async function pullProjectFromCloud(args: ProjectCloudPullArgs): Promise<ProjectCloudSyncResult> {
  const binding = await getProjectZgfaCloudBinding(args.repoId)
  if (!binding) {
    return { ok: false, code: 'not_bound', message: '该项目尚未关联众高云主机' }
  }
  const target = resolveCloudSshTarget(binding.targetId)
  if (!target) {
    return { ok: false, code: 'target_missing', message: '关联的众高云主机配置不存在' }
  }

  const qPath = shellQuotePosix(binding.remotePath)
  const g = `git -c safe.directory=${qPath} -C ${qPath}`
  const dirtyCheck = await runRemoteSshCommand(target, `${g} status --porcelain`)
  if (dirtyCheck.code !== 0) {
    return { ok: false, code: 'ssh_error', message: `检测云端状态失败：${dirtyCheck.stderr.trim()}` }
  }
  const dirtyFiles = dirtyCheck.stdout.split('\n').map((l) => l.trim()).filter(Boolean)
  if (dirtyFiles.length > 0 && args.commitRemoteChanges) {
    const commitRemote = [
      `${g} config user.name >/dev/null 2>&1 || ${g} config user.name "众高AI工作台"`,
      `${g} config user.email >/dev/null 2>&1 || ${g} config user.email "workbench@zgfa.com"`,
      `${g} add -A`,
      `${g} commit -m "chore: sync remote changes via 众高AI工作台"`
    ].join('\n')
    const cRes = await runRemoteSshCommand(target, commitRemote)
    if (cRes.code !== 0) {
      return { ok: false, code: 'remote_commit_failed', message: `提交云端改动失败：${cRes.stderr.trim()}` }
    }
  }

  await ensureLocalCloudRemote(binding.localPath, buildSshGitRemoteUrl(target, binding.remotePath), target)
  const fetchRes = await runLocalGit(binding.localPath, ['fetch', CLOUD_REMOTE_NAME, binding.branch], {
    target,
    timeoutMs: 120_000
  })
  if (fetchRes.code !== 0) {
    return { ok: false, code: 'fetch_failed', message: `从云端拉取失败：${fetchRes.stderr.trim()}` }
  }
  const mergeRes = await runLocalGit(binding.localPath, [
    'merge',
    '--ff-only',
    `${CLOUD_REMOTE_NAME}/${binding.branch}`
  ])
  if (mergeRes.code !== 0) {
    return {
      ok: false,
      code: 'diverged',
      message: `本地与云端提交历史已分叉，请在本地终端执行 git merge ${CLOUD_REMOTE_NAME}/${binding.branch} 解决冲突后再同步`
    }
  }
  const commit = (await readLocalGitHead(binding.localPath)) ?? undefined
  const updated = await saveProjectZgfaCloudBinding({
    ...binding,
    lastSyncAt: Date.now(),
    lastSyncCommit: commit,
    lastSyncError: null
  })
  return {
    ok: true,
    action: 'pull',
    commit,
    branch: binding.branch,
    binding: updated,
    message: `已从云端拉取并对齐本地代码（${commit ?? binding.branch}）`
  }
}
