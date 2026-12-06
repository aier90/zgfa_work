import { Check, Cloud, Loader2, RefreshCw, Server } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import type { ZgfaCloudHostPoolState } from '@/components/ssh/use-zgfa-cloud-host-pool'
import type { ZgfaCloudEcsInstance } from '../../../../../shared/remote-runtime/ssh/zgfa-cloud-ecs-types'

export function RepositoryZgfaCloudHostPicker({
  pool,
  selectedTargetId,
  pendingUpgradeInst,
  onClickCloudInstance,
  onConfirmUpgrade,
  onCancelUpgrade,
  onToggleCustomTarget
}: {
  pool: ZgfaCloudHostPoolState
  selectedTargetId: string
  pendingUpgradeInst: ZgfaCloudEcsInstance | null
  onClickCloudInstance: (inst: ZgfaCloudEcsInstance) => void
  onConfirmUpgrade: (inst: ZgfaCloudEcsInstance) => void
  onCancelUpgrade: () => void
  onToggleCustomTarget: (targetId: string) => void
}): React.JSX.Element {
  const customTargets = pool.targets.filter(
    (t) => !pool.cloudInstances.some((inst) => pool.findImportedTarget(inst)?.id === t.id)
  )

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Label className="text-xs font-medium">1. 选择众高云服务器（再次点击可取消）</Label>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs"
          disabled={pool.loading}
          onClick={() => void pool.refresh()}
        >
          <RefreshCw className={pool.loading ? 'size-3 animate-spin' : 'size-3'} />
          刷新
        </Button>
      </div>
      {pool.cloudError ? <p className="text-xs text-muted-foreground">{pool.cloudError}</p> : null}
      <div className="max-h-44 space-y-1.5 overflow-y-auto pr-0.5">
        {pool.cloudInstances.map((inst) => {
          const imported = pool.findImportedTarget(inst)
          const active = Boolean(imported && imported.id === selectedTargetId)
          const busy = pool.importingId === inst.id
          return (
            <button
              key={inst.id}
              type="button"
              disabled={busy}
              onClick={() => onClickCloudInstance(inst)}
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
                  {inst.loginAuth === 'key' ? '已就绪' : '首次需开启密钥'}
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
              onClick={() => onToggleCustomTarget(target.id)}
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
        {!pool.loading && pool.cloudInstances.length === 0 && customTargets.length === 0 ? (
          <p className="rounded-md border border-dashed border-border p-3 text-center text-xs text-muted-foreground">
            暂无可用的众高云 Linux 服务器，请确认已登录众高账号。
          </p>
        ) : null}
      </div>

      {pendingUpgradeInst ? (
        <div className="space-y-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
          <div className="font-medium text-foreground">
            开启安全 SSH 密钥模式（{pendingUpgradeInst.instanceName || pendingUpgradeInst.publicIp}）
          </div>
          <p className="text-muted-foreground">
            该服务器当前为密码登录。开启密钥模式约需 1 分钟，不影响线上业务运行，完成后即可免密关联。
          </p>
          <div className="flex gap-2">
            <Button type="button" size="sm" onClick={() => onConfirmUpgrade(pendingUpgradeInst)}>
              确认开启并选择
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={onCancelUpgrade}>
              取消
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
