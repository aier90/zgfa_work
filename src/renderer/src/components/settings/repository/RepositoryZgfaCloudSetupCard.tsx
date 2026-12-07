import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, FolderOpen, Info, Loader2, Sparkles } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useZgfaCloudHostPool } from '@/components/ssh/use-zgfa-cloud-host-pool'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { ZgfaCloudEcsInstance } from '../../../../../shared/remote-runtime/ssh/zgfa-cloud-ecs-types'
import type {
  ProjectCloudDirMatch,
  ProjectCloudGitInitDirection,
  ProjectCloudGitProbeResult,
  ProjectZgfaCloudBinding
} from '../../../../../shared/remote-runtime/ssh/zgfa-cloud-ssh-bindings-types'
import { RepositoryZgfaCloudHostPicker } from './RepositoryZgfaCloudHostPicker'

function sanitizeRemoteSlug(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return slug || 'project'
}

export function RepositoryZgfaCloudSetupCard({
  repo,
  initialTargetId = '',
  initialRemotePath = '',
  onBound,
  onCancel
}: {
  repo: Repo
  initialTargetId?: string
  initialRemotePath?: string
  onBound: (binding: ProjectZgfaCloudBinding) => void
  onCancel: () => void
}): React.JSX.Element {
  const pool = useZgfaCloudHostPool()
  const [selectedTargetId, setSelectedTargetId] = useState<string>(initialTargetId)
  const [pendingUpgradeInst, setPendingUpgradeInst] = useState<ZgfaCloudEcsInstance | null>(null)
  const [remotePath, setRemotePath] = useState<string>(
    initialRemotePath || `/www/wwwroot/${sanitizeRemoteSlug(repo.displayName)}`
  )
  const [defaultNewPath, setDefaultNewPath] = useState<string>(
    initialRemotePath || `/www/wwwroot/${sanitizeRemoteSlug(repo.displayName)}`
  )
  const [remoteDirs, setRemoteDirs] = useState<string[]>([])
  const [matchedDirs, setMatchedDirs] = useState<ProjectCloudDirMatch[]>([])
  const [loadingDirs, setLoadingDirs] = useState(false)
  const [probing, setProbing] = useState(false)
  const [probe, setProbe] = useState<ProjectCloudGitProbeResult | null>(null)
  const [direction, setDirection] = useState<ProjectCloudGitInitDirection>('local-to-remote')
  const [initializing, setInitializing] = useState(false)

  useEffect(() => {
    if (!selectedTargetId) {
      setRemoteDirs([])
      setMatchedDirs([])
      setProbe(null)
      return
    }
    let cancelled = false
    setLoadingDirs(true)
    setMatchedDirs([])
    void window.api.ssh
      .listProjectCloudDirs({
        targetId: selectedTargetId,
        localPath: repo.path,
        projectName: repo.displayName
      })
      .then((res) => {
        if (cancelled) {
          return
        }
        if (res.ok) {
          const matches = res.matches ?? []
          setRemoteDirs(res.dirs)
          setMatchedDirs(matches)
          const computedNew = res.basePath
            ? `${res.basePath.replace(/\/+$/, '')}/${sanitizeRemoteSlug(repo.displayName)}`
            : `/www/wwwroot/${sanitizeRemoteSlug(repo.displayName)}`
          setDefaultNewPath(computedNew)
          if (!initialRemotePath) {
            const topHighMatch = matches.find((m) => m.confidence === 'high')
            if (topHighMatch) {
              setRemotePath(topHighMatch.path)
            } else {
              setRemotePath(computedNew)
            }
          }
        } else {
          setRemoteDirs([])
          setMatchedDirs([])
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingDirs(false)
        }
      })
    return () => {
      cancelled = true
    }
  }, [selectedTargetId, initialRemotePath, repo.path, repo.displayName])

  const runProbe = useCallback(
    async (targetId: string, pathVal: string) => {
      const cleanPath = pathVal.trim()
      if (!targetId || !cleanPath.startsWith('/') || cleanPath === '/') {
        setProbe(null)
        return
      }
      setProbing(true)
      try {
        const res = await window.api.ssh.probeProjectCloudGit({
          localPath: repo.path,
          targetId,
          remotePath: cleanPath
        })
        setProbe(res)
        if (res.ok) {
          setDirection(
            !res.localHasFiles && (res.remoteHasFiles || res.remoteIsGit)
              ? 'remote-to-local'
              : 'local-to-remote'
          )
        }
      } finally {
        setProbing(false)
      }
    },
    [repo.path]
  )

  useEffect(() => {
    if (!selectedTargetId) {
      return
    }
    const timer = setTimeout(() => {
      void runProbe(selectedTargetId, remotePath)
    }, 350)
    return () => clearTimeout(timer)
  }, [selectedTargetId, remotePath, runProbe])

  const completeSelectCloudInstance = async (instance: ZgfaCloudEcsInstance): Promise<void> => {
    setPendingUpgradeInst(null)
    const target = await pool.ensureImportedTarget(instance)
    if (!target) {
      toast.error('未能获取该众高云主机的 SSH 密钥')
      return
    }
    setSelectedTargetId(target.id)
    setProbe(null)
  }

  const handleClickCloudInstance = (instance: ZgfaCloudEcsInstance): void => {
    const imported = pool.findImportedTarget(instance)
    if (imported && imported.id === selectedTargetId) {
      setSelectedTargetId('')
      setPendingUpgradeInst(null)
      return
    }
    if (!imported && (!instance.hasManagedKey || instance.loginAuth !== 'key')) {
      setPendingUpgradeInst(instance)
      return
    }
    void completeSelectCloudInstance(instance)
  }

  const handleConfirmBind = async (): Promise<void> => {
    if (!selectedTargetId || !probe?.ok) {
      return
    }
    const branch = probe.localBranch || probe.remoteBranch || 'main'
    setInitializing(true)
    try {
      const res = await window.api.ssh.initProjectCloudGit({
        repoId: repo.id,
        localPath: repo.path,
        targetId: selectedTargetId,
        remotePath: remotePath.trim(),
        branch,
        direction,
        syncMode: 'git'
      })
      if (!res.ok) {
        toast.error(res.message)
        return
      }
      toast.success(res.message || '已关联众高云服务器，AI 助手现已自动打通云端同步')
      if (res.binding) {
        onBound(res.binding)
      }
    } finally {
      setInitializing(false)
    }
  }

  const bothHaveFiles = Boolean(
    probe?.ok &&
      (probe.localHasFiles || probe.localIsGit) &&
      (probe.remoteHasFiles || probe.remoteIsGit)
  )

  return (
    <div className="space-y-4">
      <RepositoryZgfaCloudHostPicker
        pool={pool}
        selectedTargetId={selectedTargetId}
        pendingUpgradeInst={pendingUpgradeInst}
        onClickCloudInstance={handleClickCloudInstance}
        onConfirmUpgrade={(inst) => void completeSelectCloudInstance(inst)}
        onCancelUpgrade={() => setPendingUpgradeInst(null)}
        onToggleCustomTarget={(targetId) => {
          setPendingUpgradeInst(null)
          setSelectedTargetId((prev) => (prev === targetId ? '' : targetId))
          setProbe(null)
        }}
      />

      {selectedTargetId ? (
        <div className="space-y-2.5 border-t border-border pt-3">
          <Label className="text-xs font-medium">2. 选择或输入云端项目目录</Label>
          <Input
            value={remotePath}
            onChange={(e) => setRemotePath(e.target.value)}
            placeholder="/www/wwwroot/my-app"
            className="h-8 text-xs"
          />
          {loadingDirs ? (
            <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <Loader2 className="size-3 animate-spin" />
              正在自动检索服务器已有项目，避免重复部署…
            </div>
          ) : (
            <>
              {matchedDirs.length > 0 ? (
                <div className="space-y-1.5 rounded-md border border-primary/35 bg-primary/5 p-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-medium text-foreground">
                      <Sparkles className="size-3.5 shrink-0 text-primary" />
                      检测到服务器可能已部署过此项目（建议直接关联，避免重复部署）
                    </div>
                    {remotePath.trim() !== defaultNewPath ? (
                      <button
                        type="button"
                        onClick={() => setRemotePath(defaultNewPath)}
                        className="shrink-0 text-[11px] text-muted-foreground underline hover:text-foreground"
                      >
                        改为新建目录
                      </button>
                    ) : null}
                  </div>
                  <div className="space-y-1">
                    {matchedDirs.map((m) => {
                      const active = remotePath.trim() === m.path
                      return (
                        <button
                          key={m.path}
                          type="button"
                          onClick={() => setRemotePath(m.path)}
                          className={`flex w-full items-start justify-between gap-2 rounded-md border px-2.5 py-1.5 text-left transition ${
                            active
                              ? 'border-primary bg-primary/10 text-foreground'
                              : 'border-border bg-background/80 text-muted-foreground hover:border-primary/50 hover:text-foreground'
                          }`}
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center gap-1.5">
                              <code className="truncate font-mono text-[11px] font-medium text-foreground">
                                {m.path}
                              </code>
                              <span
                                className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] ${
                                  m.confidence === 'high'
                                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                    : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                                }`}
                              >
                                {m.confidence === 'high' ? '高度匹配' : '疑似已部署'}
                              </span>
                            </div>
                            <div className="truncate text-[11px] text-muted-foreground">
                              {m.reasons.join(' · ')}
                              {m.domains && m.domains.length > 0
                                ? ` · 域名 ${m.domains.slice(0, 2).join(', ')}`
                                : ''}
                            </div>
                          </div>
                          {active ? (
                            <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-primary" />
                          ) : null}
                        </button>
                      )
                    })}
                  </div>
                </div>
              ) : null}

              {remoteDirs.length > 0 ? (
                <div className="space-y-1">
                  <div className="text-[11px] text-muted-foreground">点击快速选择云端已有目录：</div>
                  <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
                    {remoteDirs.map((dir) => {
                      const active = remotePath.trim() === dir
                      const label = dir.split('/').at(-1) || dir
                      return (
                        <button
                          key={dir}
                          type="button"
                          title={dir}
                          onClick={() => setRemotePath(dir)}
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] transition ${
                            active
                              ? 'border-primary bg-primary/10 text-foreground'
                              : 'border-border bg-muted/40 text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          <FolderOpen className="size-3 shrink-0" />
                          {label}
                        </button>
                      )
                    })}
                  </div>
                </div>
              ) : null}
            </>
          )}

          {probing ? (
            <div className="flex items-center gap-1.5 rounded-md bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" />
              正在自动检测本地与云端目录状态…
            </div>
          ) : probe && !probe.ok ? (
            <div className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
              <span>{probe.message}</span>
            </div>
          ) : probe && probe.ok ? (
            <div className="space-y-2">
              {!probe.gitInstalledRemote ? (
                <div className="flex items-start gap-2 rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-xs text-foreground">
                  <Info className="mt-0.5 size-3.5 shrink-0 text-primary" />
                  <span>
                    检测到该云服务器尚未安装 Git，点击下方按钮时将自动为您在服务器安装 Git 并完成关联。
                  </span>
                </div>
              ) : null}
              <div className="space-y-2 rounded-md border border-border bg-muted/35 p-3 text-xs">
                {bothHaveFiles ? (
                  <>
                    <div className="font-medium text-foreground">
                      本地与云端目录均有文件，请选择首次对齐方向：
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setDirection('local-to-remote')}
                        className={`rounded-md border p-2 text-left transition ${
                          direction === 'local-to-remote'
                            ? 'border-primary bg-primary/10 text-foreground'
                            : 'border-border bg-background text-muted-foreground'
                        }`}
                      >
                        <div className="font-medium text-foreground">以本地代码为准</div>
                        <div className="text-[11px] text-muted-foreground">初始化后推送到云端</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDirection('remote-to-local')}
                        className={`rounded-md border p-2 text-left transition ${
                          direction === 'remote-to-local'
                            ? 'border-primary bg-primary/10 text-foreground'
                            : 'border-border bg-background text-muted-foreground'
                        }`}
                      >
                        <div className="font-medium text-foreground">以云端代码为准</div>
                        <div className="text-[11px] text-muted-foreground">初始化后拉取到本地</div>
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="flex items-start gap-2 text-foreground">
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-500" />
                    <span>
                      {direction === 'remote-to-local'
                        ? '本地为空目录，确认后将自动从云端拉取现有代码到本地并打通 AI 同步（安全无覆盖）。'
                        : '云端目录为空，确认后将自动初始化 Git 并与本机对齐，打通 AI 自动同步（安全无覆盖）。'}
                    </span>
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="flex items-center justify-end gap-2 border-t border-border pt-3">
        <Button type="button" variant="ghost" size="sm" disabled={initializing} onClick={onCancel}>
          取消
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={!selectedTargetId || !probe?.ok || probing || initializing}
          onClick={() => void handleConfirmBind()}
        >
          {initializing ? <Loader2 className="size-3.5 animate-spin" /> : null}
          {initializing
            ? probe?.ok && !probe.gitInstalledRemote
              ? '正在自动安装 Git 并关联…'
              : '正在关联…'
            : direction === 'remote-to-local'
              ? '确认关联并拉取代码'
              : '确认关联'}
        </Button>
      </div>
    </div>
  )
}
