import {
  ArrowLeft,
  ArrowRight,
  Cloud,
  ExternalLink,
  RefreshCw,
  RotateCw,
  Server,
  X
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/class-names'

const QUICK_ROUTES = [
  { path: '/servers', label: '云服务器 ECS' },
  { path: '/ecs', label: '新建服务器' },
  { path: '/eip', label: '弹性 IP' },
  { path: '/backups', label: '云主机备份' },
  { path: '/billing/invoices', label: '费用中心' }
] as const

type ZgfaCloudToolbarProps = {
  ready: boolean
  signedIn: boolean
  activePath: string
  pageLoading: boolean
  canGoBack: boolean
  canGoForward: boolean
  syncingHosts: boolean
  onNavigatePath: (path: string) => void
  onBack: () => void
  onForward: () => void
  onReload: () => void
  onSyncHosts: () => void
  onOpenExternal: () => void
  onClose: () => void
}

export function ZgfaCloudToolbar({
  ready,
  signedIn,
  activePath,
  pageLoading,
  canGoBack,
  canGoForward,
  syncingHosts,
  onNavigatePath,
  onBack,
  onForward,
  onReload,
  onSyncHosts,
  onOpenExternal,
  onClose
}: ZgfaCloudToolbarProps): React.JSX.Element {
  return (
    <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border bg-background/95 px-3">
      <div className="flex min-w-0 items-center gap-2">
        <div className="flex items-center gap-1.5 text-sm font-medium text-foreground">
          <Cloud className="size-4 text-primary" />
          <span>众高云</span>
        </div>
        {ready ? (
          <span className="hidden items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-2xs font-medium text-emerald-600 dark:text-emerald-400 md:inline-flex">
            <span className="size-1.5 rounded-full bg-emerald-500" />
            已自动登录
          </span>
        ) : null}
        <div className="ml-1 hidden items-center gap-0.5 rounded-md bg-muted/60 p-0.5 lg:flex">
          {QUICK_ROUTES.map((item) => {
            const active =
              activePath === item.path ||
              (item.path === '/billing/invoices' && activePath.startsWith('/billing/'))
            return (
              <button
                key={item.path}
                type="button"
                onClick={() => onNavigatePath(item.path)}
                className={cn(
                  'rounded px-2 py-1 text-xs font-medium transition-colors',
                  active
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {item.label}
              </button>
            )
          })}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <Button
          variant="ghost"
          size="icon-sm"
          className="size-7"
          disabled={!canGoBack || !ready}
          title="后退"
          aria-label="后退"
          onClick={onBack}
        >
          <ArrowLeft className="size-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          className="size-7"
          disabled={!canGoForward || !ready}
          title="前进"
          aria-label="前进"
          onClick={onForward}
        >
          <ArrowRight className="size-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          className="size-7"
          disabled={!ready}
          title="刷新页面"
          aria-label="刷新页面"
          onClick={onReload}
        >
          <RotateCw className={cn('size-3.5', pageLoading && 'animate-spin')} />
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="h-7 gap-1.5 px-2.5 text-xs"
          disabled={!signedIn || syncingHosts}
          title="同步最新众高云服务器列表与 SSH 密钥到工作台"
          onClick={onSyncHosts}
        >
          {syncingHosts ? (
            <RefreshCw className="size-3.5 animate-spin" />
          ) : (
            <Server className="size-3.5" />
          )}
          <span>同步主机</span>
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          className="size-7"
          title="在外部浏览器中打开"
          aria-label="在外部浏览器中打开"
          onClick={onOpenExternal}
        >
          <ExternalLink className="size-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          className="size-7"
          title="关闭 (Esc)"
          aria-label="关闭"
          onClick={onClose}
        >
          <X className="size-3.5" />
        </Button>
      </div>
    </div>
  )
}
