import { useEffect, useState } from 'react'
import { Cloud } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { SshTarget } from '../../../../../shared/remote-runtime/ssh/ssh-types'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import {
  openZgfaProjectCloudDialog,
  useZgfaProjectCloudBinding
} from './zgfa-project-cloud-dialog-store'

export function RepositoryZgfaCloudSyncSection({
  repo,
  forceVisible = false
}: {
  repo: Repo
  forceVisible?: boolean
}): React.JSX.Element {
  const binding = useZgfaProjectCloudBinding(repo.id)
  const [targetLabel, setTargetLabel] = useState<string>('')

  useEffect(() => {
    if (!binding) {
      setTargetLabel('')
      return
    }
    let active = true
    void window.api.ssh
      .listTargets()
      .then((targets: SshTarget[]) => {
        if (!active) {
          return
        }
        const found = targets.find((t) => t.id === binding.targetId)
        setTargetLabel(found?.label || found?.host || binding.targetId)
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [binding])

  return (
    <SettingsGroup title="众高云服务器">
      <SearchableSetting
        title="关联众高云服务器"
        description={
          binding
            ? `已关联 ${targetLabel || '众高云服务器'} → ${binding.remotePath}（AI 助手已自动打通 Git + SSH 同步）`
            : '未关联云服务器。关联后本机与云端自动对齐 Git，推送与拉取交给 AI 助手自动处理。'
        }
        keywords={[repo.displayName, '众高云', '云服务器', 'ssh', 'git', '同步', 'cloud', 'sync']}
        className="flex flex-wrap items-center justify-between gap-3 py-3"
        forceVisible={forceVisible}
      >
        <Button
          type="button"
          size="sm"
          variant={binding ? 'outline' : 'default'}
          onClick={() => openZgfaProjectCloudDialog(repo)}
        >
          <Cloud className="size-3.5" />
          {binding ? '管理云服务器关联' : '关联众高云服务器'}
        </Button>
      </SearchableSetting>
    </SettingsGroup>
  )
}
