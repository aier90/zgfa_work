import { useCallback, useEffect, useState } from 'react'
import { Server, Check, Cloud, KeyRound, Loader2, RefreshCw, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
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
      return '仅允许查日志、看状态等只读排查，禁止写操作与重启'
    case 'standard':
      return '只读排查自动执行，删除/改配置/重启等高危操作先向你确认'
    case 'full':
      return '完全信任Bot，允许直接执行运维、配置修改与部署命令'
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
  return count > 0 ? `已绑定 ${count} 台` : '未绑定'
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
      title="众高云主机 SSH"
      value={value}
      page="zgfa-cloud-ssh"
      onOpen={() => open('zgfa-cloud-ssh')}
    />
  )
}

export function BotZgfaCloudSshSection({ bot }: { bot: Bot }): React.JSX.Element {
  const pool = useZgfaCloudHostPool()
  const [bindings, setBindings] = useState<BotZgfaCloudSshBinding[]>([])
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
      toast.error(err instanceof Error ? err.message : '保存众高云主机绑定失败')
    } finally {
      setSaving(false)
    }
  }

  const bindTargetId = async (targetId: string, label: string): Promise<void> => {
    if (bindings.some((b) => b.targetId === targetId)) {
      return
    }
    const next: BotZgfaCloudSshBinding[] = [
      ...bindings,
      { targetId, permission: 'standard', addedAt: Date.now() }
    ]
    await commitBindings(next, `已为 ${bot.name} 授权主机「${label}」`)
  }

  const handleBindCloudInstance = async (instance: ZgfaCloudEcsInstance): Promise<void> => {
    const target = await pool.ensureImportedTarget(instance)
    if (!target) {
      toast.error('未能导入该众高云主机的 SSH 密钥，请查看提示后重试')
      return
    }
    await bindTargetId(target.id, target.label || instance.instanceName || instance.publicIp)
  }

  const handlePermissionChange = async (
    targetId: string,
    permission: BotSshPermissionMode
  ): Promise<void> => {
    const next = bindings.map((b) => (b.targetId === targetId ? { ...b, permission } : b))
    await commitBindings(next, `已更新权限为「${BOT_SSH_PERMISSION_LABELS[permission]}」`)
  }

  const handleUnbind = async (targetId: string): Promise<void> => {
    const next = bindings.filter((b) => b.targetId !== targetId)
    await commitBindings(next, '已解除主机 SSH 授权')
  }

  const boundIds = new Set(bindings.map((b) => b.targetId))
  const unboundCustomTargets = pool.targets.filter(
    (t) => !boundIds.has(t.id) && !pool.cloudInstances.some((inst) => pool.findImportedTarget(inst)?.id === t.id)
  )

  return (
    <div className="space-y-5">
      <div className="rounded-lg border border-border bg-muted/30 p-3 text-xs leading-5 text-muted-foreground">
        Bot 默认运行在本机且<strong className="text-foreground">没有任何服务器权限</strong>。仅在此处勾选关联众高云主机（或自定义 SSH 密钥主机）后，该 Bot 才会获得对应主机的 SSH 运维能力。
      </div>

      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-semibold text-foreground">
            已授权主机（{bindings.length}）
          </h4>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={pool.loading}
            onClick={() => void pool.refresh()}
          >
            <RefreshCw className={pool.loading ? 'size-3.5 animate-spin' : 'size-3.5'} />
            刷新列表
          </Button>
        </div>

        {bindings.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
            尚未绑定任何主机，可在下方一键勾选众高云服务器。
          </p>
        ) : (
          <div className="space-y-2">
            {bindings.map((binding) => {
              const target = pool.targets.find((t) => t.id === binding.targetId)
              const title = target?.label || target?.host || binding.targetId
              const subtitle = target
                ? `${target.username || 'root'}@${target.host}:${target.port || 22}`
                : '主机配置未找到'
              return (
                <div
                  key={binding.targetId}
                  className="space-y-2.5 rounded-lg border border-border bg-card p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                        <KeyRound className="size-3.5 shrink-0 text-muted-foreground" />
                        <span className="truncate">{title}</span>
                      </div>
                      <div className="truncate text-xs text-muted-foreground">{subtitle}</div>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      disabled={saving}
                      aria-label="解除授权"
                      onClick={() => void handleUnbind(binding.targetId)}
                    >
                      <Trash2 className="size-3.5 text-destructive" />
                    </Button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {PERMISSION_MODES.map((mode) => (
                      <Button
                        key={mode}
                        type="button"
                        size="sm"
                        variant={binding.permission === mode ? 'default' : 'outline'}
                        disabled={saving}
                        className="h-7 px-2.5 text-xs"
                        onClick={() => void handlePermissionChange(binding.targetId, mode)}
                      >
                        {BOT_SSH_PERMISSION_LABELS[mode]}
                      </Button>
                    ))}
                  </div>
                  <p className="text-[11px] leading-4 text-muted-foreground">
                    {permissionHint(binding.permission)}
                  </p>
                </div>
              )
            })}
          </div>
        )}
      </section>

      <section className="space-y-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <Cloud className="size-3.5 text-muted-foreground" />
          <span>一键关联众高云主机</span>
        </div>
        {pool.cloudError ? (
          <p className="text-xs text-muted-foreground">{pool.cloudError}</p>
        ) : pool.cloudInstances.length === 0 && !pool.loading ? (
          <p className="text-xs text-muted-foreground">当前众高账号下暂无可关联的 Linux 云主机。</p>
        ) : (
          <div className="space-y-1.5">
            {pool.cloudInstances.map((inst) => {
              const imported = pool.findImportedTarget(inst)
              const isBound = Boolean(imported && boundIds.has(imported.id))
              const busy = pool.importingId === inst.id || saving
              return (
                <div
                  key={inst.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium text-foreground">
                      {inst.instanceName || `众高云 #${inst.id}`}
                    </div>
                    <div className="truncate text-[11px] text-muted-foreground">
                      {inst.publicIp || inst.privateIp} · {inst.regionName || '众高云'} ·{' '}
                      {inst.loginAuth === 'key' ? 'SSH 密钥' : '自动升级为密钥'}
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant={isBound ? 'secondary' : 'outline'}
                    disabled={isBound || busy}
                    className="h-7 shrink-0 px-2.5 text-xs"
                    onClick={() => void handleBindCloudInstance(inst)}
                  >
                    {busy ? (
                      <Loader2 className="size-3 animate-spin" />
                    ) : isBound ? (
                      <>
                        <Check className="size-3" />
                        已绑定
                      </>
                    ) : (
                      '一键绑定'
                    )}
                  </Button>
                </div>
              )
            })}
          </div>
        )}
      </section>

      {unboundCustomTargets.length > 0 ? (
        <section className="space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <Server className="size-3.5 text-muted-foreground" />
            <span>本机已保存的其他 SSH 密钥主机</span>
          </div>
          <div className="space-y-1.5">
            {unboundCustomTargets.map((target) => (
              <div
                key={target.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-medium text-foreground">
                    {target.label || target.host}
                  </div>
                  <div className="truncate text-[11px] text-muted-foreground">
                    {target.username || 'root'}@{target.host}:{target.port || 22}
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={saving}
                  className="h-7 shrink-0 px-2.5 text-xs"
                  onClick={() => void bindTargetId(target.id, target.label || target.host)}
                >
                  绑定
                </Button>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  )
}
