import { useCallback, useEffect, useState } from 'react'
import { Cloud, Loader2, RefreshCw, Server } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { useZgfaCloudHostPool } from '@/components/ssh/use-zgfa-cloud-host-pool'
import type { BotSettingsPage } from '@/components/bots/settings-view/bot-settings-place'
import { SettingsInsetRow } from '@/components/bots/settings-view/BotSettingsRows'
import type { Bot } from '../../../../../shared/bot-types'
import {
  BOT_SSH_PERMISSION_LABELS,
  type BotSshPermissionMode,
  type BotZgfaCloudSshBinding
} from '../../../../../shared/remote-runtime/ssh/zgfa-cloud-ssh-bindings-types'
import type { ZgfaCloudEcsInstance } from '../../../../../shared/remote-runtime/ssh/zgfa-cloud-ecs-types'

const PERMISSION_MODES: readonly BotSshPermissionMode[] = ['readonly', 'standard', 'full']

function permissionHint(mode: BotSshPermissionMode): string {
  switch (mode) {
    case 'readonly':
      return '只能查看日志与运行状态，禁止修改文件或重启服务'
    case 'standard':
      return '看日志自动执行；改配置、删除或重启前先向你确认（推荐）'
    case 'full':
      return '完全信任Bot，允许直接执行运维、改配置与部署上线命令'
  }
}

