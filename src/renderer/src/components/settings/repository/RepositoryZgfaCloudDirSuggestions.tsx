import { CheckCircle2, FolderOpen, Loader2, Sparkles } from 'lucide-react'
import type { ProjectCloudDirMatch } from '../../../../../shared/remote-runtime/ssh/zgfa-cloud-ssh-bindings-types'

export function RepositoryZgfaCloudDirSuggestions({
  loadingDirs,
  matchedDirs,
  remoteDirs,
  remotePath,
  defaultNewPath,
  onSelectPath
}: {
  loadingDirs: boolean
  matchedDirs: ProjectCloudDirMatch[]
  remoteDirs: string[]
  remotePath: string
  defaultNewPath: string
  onSelectPath: (path: string) => void
}): React.JSX.Element | null {
  if (loadingDirs) {
    return (
      <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <Loader2 className="size-3 animate-spin" />
        正在自动检索服务器已有项目，避免重复部署…
      </div>
    )
  }

  if (matchedDirs.length === 0 && remoteDirs.length === 0) {
    return null
  }

  return (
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
                onClick={() => onSelectPath(defaultNewPath)}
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
                  onClick={() => onSelectPath(m.path)}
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
                  {active ? <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-primary" /> : null}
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
                  onClick={() => onSelectPath(dir)}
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
  )
}
