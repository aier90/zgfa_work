import { useState } from 'react'
import { Check, Cloud, GitBranch, Loader2, RefreshCw, SearchCheck, Server } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useZgfaCloudHostPool } from '@/components/ssh/use-zgfa-cloud-host-pool'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { ZgfaCloudEcsInstance } from '../../../../../shared/remote-runtime/ssh/zgfa-cloud-ecs-types'
import type {
  ProjectCloudGitInitDirection,
  ProjectCloudGitProbeResult,
  ProjectZgfaCloudBinding
} from '../../../../../shared/remote-runtime/ssh/zgfa-cloud-ssh-bindings-types'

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
  onBound
}: {
  repo: Repo
  onBound: (binding: ProjectZgfaCloudBinding) => void
}): React.JSX.Element {
  const pool = useZgfaCloudHostPool()
  const [selectedTargetId, setSelectedTargetId] = useState<string>('')
  const [remotePath, setRemotePath] = useState<string>(
    `/www/wwwroot/${sanitizeRemoteSlug(repo.displayName)}`
  )
  const [branch, setBranch] = useState<string>('main')
  const [probing, setProbing] = useState(false)
  const [probe, setProbe] = useState<ProjectCloudGitProbeResult | null>(null)
  const [initializing, setInitializing] = useState(false)

  const handleSelectCloudInstance = async (instance: ZgfaCloudEcsInstance): Promise<void> => {
    const target = await pool.ensureImportedTarget(instance)
    if (!target) {
      toast.error('未能获取该众高云主机的 SSH 密钥')
      return
    }
    setSelectedTargetId(target.id)
    setProbe(null)
    toast.success(`已选定众高云主机「${target.label || instance.instanceName}」`)
  }

  const handleProbe = async (): Promise<void> => {
    if (!selectedTargetId) {
      toast.error('请先选择一台众高云主机')
      return
    }
    setProbing(true)
    setProbe(null)
    try {
      const res = await window.api.ssh.probeProjectCloudGit({
        localPath: repo.path,
        targetId: selectedTargetId,
        remotePath: remotePath.trim()
      })
      setProbe(res)
      if (res.ok) {
        if (res.localBranch) {
          setBranch(res.localBranch)
        } else if (res.remoteBranch) {
          setBranch(res.remoteBranch)
        }
      } else {
        toast.error(res.message)
      }
    } finally {
      setProbing(false)
    }
  }

  const handleInit = async (direction: ProjectCloudGitInitDirection): Promise<void> => {
    if (!selectedTargetId) {
      return
    }
    setInitializing(true)
    try {
      const res = await window.api.ssh.initProjectCloudGit({
        repoId: repo.id,
        localPath: repo.path,
        targetId: selectedTargetId,
        remotePath: remotePath.trim(),
        branch: branch.trim() || 'main',
        direction,
        syncMode: 'git'
      })
      if (!res.ok) {
        toast.error(res.message)
        return
      }
      toast.success(res.message)
      if (res.binding) {
        onBound(res.binding)
      }
    } finally {
      setInitializing(false)
    }
  }

  const customTargets = pool.targets.filter(
    (t) => !pool.cloudInstances.some((inst) => pool.findImportedTarget(inst)?.id === t.id)
  )

  return (
    <div className="space-y-4 rounded-lg border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="space-y-0.5">
          <div className="text-sm font-medium text-foreground">绑定众高云主机并启用 Git 直连同步</div>
          <p className="text-xs text-muted-foreground">
            项目默认保存在本机，通过 SSH 密钥直连众高云并强制使用 Git 保证本地与云端代码一致。
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={pool.loading}
          onClick={() => void pool.refresh()}
        >
          <RefreshCw className={pool.loading ? 'size-3.5 animate-spin' : 'size-3.5'} />
          刷新
        </Button>
      </div>

      <div className="space-y-2">
        <Label className="text-xs">1. 选择众高云主机（免手填 IP 与私钥）</Label>
        {pool.cloudError ? (
          <p className="text-xs text-muted-foreground">{pool.cloudError}</p>
        ) : null}
        <div className="space-y-1.5">
          {pool.cloudInstances.map((inst) => {
            const imported = pool.findImportedTarget(inst)
            const active = Boolean(imported && imported.id === selectedTargetId)
            const busy = pool.importingId === inst.id
            return (
              <button
                key={inst.id}
                type="button"
                disabled={busy}
                onClick={() => void handleSelectCloudInstance(inst)}
                className={`flex w-full items-center justify-between rounded-md border px-3 py-2 text-left text-xs transition ${
                  active
                    ? 'border-primary bg-primary/10 text-foreground'
                    : 'border-border bg-background hover:bg-muted/50'
                }`}
              >
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 font-medium">
                    <Cloud className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="truncate">{inst.instanceName || `众高云 #${inst.id}`}</span>
                  </span>
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {inst.publicIp || inst.privateIp} · {inst.regionName || '众高云'} ·{' '}
                    {inst.loginAuth === 'key' ? 'SSH 密钥' : '点击自动升级密钥'}
                  </span>
                </span>
                {busy ? (
                  <Loader2 className="size-3.5 shrink-0 animate-spin" />
                ) : active ? (
                  <Check className="size-4 shrink-0 text-primary" />
                ) : null}
              </button>
            )
          })}
          {customTargets.map((target) => {
            const active = target.id === selectedTargetId
            return (
              <button
                key={target.id}
                type="button"
                onClick={() => {
                  setSelectedTargetId(target.id)
                  setProbe(null)
                }}
                className={`flex w-full items-center justify-between rounded-md border px-3 py-2 text-left text-xs transition ${
                  active
                    ? 'border-primary bg-primary/10 text-foreground'
                    : 'border-border bg-background hover:bg-muted/50'
                }`}
              >
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 font-medium">
                    <Server className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="truncate">{target.label || target.host}</span>
                  </span>
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {target.username || 'root'}@{target.host}:{target.port || 22}
                  </span>
                </span>
                {active ? <Check className="size-4 shrink-0 text-primary" /> : null}
              </button>
            )
          })}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_120px]">
        <div className="space-y-1">
          <Label className="text-xs">2. 云端项目目录（绝对路径）</Label>
          <Input
            value={remotePath}
            onChange={(e) => {
              setRemotePath(e.target.value)
              setProbe(null)
            }}
            placeholder="/www/wwwroot/my-app"
            className="h-8 text-xs"
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">同步分支</Label>
          <Input
            value={branch}
            onChange={(e) => setBranch(e.target.value)}
            placeholder="main"
            className="h-8 text-xs"
          />
        </div>
      </div>

      <div className="flex items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!selectedTargetId || !remotePath.trim() || probing}
          onClick={() => void handleProbe()}
        >
          {probing ? <Loader2 className="size-3.5 animate-spin" /> : <SearchCheck className="size-3.5" />}
          检测本地与云端 Git 状态
        </Button>
      </div>

      {probe && probe.ok ? (
        <div className="space-y-3 rounded-md border border-border bg-muted/35 p-3 text-xs">
          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <div className="font-medium text-foreground">本地目录</div>
              <div className="text-muted-foreground">
                {probe.localIsGit
                  ? `已是 Git 仓库（分支 ${probe.localBranch || '未提交'}，未提交 ${probe.localDirtyCount} 项）`
                  : probe.localHasFiles
                    ? '非 Git 文件夹（已有代码文件，将引导一键 git init）'
                    : '空文件夹（非 Git）'}
              </div>
            </div>
            <div>
              <div className="font-medium text-foreground">云端目录</div>
              <div className="text-muted-foreground">
                {!probe.gitInstalledRemote
                  ? '云端尚未安装 git，请先在服务器安装 git'
                  : probe.remoteIsGit
                    ? `已是 Git 仓库（分支 ${probe.remoteBranch || '未提交'}，未提交 ${probe.remoteDirtyCount} 项）`
                    : probe.remoteHasFiles
                      ? '已有代码文件（非 Git，将引导一键初始化并建仓）'
                      : '目录为空或尚未创建（将自动初始化 Git）'}
              </div>
            </div>
          </div>

          {probe.gitInstalledRemote ? (
            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                type="button"
                size="sm"
                disabled={initializing}
                onClick={() => void handleInit('local-to-remote')}
              >
                {initializing ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <GitBranch className="size-3.5" />
                )}
                以本地为主：一键初始化 Git 并推到云端
              </Button>
              {probe.remoteHasFiles || probe.remoteIsGit ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={initializing}
                  onClick={() => void handleInit('remote-to-local')}
                >
                  以云端为主：一键初始化 Git 并拉回本地
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
