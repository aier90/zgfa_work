import { Check, KeyRound, Loader2, ShieldCheck } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import type { ZgfaCloudEcsInstance } from '../../../../shared/remote-runtime/ssh/zgfa-cloud-ecs-types'

function formatInstanceStatus(status: string): { label: string; running: boolean } {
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

type ZgfaCloudHostCardProps = {
  instance: ZgfaCloudEcsInstance
  imported: boolean
  vaultReady: boolean
  busy: boolean
  isThisBusy: boolean
  busyMode: 'import' | 'upgrade' | null
  isConfirming: boolean
  onImportManagedKey: (instance: ZgfaCloudEcsInstance) => void
  onToggleConfirmUpgrade: (instanceId: number) => void
  onCancelConfirmUpgrade: () => void
  onConfirmUpgrade: (instance: ZgfaCloudEcsInstance) => void
  onSwitchToManualSsh?: () => void
}

export function ZgfaCloudHostCard({
  instance,
  imported,
  vaultReady,
  busy,
  isThisBusy,
  busyMode,
  isConfirming,
  onImportManagedKey,
  onToggleConfirmUpgrade,
  onCancelConfirmUpgrade,
  onConfirmUpgrade,
  onSwitchToManualSsh
}: ZgfaCloudHostCardProps): React.JSX.Element {
  const statusInfo = formatInstanceStatus(instance.status)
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
    <div className="rounded-lg border border-border bg-card/60 p-3.5 transition-colors">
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
            <Badge variant={statusInfo.running ? 'outline' : 'secondary'} className="text-2xs">
              {statusInfo.label}
            </Badge>
            {instance.isWindows ? (
              <Badge variant="secondary" className="text-2xs">
                Windows
              </Badge>
            ) : instance.hasManagedKey ? (
              <Badge
                variant="outline"
                className="text-2xs text-emerald-600 dark:text-emerald-400"
              >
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
            {instance.imageName ? <span className="truncate">{instance.imageName}</span> : null}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {canDirectImport ? (
            <Button
              type="button"
              size="sm"
              disabled={busy}
              onClick={() => onImportManagedKey(instance)}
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
              onClick={() => onToggleConfirmUpgrade(instance.id)}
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
            <Button type="button" variant="ghost" size="xs" onClick={onCancelConfirmUpgrade}>
              取消
            </Button>
            <Button type="button" size="xs" onClick={() => onConfirmUpgrade(instance)}>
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
}
