import { dirname, resolve } from 'node:path'
import { normalizeRuntimePathForComparison } from '../../../shared/file-access/cross-platform-path'
import type { ProjectZgfaCloudBinding } from '../../../shared/remote-runtime/ssh/zgfa-cloud-ssh-bindings-types'
import { getSshTargetRegistryStore } from '../targets/ssh-target-registry'
import { ensureZgfaCloudTargetKeyReady } from './zgfa-cloud-key-autofetch'
import { CLOUD_REMOTE_NAME } from './zgfa-cloud-git-probe'
import { runLocalGit, shellQuotePosix } from './zgfa-cloud-ssh-command'
import { listProjectZgfaCloudBindings } from './zgfa-cloud-ssh-bindings-store'

function comparablePath(p: string): string {
  const norm = normalizeRuntimePathForComparison(p).replace(/\/+$/, '')
  return process.platform === 'win32' ? norm.toLowerCase() : norm
}

function pathMatchesBinding(dirComp: string, bindingComp: string): boolean {
  return dirComp === bindingComp || dirComp.startsWith(`${bindingComp}/`)
}

async function resolveGitCommonRoot(launchDirectory: string): Promise<string | null> {
  const res = await runLocalGit(launchDirectory, ['rev-parse', '--git-common-dir'], {
    timeoutMs: 5_000
  })
  if (res.code !== 0 || !res.stdout.trim()) {
    return null
  }
  const commonDir = resolve(launchDirectory, res.stdout.trim())
  return dirname(commonDir)
}

async function findBindingForDirectory(
  launchDirectory: string
): Promise<ProjectZgfaCloudBinding | null> {
  const bindings = await listProjectZgfaCloudBindings().catch(() => [])
  if (bindings.length === 0) {
    return null
  }
  const dirComp = comparablePath(launchDirectory)
  const direct = bindings.find((b) => pathMatchesBinding(dirComp, comparablePath(b.localPath)))
  if (direct) {
    return direct
  }
  const commonRoot = await resolveGitCommonRoot(launchDirectory).catch(() => null)
  if (!commonRoot) {
    return null
  }
  const rootComp = comparablePath(commonRoot)
  return bindings.find((b) => pathMatchesBinding(rootComp, comparablePath(b.localPath))) ?? null
}

/** Standing prompt block giving any AI agent in a bound project passwordless cloud Git + SSH instructions. */
export async function buildProjectZgfaCloudPromptForDirectory(
  launchDirectory: string
): Promise<string> {
  const binding = await findBindingForDirectory(launchDirectory)
  if (!binding) {
    return ''
  }
  const storedTarget = getSshTargetRegistryStore()?.getTarget(binding.targetId) ?? null
  if (!storedTarget) {
    return ''
  }
  const target = await ensureZgfaCloudTargetKeyReady(storedTarget)
  const userHost = target.username ? `${target.username}@${target.host}` : target.host
  const port = target.port || 22
  const keyPart = target.identityFile
    ? ` -i "${target.identityFile.replace(/\\/g, '/')}" -o IdentitiesOnly=yes`
    : ''
  const sshCmd = `ssh -o BatchMode=yes -o StrictHostKeyChecking=accept-new -p ${port}${keyPart} ${userHost}`
  const qRemote = shellQuotePosix(binding.remotePath)
  const modeNote =
    binding.syncMode === 'live'
      ? '已开启「测试项目实时文件同步」（本机保存文件会自动增量同步到云端，且自动跳过 `.git` 和 `.env*`），但版本里程碑仍建议通过 Git 推送保持一致。'
      : '采用标准 Git 同步模式（本地与云端均为 Git 仓库，且本机 `.git/config` 已配好 `core.sshCommand` 免密直连）。'
  const winSandboxHint =
    process.platform === 'win32'
      ? '\n- Windows 环境下如遇到沙箱限制网络连接或读取私钥文件，请直接申请提权/非沙箱执行上述 ssh 或 git 命令。'
      : ''

  return [
    '## 众高云服务器关联（本项目已打通免密 Git + SSH）',
    '',
    `当前项目已关联众高云服务器 **${target.label || target.host}**（\`${userHost}:${port}\`），云端目录为 \`${binding.remotePath}\`，Git 远端名 \`${CLOUD_REMOTE_NAME}\`，默认同步分支 \`${binding.branch}\`。`,
    `- 同步模式：${modeNote}`,
    `- 拉取云端最新代码：\`git pull ${CLOUD_REMOTE_NAME} ${binding.branch}\``,
    `- 推送代码到云端：先检查云端工作区是否干净（\`${sshCmd} "git -c safe.directory=${qRemote} -C ${qRemote} status --porcelain"\`）；若云端干净则直接执行 \`git push ${CLOUD_REMOTE_NAME} ${binding.branch}\`（云端已启用 \`receive.denyCurrentBranch=updateInstead\`，推送后云端工作目录自动更新）；若云端存在未提交修改，必须先告知用户并征得同意再处理，严禁静默覆盖。`,
    `- 云端只读排查/查看日志：\`${sshCmd} "<command>"\`（严禁读取或泄露私钥内容，严禁覆盖云端 \`.env\` 环境配置文件）。${winSandboxHint}`
  ].join('\n')
}
