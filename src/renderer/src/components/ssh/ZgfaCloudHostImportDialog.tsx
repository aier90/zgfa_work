import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertCircle, Cloud, ExternalLink, Loader2, RefreshCw, Server } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'
import { useMountedRef } from '@/hooks/useMountedRef'
import { useAppStore } from '@/store/index'
import type { SshTarget } from '../../../../shared/remote-runtime/ssh/ssh-types'
import type { ZgfaCloudEcsInstance } from '../../../../shared/remote-runtime/ssh/zgfa-cloud-ecs-types'
import { ZgfaCloudHostCard } from './ZgfaCloudHostCard'

const ZGFA_CLOUD_SERVERS_URL = 'https://yun.zgfa.com/servers'

function isInstanceImported(instance: ZgfaCloudEcsInstance, targets: readonly SshTarget[]): boolean {
  const keySuffix = `ecs-${instance.id}.pem`
  return targets.some((target) => {
    if (target.identityFile && target.identityFile.replace(/\\/g, '/').endsWith(`/${keySuffix}`)) {
      return true
    }
    return (
      Boolean(instance.publicIp) &&
      target.host === instance.publicIp &&
      target.port === instance.loginPort &&
      target.username === instance.loginUser
    )
  })
}

export type ZgfaCloudHostImportBodyProps = {
  existingTargets?: readonly SshTarget[]
  onBusyChange?: (busy: boolean) => void
  onImported?: (target: SshTarget) => void
  onSwitchToManualSsh?: () => void
  onClose: () => void
}

