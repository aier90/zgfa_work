import { Cloud } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'

export function SshTargetsEmptyState({
  onImportZgfaCloud
}: {
  onImportZgfaCloud?: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border/60 bg-card/30 px-4 py-6 text-center text-sm text-muted-foreground">
      <span>{t('auto.components.settings.SshPane.c0f1c80166', 'No SSH targets configured.')}</span>
      {onImportZgfaCloud ? (
        <Button type="button" variant="outline" size="sm" onClick={onImportZgfaCloud}>
          <Cloud className="size-3.5" />
          从众高云一键导入主机
        </Button>
      ) : null}
    </div>
  )
}
