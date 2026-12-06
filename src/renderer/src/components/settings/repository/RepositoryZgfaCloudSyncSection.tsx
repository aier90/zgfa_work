import { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Cloud,
  Loader2,
  Unlink,
  Zap
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { SshTarget } from '../../../../../shared/remote-runtime/ssh/ssh-types'
import type { ProjectZgfaCloudBinding } from '../../../../../shared/remote-runtime/ssh/zgfa-cloud-ssh-bindings-types'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { RepositoryZgfaCloudSetupCard } from './RepositoryZgfaCloudSetupCard'

function formatSyncTime(ts?: number): string {
  if (!ts) {
    return '尚未同步'
  }
  return new Date(ts).toLocaleString('zh-CN', { hour12: false })
}

export function RepositoryZgfaCloudSyncSection({
  repo,
  forceVisible = false
}: {
  repo: Repo
  forceVisible?: boolean
}): React.JSX.Element {
  const [binding, setBinding] = useState<ProjectZgfaCloudBinding | null>(null)
  const [target, setTarget] = useState<SshTarget | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [autoCommit, setAutoCommit] = useState(true)
  const [remoteDirtyFiles, setRemoteDirtyFiles] = useState<string[]>([])

  const refreshBinding = useCallback(async () => {
    try {
      const [current, targets] = await Promise.all([
        window.api.ssh.getProjectCloudBinding({ repoId: repo.id }).catch(() => null),
        window.api.ssh.listTargets().catch(() => [] as SshTarget[])
      ])
      setBinding(current)
      setTarget(current ? (targets.find((t) => t.id === current.targetId) ?? null) : null)
    } finally {
      setLoaded(true)
    }
  }, [repo.id])

  useEffect(() => {
    void refreshBinding()
  }, [refreshBinding])

  const handlePush = async (forceBackup = false): Promise<void> => {
    setBusy('push')
    setRemoteDirtyFiles([])
    try {
      const res = await window.api.ssh.pushProjectCloudGit({
        repoId: repo.id,
        ...(autoCommit ? { autoCommitMessage: 'chore: sync via 众高AI工作台' } : {}),
        ...(forceBackup ? { forceBackupAndOverwriteRemote: true } : {})
      })
      if (!res.ok) {
        if (res.code === 'remote_dirty' && res.remoteDirtyFiles?.length) {
          setRemoteDirtyFiles(res.remoteDirtyFiles)
        }
        toast.error(res.message)
        return
      }
      if (res.binding) {
        setBinding(res.binding)
      }
      toast.success(res.message)
    } finally {
      setBusy(null)
    }
  }

  const handlePull = async (commitRemoteChanges = false): Promise<void> => {
    setBusy('pull')
    setRemoteDirtyFiles([])
    try {
      const res = await window.api.ssh.pullProjectCloudGit({
        repoId: repo.id,
        commitRemoteChanges
      })
      if (!res.ok) {
        toast.error(res.message)
        return
      }
      if (res.binding) {
        setBinding(res.binding)
      }
      toast.success(res.message)
    } finally {
      setBusy(null)
    }
  }

  const handleToggleLive = async (enabled: boolean): Promise<void> => {
    setBusy('mode')
    try {
      const saved = await window.api.ssh.setProjectCloudSyncMode({
        repoId: repo.id,
        syncMode: enabled ? 'live' : 'git'
      })
      if (saved) {
        setBinding(saved)
        toast.success(
          enabled ? '已开启测试项目实时文件同步（保留 Git 一致性）' : '已切换为标准 Git 同步模式'
        )
      }
    } finally {
      setBusy(null)
    }
  }

  const handleLiveSyncNow = async (): Promise<void> => {
    setBusy('live')
    try {
      const res = await window.api.ssh.syncProjectCloudLive({ repoId: repo.id })
      if (!res.ok) {
        toast.error(res.message)
        return
      }
      if (res.binding) {
        setBinding(res.binding)
      }
      toast.success(res.message)
    } finally {
      setBusy(null)
    }
  }

  const handleUnbind = async (): Promise<void> => {
    setBusy('unbind')
    try {
      await window.api.ssh.removeProjectCloudBinding({ repoId: repo.id })
      setBinding(null)
      setTarget(null)
      setRemoteDirtyFiles([])
      toast.success('已解除该项目的众高云主机关联')
    } finally {
      setBusy(null)
    }
  }

  return (
    <SettingsGroup title="众高云 SSH 与 Git 同步">
      <SearchableSetting
        title="关联众高云主机"
        description="本地与云端项目均采用 Git 管理，通过 SSH 密钥直连同步；测试项目可按需开启实时文件同步。"
        keywords={[repo.displayName, '众高云', 'ssh', 'git', '同步', 'cloud', 'sync']}
        className="space-y-3 py-3"
        forceVisible={forceVisible}
      >
        {!loaded ? null : !binding ? (
          <RepositoryZgfaCloudSetupCard
            repo={repo}
            onBound={(next) => {
              setBinding(next)
              void refreshBinding()
            }}
          />
        ) : (
          <div className="space-y-4 rounded-lg border border-border bg-card p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                  <Cloud className="size-4 shrink-0 text-primary" />
                  <span className="truncate">
                    {target?.label || target?.host || binding.targetId}
                  </span>
                  <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-normal text-muted-foreground">
                    分支 {binding.branch}
                  </span>
                </div>
                <div className="truncate text-xs text-muted-foreground">
                  {target
                    ? `${target.username || 'root'}@${target.host}:${target.port || 22}`
                    : '主机配置已变更'}{' '}
                  → {binding.remotePath}
                </div>
                <div className="text-[11px] text-muted-foreground">
                  最近同步：{formatSyncTime(binding.lastSyncAt)}
                  {binding.lastSyncCommit ? ` · commit ${binding.lastSyncCommit}` : ''}
                </div>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy !== null}
                onClick={() => void handleUnbind()}
              >
                <Unlink className="size-3.5" />
                解除关联
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                disabled={busy !== null}
                onClick={() => void handlePush(false)}
              >
                {busy === 'push' ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <ArrowUpFromLine className="size-3.5" />
                )}
                推送到云端（Git）
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy !== null}
                onClick={() => void handlePull(false)}
              >
                {busy === 'pull' ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <ArrowDownToLine className="size-3.5" />
                )}
                从云端拉取（Git）
              </Button>
              <label className="ml-1 flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={autoCommit}
                  onChange={(e) => setAutoCommit(e.target.checked)}
                />
                推送前自动 commit 本地改动
              </label>
            </div>

            {remoteDirtyFiles.length > 0 ? (
              <div className="space-y-2 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-xs">
                <div className="flex items-center gap-1.5 font-medium text-destructive">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  <span>检测到云端目录有未提交修改（已中止静默覆盖）</span>
                </div>
                <pre className="max-h-24 overflow-auto rounded bg-background/80 p-2 text-[11px] text-muted-foreground">
                  {remoteDirtyFiles.join('\n')}
                </pre>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy !== null}
                    onClick={() => void handlePull(true)}
                  >
                    提交云端改动并拉回本地
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={busy !== null}
                    onClick={() => void handlePush(true)}
                  >
                    云端自动 stash 备份后推送覆盖
                  </Button>
                </div>
              </div>
            ) : null}

            <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                  <Zap className="size-3.5 text-muted-foreground" />
                  <span>测试项目实时文件同步</span>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  仅建议测试环境开启；本地保存后自动增量同步变更文件（永久保护 .git 与 .env）。
                </p>
              </div>
              <div className="flex items-center gap-2">
                {binding.syncMode === 'live' ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy !== null}
                    onClick={() => void handleLiveSyncNow()}
                  >
                    {busy === 'live' ? <Loader2 className="size-3.5 animate-spin" /> : '立即同步'}
                  </Button>
                ) : null}
                <Switch
                  checked={binding.syncMode === 'live'}
                  disabled={busy !== null}
                  onCheckedChange={(checked) => void handleToggleLive(checked)}
                />
              </div>
            </div>
          </div>
        )}
      </SearchableSetting>
    </SettingsGroup>
  )
}