export function ZgfaCloudHostImportBody({
  existingTargets,
  onBusyChange,
  onImported,
  onSwitchToManualSsh,
  onClose
}: ZgfaCloudHostImportBodyProps): React.JSX.Element {
  const mountedRef = useMountedRef()
  const [instances, setInstances] = useState<ZgfaCloudEcsInstance[]>([])
  const [vaultReady, setVaultReady] = useState(true)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [loadedTargets, setLoadedTargets] = useState<SshTarget[]>([])
  const [busyInstanceId, setBusyInstanceId] = useState<number | null>(null)
  const [busyMode, setBusyMode] = useState<'import' | 'upgrade' | null>(null)
  const [confirmUpgradeId, setConfirmUpgradeId] = useState<number | null>(null)

  const setSshTargetsMetadata = useAppStore((s) => s.setSshTargetsMetadata)
  const recordSshRepoReadoptions = useAppStore((s) => s.recordSshRepoReadoptions)
  const recordFeatureInteraction = useAppStore((s) => s.recordFeatureInteraction)

  const targets = existingTargets ?? loadedTargets
  const busy = busyInstanceId !== null

  useEffect(() => {
    onBusyChange?.(busy)
  }, [busy, onBusyChange])

  const loadCloudHosts = useCallback(async () => {
    setLoading(true)
    setError(null)
    const [cloudRes, currentTargets] = await Promise.all([
      window.api.ssh.listZgfaCloudHosts(),
      existingTargets ? Promise.resolve(null) : window.api.ssh.listTargets().catch(() => [])
    ])
    if (!mountedRef.current) {
      return
    }
    if (currentTargets) {
      setLoadedTargets(currentTargets)
    }
    setLoading(false)
    if (!cloudRes.ok) {
      setError(cloudRes.message)
      return
    }
    setVaultReady(cloudRes.vaultReady)
    setInstances(cloudRes.instances)
  }, [existingTargets, mountedRef])

  useEffect(() => {
    void loadCloudHosts()
  }, [loadCloudHosts])

  const sortedInstances = useMemo(() => {
    return [...instances].sort((a, b) => {
      const aScore = a.isWindows ? 3 : a.hasManagedKey ? 0 : a.status === 'running' ? 1 : 2
      const bScore = b.isWindows ? 3 : b.hasManagedKey ? 0 : b.status === 'running' ? 1 : 2
      return aScore - bScore || b.id - a.id
    })
  }, [instances])

  const finishImport = async (
    result: Awaited<ReturnType<typeof window.api.ssh.importZgfaCloudHost>>
  ): Promise<void> => {
    if (!result.ok) {
      toast.error(result.message)
      return
    }
    recordSshRepoReadoptions(result.repoReadoptions)
    const refreshed = await window.api.ssh.listTargets().catch(() => null)
    if (refreshed) {
      setSshTargetsMetadata(refreshed)
      if (!existingTargets && mountedRef.current) {
        setLoadedTargets(refreshed)
      }
    }
    recordFeatureInteraction('ssh')
    toast.success(
      result.upgradedToKey
        ? `已升级为密钥登录并接入「${result.target.label}」`
        : result.updatedExisting
          ? `已更新众高云主机「${result.target.label}」的密钥配置`
          : `已一键接入众高云主机「${result.target.label}」`
    )
    onImported?.(result.target)
    onClose()
  }

  const handleImportManagedKey = async (instance: ZgfaCloudEcsInstance): Promise<void> => {
    if (busy) {
      return
    }
    setConfirmUpgradeId(null)
    setBusyInstanceId(instance.id)
    setBusyMode('import')
    try {
      const result = await window.api.ssh.importZgfaCloudHost({ instanceId: instance.id })
      if (mountedRef.current) {
        await finishImport(result)
      }
    } finally {
      if (mountedRef.current) {
        setBusyInstanceId(null)
        setBusyMode(null)
      }
    }
  }

  const handleUpgradeAndImport = async (instance: ZgfaCloudEcsInstance): Promise<void> => {
    if (busy) {
      return
    }
    setConfirmUpgradeId(null)
    setBusyInstanceId(instance.id)
    setBusyMode('upgrade')
    try {
      const result = await window.api.ssh.upgradeAndImportZgfaCloudHost({
        instanceId: instance.id
      })
      if (mountedRef.current) {
        await finishImport(result)
      }
    } finally {
      if (mountedRef.current) {
        setBusyInstanceId(null)
        setBusyMode(null)
      }
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <Cloud className="size-4 text-muted-foreground" />
          从众高云添加 SSH 主机
        </DialogTitle>
        <DialogDescription>
          自动拉取当前众高账号下的 Linux 云服务器，默认使用托管密钥（ecsuser · 1993 端口）免密接入。
        </DialogDescription>
      </DialogHeader>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">
          {loading ? '正在读取众高云服务器列表…' : `共发现 ${instances.length} 台众高云服务器`}
        </span>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => openAppHttpLink(ZGFA_CLOUD_SERVERS_URL, { destination: 'system' })}
          >
            打开众高云控制台
            <ExternalLink className="size-3" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={loading || busy}
            onClick={() => void loadCloudHosts()}
          >
            <RefreshCw className={loading ? 'size-3 animate-spin' : 'size-3'} />
            刷新
          </Button>
        </div>
      </div>

      {!vaultReady && !loading && !error ? (
        <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
          <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
          <span>众高云密钥保险库尚未就绪，请联系管理员检查服务端密钥配置后再尝试一键密钥接入。</span>
        </div>
      ) : null}

      <div className="scrollbar-sleek min-h-[180px] flex-1 space-y-2.5 overflow-y-auto pr-1">
        {loading ? (
          <div className="flex h-44 flex-col items-center justify-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="size-5 animate-spin" />
            <span>正在连接众高云同步服务器状态…</span>
          </div>
        ) : error ? (
          <div className="flex h-44 flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border p-4 text-center">
            <AlertCircle className="size-5 text-destructive" />
            <p className="max-w-sm text-xs text-muted-foreground">{error}</p>
            <Button type="button" variant="outline" size="sm" onClick={() => void loadCloudHosts()}>
              <RefreshCw className="size-3.5" />
              重新加载
            </Button>
          </div>
        ) : sortedInstances.length === 0 ? (
          <div className="flex h-44 flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border p-4 text-center">
            <Server className="size-5 text-muted-foreground" />
            <div className="space-y-1">
              <p className="text-sm font-medium text-foreground">当前众高账号下暂无云服务器</p>
              <p className="text-xs text-muted-foreground">
                前往众高云购买 Linux ECS 主机（默认支持密钥登录），开通后点击刷新即可一键接入。
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => openAppHttpLink(ZGFA_CLOUD_SERVERS_URL, { destination: 'system' })}
            >
              前往众高云管理 / 选购
              <ExternalLink className="size-3.5" />
            </Button>
          </div>
        ) : (
          sortedInstances.map((instance) => (
            <ZgfaCloudHostCard
              key={instance.id}
              instance={instance}
              imported={isInstanceImported(instance, targets)}
              vaultReady={vaultReady}
              busy={busy}
              isThisBusy={busyInstanceId === instance.id}
              busyMode={busyMode}
              isConfirming={confirmUpgradeId === instance.id}
              onImportManagedKey={(item) => void handleImportManagedKey(item)}
              onToggleConfirmUpgrade={(id) =>
                setConfirmUpgradeId((prev) => (prev === id ? null : id))
              }
              onCancelConfirmUpgrade={() => setConfirmUpgradeId(null)}
              onConfirmUpgrade={(item) => void handleUpgradeAndImport(item)}
              onSwitchToManualSsh={onSwitchToManualSsh}
            />
          ))
        )}
      </div>

      <DialogFooter className="flex-row items-center justify-between gap-2 sm:justify-between">
        {onSwitchToManualSsh ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={onSwitchToManualSsh}
          >
            改用手动添加 SSH 主机
          </Button>
        ) : (
          <span className="text-2xs text-muted-foreground">
            私钥将加密权限保存至本机 ~/.ssh/zgfa/
          </span>
        )}
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onClose}>
          关闭
        </Button>
      </DialogFooter>
    </div>
  )
}

export function ZgfaCloudHostImportDialog({
  open,
  onOpenChange,
  existingTargets,
  onImported,
  onSwitchToManualSsh
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  existingTargets?: readonly SshTarget[]
  onImported?: (target: SshTarget) => void
  onSwitchToManualSsh?: () => void
}): React.JSX.Element {
  const [busy, setBusy] = useState(false)

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && busy) {
          return
        }
        onOpenChange(nextOpen)
      }}
    >
      <DialogContent className="flex max-h-[min(90vh,620px)] flex-col gap-0 overflow-hidden sm:max-w-2xl">
        {open ? (
          <ZgfaCloudHostImportBody
            existingTargets={existingTargets}
            onBusyChange={setBusy}
            onImported={onImported}
            onSwitchToManualSsh={onSwitchToManualSsh}
            onClose={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
