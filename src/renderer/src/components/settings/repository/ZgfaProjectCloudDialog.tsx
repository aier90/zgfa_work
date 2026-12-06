import { useEffect, useState } from 'react'
import { Cloud, Loader2, Sparkles, Unlink, Zap } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Switch } from '@/components/ui/switch'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { SshTarget } from '../../../../../shared/remote-runtime/ssh/ssh-types'
import { RepositoryZgfaCloudSetupCard } from './RepositoryZgfaCloudSetupCard'
import {
  closeZgfaProjectCloudDialog,
  setZgfaProjectCloudBindingCached,
  useZgfaProjectCloudBinding,
  useZgfaProjectCloudDialogRepo
} from './zgfa-project-cloud-dialog-store'

function ZgfaProjectCloudDialogBody({ repo }: { repo: Repo }): React.JSX.Element {
  const binding = useZgfaProjectCloudBinding(repo.id)
  const [target, setTarget] = useState<SshTarget | null>(null)
  const [editing, setEditing] = useState(false)
  const [confirmUnbind, setConfirmUnbind] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    if (!binding) {
      setTarget(null)
      return
    }
    let active = true
    void window.api.ssh
      .listTargets()
      .then((list) => {
        if (active) {
          setTarget(list.find((item) => item.id === binding.targetId) ?? null)
        }
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [binding])

  const handleToggleLive = async (enabled: boolean): Promise<void> => {
    setBusy('mode')
    try {
      const saved = await window.api.ssh.setProjectCloudSyncMode({
        repoId: repo.id,
        syncMode: enabled ? 'live' : 'git'
      })
      if (saved) {
        setZgfaProjectCloudBindingCached(repo.id, saved)
        toast.success(enabled ? '已开启测试项目实时文件同步' : '已关闭实时文件同步（保持 Git 同步）')
      }
    } finally {
      setBusy(null)
    }
  }

  const handleUnbind = async (): Promise<void> => {
    setBusy('unbind')
    try {
      await window.api.ssh.removeProjectCloudBinding({ repoId: repo.id })
      setZgfaProjectCloudBindingCached(repo.id, null)
      setConfirmUnbind(false)
      toast.success('已解除该项目的众高云服务器关联')
      closeZgfaProjectCloudDialog()
    } finally {
      setBusy(null)
    }
  }

  if (!binding || editing) {
    return (
      <RepositoryZgfaCloudSetupCard
        repo={repo}
        initialTargetId={editing && binding ? binding.targetId : ''}
        initialRemotePath={editing && binding ? binding.remotePath : ''}
        onBound={(next) => {
          setZgfaProjectCloudBindingCached(repo.id, next)
          setEditing(false)
        }}
        onCancel={() => {
          if (editing && binding) {
            setEditing(false)
          } else {
            closeZgfaProjectCloudDialog()
          }
        }}
      />
    )
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2 text-sm font-medium text-foreground">
            <Cloud className="size-4 shrink-0 text-primary" />
            <span className="truncate">{target?.label || target?.host || binding.targetId}</span>
          </div>
          <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
            分支 {binding.branch}
          </span>
        </div>
        <div className="truncate text-xs text-muted-foreground">
          {target ? `${target.username || 'root'}@${target.host}:${target.port || 22}` : '众高云服务器'}{' '}
          → {binding.remotePath}
        </div>
      </div>

      <div className="flex items-start gap-2 rounded-lg border border-primary/25 bg-primary/5 p-3 text-xs text-foreground">
        <Sparkles className="mt-0.5 size-4 shrink-0 text-primary" />
        <div className="space-y-0.5">
          <div className="font-medium">已为本项目的 AI 助手打通免密 Git + SSH</div>
          <p className="text-muted-foreground">
            无需手动推送或拉取，直接在对话中告诉 AI「推到云端」「拉取最新代码」或「部署上线」即可自动完成。
          </p>
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
            <Zap className="size-3.5 text-muted-foreground" />
            <span>测试项目实时文件同步</span>
          </div>
          <p className="text-[11px] text-muted-foreground">
            仅建议测试环境开启；本机保存文件后自动增量同步，永久保护 .git 与 .env。
          </p>
        </div>
        <Switch
          checked={binding.syncMode === 'live'}
          disabled={busy !== null}
          onCheckedChange={(checked) => void handleToggleLive(checked)}
        />
      </div>

      {confirmUnbind ? (
        <div className="space-y-2 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-xs">
          <div className="font-medium text-destructive">确认解除关联？</div>
          <p className="text-muted-foreground">
            仅解除工作台的云端同步关联，不会删除你本机或云服务器上的任何代码文件。
          </p>
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              variant="destructive"
              disabled={busy !== null}
              onClick={() => void handleUnbind()}
            >
              {busy === 'unbind' ? <Loader2 className="size-3.5 animate-spin" /> : null}
              确认解除
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy !== null}
              onClick={() => setConfirmUnbind(false)}
            >
              取消
            </Button>
          </div>
        </div>
      ) : null}

      <div className="flex items-center justify-between border-t border-border pt-3">
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy !== null}
            onClick={() => setEditing(true)}
          >
            更换主机 / 目录
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-destructive hover:text-destructive"
            disabled={busy !== null}
            onClick={() => setConfirmUnbind(true)}
          >
            <Unlink className="size-3.5" />
            解除关联
          </Button>
        </div>
        <Button type="button" size="sm" onClick={closeZgfaProjectCloudDialog}>
          完成
        </Button>
      </div>
    </div>
  )
}

export function ZgfaProjectCloudDialogHost(): React.JSX.Element | null {
  const repo = useZgfaProjectCloudDialogRepo()
  if (!repo) {
    return null
  }
  return (
    <Dialog open onOpenChange={(open) => (!open ? closeZgfaProjectCloudDialog() : undefined)}>
      <DialogContent className="sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>关联众高云服务器 · {repo.displayName}</DialogTitle>
          <DialogDescription>
            关联后本机与云端默认通过 Git 保持一致，推送与拉取全部交给 AI 助手自动完成。
          </DialogDescription>
        </DialogHeader>
        <ZgfaProjectCloudDialogBody repo={repo} />
      </DialogContent>
    </Dialog>
  )
}
