import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  BOT_SSH_PERMISSION_LABELS,
  type BotSshPermissionMode
} from '../../../shared/remote-runtime/ssh/zgfa-cloud-ssh-bindings-types'
import { getSshTargetRegistryStore } from '../targets/ssh-target-registry'
import { getBotZgfaCloudSshBindings } from './zgfa-cloud-ssh-bindings-store'

const SECTION_START = '<!-- ZGFA_CLOUD_SSH_START -->'
const SECTION_END = '<!-- ZGFA_CLOUD_SSH_END -->'

function permissionGuidance(mode: BotSshPermissionMode): string {
  switch (mode) {
    case 'readonly':
      return '仅允许执行只读排查命令（如 ls/cat/tail/grep/ps/df/free/uptime/journalctl/docker ps/docker logs/git status/git log），严禁修改文件、重启服务或执行删除操作。'
    case 'standard':
      return '只读排查命令可直接执行；涉及修改文件、删除、重启服务、改配置、数据库写入或强制推送等高危写操作，必须先在对话中向用户说明完整命令与影响，获明确同意后再执行。'
    case 'full':
      return '已获用户「完全信任（完全信任Bot）」授权，可直接执行运维、配置修改与部署命令，重要操作完成后简明汇报结果。'
  }
}

export function buildBotZgfaCloudSshMarkdown(botId: string): string {
  let bindings: ReturnType<typeof getBotZgfaCloudSshBindings>
  try {
    bindings = getBotZgfaCloudSshBindings(botId)
  } catch {
    return ''
  }
  if (bindings.length === 0) {
    return ''
  }
  const store = getSshTargetRegistryStore()
  if (!store) {
    return ''
  }
  const rows: string[] = []
  for (const binding of bindings) {
    const target = store.getTarget(binding.targetId)
    if (!target) {
      continue
    }
    const keyPart = target.identityFile
      ? ` -i "${target.identityFile.replace(/\\/g, '/')}" -o IdentitiesOnly=yes`
      : ''
    const userHost = target.username ? `${target.username}@${target.host}` : target.host
    const cmdTemplate = `ssh -o BatchMode=yes -o StrictHostKeyChecking=accept-new -p ${target.port || 22}${keyPart} ${userHost} "<command>"`
    rows.push(
      [
        `### ${target.label || target.host}`,
        `- 主机地址：\`${userHost}:${target.port || 22}\``,
        `- 授权级别：**${BOT_SSH_PERMISSION_LABELS[binding.permission]}**`,
        `- 权限要求：${permissionGuidance(binding.permission)}`,
        `- 连接方式：\`${cmdTemplate}\``
      ].join('\n')
    )
  }
  if (rows.length === 0) {
    return ''
  }
  return [
    SECTION_START,
    '## 众高云主机 SSH 运维权限',
    '',
    '你已获授权通过本机 OpenSSH 直接管理以下众高云主机（未列出的任何主机均无权限，严禁读取或泄露私钥内容）：',
    '',
    ...rows,
    SECTION_END
  ].join('\n')
}

export function stripZgfaSshSection(content: string): string {
  const start = content.indexOf(SECTION_START)
  const end = content.indexOf(SECTION_END)
  if (start === -1 || end === -1 || end < start) {
    return content
  }
  const before = content.slice(0, start).trimEnd()
  const after = content.slice(end + SECTION_END.length).trimStart()
  return after ? `${before}\n\n${after}\n` : `${before}\n`
}

export function applyZgfaSshSectionToAgentsMd(agentsMdPath: string, botId: string): boolean {
  if (!existsSync(agentsMdPath)) {
    return false
  }
  const existing = readFileSync(agentsMdPath, 'utf8')
  const base = stripZgfaSshSection(existing).trimEnd()
  const section = buildBotZgfaCloudSshMarkdown(botId)
  const next = section ? `${base}\n\n${section}\n` : `${base}\n`
  if (next === existing) {
    return false
  }
  writeFileSync(agentsMdPath, next, 'utf8')
  return true
}

export function refreshBotAgentsMdInFolder(botFolderPath: string, botId: string): boolean {
  return applyZgfaSshSectionToAgentsMd(join(botFolderPath, 'AGENTS.md'), botId)
}

export function refreshBotAgentsMdById(botId: string, botsRoot: string): boolean {
  try {
    if (!existsSync(botsRoot)) {
      return false
    }
    for (const entry of readdirSync(botsRoot, { withFileTypes: true })) {
      if (!entry.isDirectory()) {
        continue
      }
      const folderPath = join(botsRoot, entry.name)
      const metaPath = join(folderPath, 'bot.json')
      if (!existsSync(metaPath)) {
        continue
      }
      try {
        const meta = JSON.parse(readFileSync(metaPath, 'utf8')) as { id?: unknown }
        if (meta.id === botId) {
          return refreshBotAgentsMdInFolder(folderPath, botId)
        }
      } catch {
        // skip unreadable folder
      }
    }
  } catch {
    return false
  }
  return false
}
