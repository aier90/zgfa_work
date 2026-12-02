import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  Check,
  Cloud,
  ExternalLink,
  KeyRound,
  Loader2,
  RefreshCw,
  Server,
  ShieldCheck
} from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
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

const ZGFA_CLOUD_SERVERS_URL = 'https://yun.zgfa.com/servers'

function formatInstanceStatus(status: string): {
  label: string
  running: boolean
} {
  if (status === 'running') {
    return { label: '运行中', running: true }
  }
  if (status === 'stopped' || status === 'shutoff') {
    return { label: '已关机', running: false }
  }
  if (status === 'creating' || status === 'provisioning' || status === 'starting') {
    return { label: '开通 / 启动中', running: false }
  }
  if (status === 'rebuilding' || status === 'restarting') {
    return { label: '变更中', running: false }
  }
  return { label: status || '未知状态', running: false }
}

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
          {loading
            ? '正在读取众高云服务器列表…'
            : `共发现 ${instances.length} 台众高云服务器`}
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
          sortedInstances.map((instance) => {
            const statusInfo = formatInstanceStatus(instance.status)
            const imported = isInstanceImported(instance, targets)
            const isThisBusy = busyInstanceId === instance.id
            const isConfirming = confirmUpgradeId === instance.id
            const isUserKey = instance.keySource === 'user' && !instance.hasManagedKey
            const isKeyPending = instance.keyStatus === 'pending'
            const canDirectImport =
              !instance.isWindows && instance.hasManagedKey && Boolean(instance.publicIp)
            const canUpgradeToKey =
              !instance.isWindows &&
              !instance.hasManagedKey &&
              !isUserKey &&
              !isKeyPending &&
              statusInfo.running &&
              Boolean(instance.publicIp) &&
              vaultReady

            return (
              <div
                key={instance.id}
                className="rounded-lg border border-border bg-card/60 p-3.5 transition-colors"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-sm font-medium text-foreground">
                        {instance.instanceName || `ECS #${instance.id}`}
                      </span>
                      {instance.regionName ? (
                        <Badge variant="secondary" className="text-2xs">
                          {instance.regionName}
                        </Badge>
                      ) : null}
                      <Badge
                        variant={statusInfo.running ? 'outline' : 'secondary'}
                        className="text-2xs"
                      >
                        {statusInfo.label}
                      </Badge>
                      {instance.isWindows ? (
                        <Badge variant="secondary" className="text-2xs">
                          Windows
                        </Badge>
                      ) : instance.hasManagedKey ? (
                        <Badge variant="outline" className="text-2xs text-emerald-600 dark:text-emerald-400">
                          <KeyRound className="size-3" />
                          托管密钥就绪
                        </Badge>
                      ) : isKeyPending ? (
                        <Badge variant="secondary" className="text-2xs">
                          密钥配置中
                        </Badge>
                      ) : isUserKey ? (
                        <Badge variant="secondary" className="text-2xs">
                          自带公钥
                        </Badge>
                      ) : (
                        <Badge variant="secondary" className="text-2xs">
                          密码登录
                        </Badge>
                      )}
                      {imported ? (
                        <Badge variant="outline" className="text-2xs text-muted-foreground">
                          <Check className="size-3" />
                          已接入
                        </Badge>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <span className="font-mono">
                        {instance.publicIp
                          ? `${instance.loginUser}@${instance.publicIp}:${instance.loginPort}`
                          : '暂无公网 IP'}
                      </span>
                      {instance.flavorCpu > 0 && instance.flavorRam > 0 ? (
                        <span>
                          {instance.flavorCpu}C{instance.flavorRam}G
                          {instance.bandwidth > 0 ? ` · ${instance.bandwidth}M` : ''}
                        </span>
                      ) : null}
                      {instance.imageName ? (
                        <span className="truncate">{instance.imageName}</span>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    {canDirectImport ? (
                      <Button
                        type="button"
                        size="sm"
                        disabled={busy}
                        onClick={() => void handleImportManagedKey(instance)}
                      >
                        {isThisBusy ? (
                          <>
                            <Loader2 className="size-3.5 animate-spin" />
                            接入中…
                          </>
                        ) : (
                          <>
                            <KeyRound className="size-3.5" />
                            {imported ? '重新同步并接入' : '一键密钥接入'}
                          </>
                        )}
                      </Button>
                    ) : canUpgradeToKey ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={() =>
                          setConfirmUpgradeId((prev) => (prev === instance.id ? null : instance.id))
                        }
                      >
                        {isThisBusy ? (
                          <>
                            <Loader2 className="size-3.5 animate-spin" />
                            升级中…
                          </>
                        ) : (
                          <>
                            <ShieldCheck className="size-3.5" />
                            一键升级密钥并接入
                          </>
                        )}
                      </Button>
                    ) : isUserKey && onSwitchToManualSsh ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={onSwitchToManualSsh}
                      >
                        手动选择私钥
                      </Button>
                    ) : null}
                  </div>
                </div>

                {isThisBusy && busyMode === 'upgrade' ? (
                  <div className="mt-3 flex items-center gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                    <Loader2 className="size-3.5 shrink-0 animate-spin" />
                    <span>
                      正在自动切换为 ecsuser 账号 + 1993 端口 + 密钥登录（耗时约 1 分钟），请勿关机或关闭此窗口…
                    </span>
                  </div>
                ) : null}

                {isConfirming && !isThisBusy ? (
                  <div className="mt-3 space-y-2.5 rounded-md border border-border bg-muted/40 p-3 text-xs">
                    <p className="leading-5 text-foreground">
                      确认将「{instance.instanceName || `ECS #${instance.id}`}」一键升级为密钥登录并接入工作台？
                    </p>
                    <p className="leading-5 text-muted-foreground">
                      众高云会自动把 SSH 账号切换为 <span className="font-mono">ecsuser</span>、端口切换为{' '}
                      <span className="font-mono">1993</span> 并关闭密码 SSH 登录（约耗时 1 分钟，期间请勿关机；控制台「远程连接」和重置密码不受影响）。升级成功后将自动保存私钥到本机并添加到工作台。
                    </p>
                    <div className="flex items-center justify-end gap-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={() => setConfirmUpgradeId(null)}
                      >
                        取消
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        onClick={() => void handleUpgradeAndImport(instance)}
                      >
                        确认升级并接入
                      </Button>
                    </div>
                  </div>
                ) : null}

                {instance.isWindows ? (
                  <p className="mt-2 text-2xs text-muted-foreground">
                    Windows 服务器暂不支持 SSH 密钥一键接入。
                  </p>
                ) : isKeyPending ? (
                  <p className="mt-2 text-2xs text-muted-foreground">
                    系统正在为新购实例自动配置密钥登录，请稍候 30 秒后点右上角「刷新」。
                  </p>
                ) : isUserKey ? (
                  <p className="mt-2 text-2xs text-muted-foreground">
                    该主机使用您自带的公钥，私钥保存在您本地电脑，可通过手动添加 SSH 主机并指定私钥接入。
                  </p>
                ) : !instance.hasManagedKey && !statusInfo.running ? (
                  <p className="mt-2 text-2xs text-muted-foreground">
                    请先在众高云控制台开机，状态变为「运行中」后再升级密钥并接入。
                  </p>
                ) : null}
              </div>
            )
          })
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