export function useBotZgfaCloudSshCount(botId: string): string {
  const [count, setCount] = useState(0)
  useEffect(() => {
    let active = true
    void window.api.ssh
      .getBotCloudBindings({ botId })
      .then((list) => {
        if (active) {
          setCount(list.length)
        }
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [botId])
  return count > 0 ? `已开启 ${count} 台` : '未开启'
}

export function BotZgfaCloudSshAccessRow({
  botId,
  open
}: {
  botId: string
  open: (page: BotSettingsPage) => void
}): React.JSX.Element {
  const value = useBotZgfaCloudSshCount(botId)
  return (
    <SettingsInsetRow
      icon={<Server />}
      title="众高云服务器权限"
      value={value}
      page="zgfa-cloud-ssh"
      onOpen={() => open('zgfa-cloud-ssh')}
    />
  )
}

function BotServerSwitchCard({
  icon,
  title,
  subtitle,
  binding,
  busy,
  importing,
  onToggle,
  onPermissionChange
}: {
  icon: React.JSX.Element
  title: string
  subtitle: string
  binding: BotZgfaCloudSshBinding | undefined
  busy: boolean
  importing: boolean
  onToggle: (checked: boolean) => void
  onPermissionChange: (mode: BotSshPermissionMode) => void
}): React.JSX.Element {
  return (
    <div className="space-y-2.5 rounded-lg border border-border bg-card p-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-sm font-medium text-foreground">
            {icon}
            <span className="truncate">{title}</span>
          </div>
          <div className="truncate text-xs text-muted-foreground">{subtitle}</div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {importing ? <Loader2 className="size-3.5 animate-spin text-muted-foreground" /> : null}
          <Switch checked={Boolean(binding)} disabled={busy} onCheckedChange={onToggle} />
        </div>
      </div>
      {binding ? (
        <div className="space-y-1.5 border-t border-border pt-2.5">
          <div className="flex flex-wrap gap-1.5">
            {PERMISSION_MODES.map((mode) => (
              <Button
                key={mode}
                type="button"
                size="sm"
                variant={binding.permission === mode ? 'default' : 'outline'}
                disabled={busy}
                className="h-7 px-2.5 text-xs"
                onClick={() => onPermissionChange(mode)}
              >
                {BOT_SSH_PERMISSION_LABELS[mode]}
              </Button>
            ))}
          </div>
          <p className="text-[11px] leading-4 text-muted-foreground">
            {permissionHint(binding.permission)}
          </p>
        </div>
      ) : null}
    </div>
  )
}

export function BotZgfaCloudSshSection({ bot }: { bot: Bot }): React.JSX.Element {
  const pool = useZgfaCloudHostPool()
  const [bindings, setBindings] = useState<BotZgfaCloudSshBinding[]>([])
  const [pendingUpgradeInst, setPendingUpgradeInst] = useState<ZgfaCloudEcsInstance | null>(null)
  const [saving, setSaving] = useState(false)

  const loadBindings = useCallback(async () => {
    const list = await window.api.ssh.getBotCloudBindings({ botId: bot.id }).catch(() => [])
    setBindings(list)
  }, [bot.id])

  useEffect(() => {
    void loadBindings()
  }, [loadBindings])

  const commitBindings = async (next: BotZgfaCloudSshBinding[], toastMsg: string): Promise<void> => {
    setSaving(true)
    try {
      const saved = await window.api.ssh.setBotCloudBindings({ botId: bot.id, bindings: next })
      setBindings(saved)
      toast.success(toastMsg)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存服务器权限失败')
    } finally {
      setSaving(false)
    }
  }

  const enableTarget = async (targetId: string, label: string): Promise<void> => {
    if (bindings.some((b) => b.targetId === targetId)) {
      return
    }
    const next: BotZgfaCloudSshBinding[] = [
      ...bindings,
      { targetId, permission: 'standard', addedAt: Date.now() }
    ]
    await commitBindings(next, `已允许 ${bot.name} 管理「${label}」`)
  }

  const disableTarget = async (targetId: string, label: string): Promise<void> => {
    const next = bindings.filter((b) => b.targetId !== targetId)
    await commitBindings(next, `已关闭 ${bot.name} 对「${label}」的权限`)
  }

  const completeEnableCloudInstance = async (instance: ZgfaCloudEcsInstance): Promise<void> => {
    setPendingUpgradeInst(null)
    const target = await pool.ensureImportedTarget(instance)
    if (!target) {
      toast.error('未能获取该众高云服务器的 SSH 密钥，请稍后重试')
      return
    }
    await enableTarget(target.id, target.label || instance.instanceName || instance.publicIp)
  }

  const handleToggleCloudInstance = (instance: ZgfaCloudEcsInstance, checked: boolean): void => {
    const imported = pool.findImportedTarget(instance)
    const label = imported?.label || instance.instanceName || instance.publicIp
    if (!checked) {
      setPendingUpgradeInst(null)
      if (imported) {
        void disableTarget(imported.id, label)
      }
      return
    }
    if (!imported && (!instance.hasManagedKey || instance.loginAuth !== 'key')) {
      setPendingUpgradeInst(instance)
      return
    }
    void completeEnableCloudInstance(instance)
  }

  const handlePermissionChange = async (
    targetId: string,
    permission: BotSshPermissionMode
  ): Promise<void> => {
    const next = bindings.map((b) => (b.targetId === targetId ? { ...b, permission } : b))
    await commitBindings(next, `已切换为「${BOT_SSH_PERMISSION_LABELS[permission]}」`)
  }

  const bindingByTargetId = new Map(bindings.map((b) => [b.targetId, b]))
  const customTargets = pool.targets.filter(
    (t) => !pool.cloudInstances.some((inst) => pool.findImportedTarget(inst)?.id === t.id)
  )

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs leading-5 text-muted-foreground">
          默认不开启任何服务器权限。打开哪台机器的开关，{bot.name} 就能帮你运维哪台机器。
        </p>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 shrink-0 px-2 text-xs"
          disabled={pool.loading}
          onClick={() => void pool.refresh()}
        >
          <RefreshCw className={pool.loading ? 'size-3 animate-spin' : 'size-3'} />
          刷新
        </Button>
      </div>

      {pool.cloudError ? <p className="text-xs text-muted-foreground">{pool.cloudError}</p> : null}

      {pendingUpgradeInst ? (
        <div className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
          <div className="font-medium text-foreground">
            为「{pendingUpgradeInst.instanceName || pendingUpgradeInst.publicIp}」开启安全 SSH 密钥
          </div>
          <p className="text-muted-foreground">
            该服务器当前为密码登录。开启密钥模式约需 1 分钟，不影响线上业务运行，完成后即可授权给 Bot。
          </p>
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              onClick={() => void completeEnableCloudInstance(pendingUpgradeInst)}
            >
              确认开启并授权
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setPendingUpgradeInst(null)}
            >
              取消
            </Button>
          </div>
        </div>
      ) : null}

      {!pool.loading && pool.cloudInstances.length === 0 && customTargets.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-3 py-5 text-center text-xs text-muted-foreground">
          暂无可用的众高云 Linux 服务器，请确认已登录众高账号。
        </p>
      ) : (
        <div className="space-y-2">
          {pool.cloudInstances.map((inst) => {
            const imported = pool.findImportedTarget(inst)
            const binding = imported ? bindingByTargetId.get(imported.id) : undefined
            return (
              <BotServerSwitchCard
                key={inst.id}
                icon={<Cloud className="size-3.5 shrink-0 text-muted-foreground" />}
                title={inst.instanceName || `众高云 #${inst.id}`}
                subtitle={`${inst.publicIp || inst.privateIp} · ${inst.regionName || '众高云'}`}
                binding={binding}
                busy={pool.importingId === inst.id || saving}
                importing={pool.importingId === inst.id}
                onToggle={(checked) => handleToggleCloudInstance(inst, checked)}
                onPermissionChange={(mode) =>
                  binding ? void handlePermissionChange(binding.targetId, mode) : undefined
                }
              />
            )
          })}
          {customTargets.map((target) => {
            const binding = bindingByTargetId.get(target.id)
            const label = target.label || target.host
            return (
              <BotServerSwitchCard
                key={target.id}
                icon={<Server className="size-3.5 shrink-0 text-muted-foreground" />}
                title={label}
                subtitle={`${target.username || 'root'}@${target.host}:${target.port || 22}`}
                binding={binding}
                busy={saving}
                importing={false}
                onToggle={(checked) =>
                  checked ? void enableTarget(target.id, label) : void disableTarget(target.id, label)
                }
                onPermissionChange={(mode) =>
                  binding ? void handlePermissionChange(binding.targetId, mode) : undefined
                }
              />
            )
          })}
        </div>
      )}
    </div>
  )
}
