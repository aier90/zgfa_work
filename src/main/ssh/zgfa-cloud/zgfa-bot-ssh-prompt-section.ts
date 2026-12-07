import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  BOT_SSH_PERMISSION_LABELS,
  type BotSshPermissionMode
} from '../../../shared/remote-runtime/ssh/zgfa-cloud-ssh-bindings-types'
import type { BotTurnContext } from '../../bots/bot-turn-context-types'
import { getSshTargetRegistryStore } from '../targets/ssh-target-registry'
import { ensureZgfaCloudTargetKeyReady } from './zgfa-cloud-key-autofetch'
import {
  getBotZgfaCloudSshBindings,
  getCachedBotZgfaCloudSshBindings
} from './zgfa-cloud-ssh-bindings-store'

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

function formatBotSshSection(
  bindings: ReturnType<typeof getCachedBotZgfaCloudSshBindings>
): string {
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
  const winSandboxHint =
    process.platform === 'win32'
      ? '\n- Windows 环境下如遇到沙箱限制网络连接或读取私钥文件，请直接申请提权/非沙箱执行上述 ssh 命令。'
      : ''
  return [
    SECTION_START,
    '## 众高云主机 SSH 运维权限',
    '',
    `你已获授权通过本机 OpenSSH 直接管理以下众高云主机（未列出的任何主机均无权限，严禁读取或泄露私钥内容）：${winSandboxHint}`,
    '',
    ...rows,
    SECTION_END
  ].join('\n')
}

export function buildBotZgfaCloudSshMarkdown(botId: string): string {
  return formatBotSshSection(getCachedBotZgfaCloudSshBindings(botId))
}

export async function buildBotZgfaCloudSshMarkdownAsync(botId: string): Promise<string> {
  const bindings = await getBotZgfaCloudSshBindings(botId).catch(() => [])
  const store = getSshTargetRegistryStore()
  if (store && bindings.length > 0) {
    await Promise.all(
      bindings.map(async (binding) => {
        const target = store.getTarget(binding.targetId)
        if (target) {
          await ensureZgfaCloudTargetKeyReady(target).catch(() => undefined)
        }
      })
    )
  }
  return formatBotSshSection(bindings)
}

/** Wraps a bot turn context so cloud server switches take effect on the very next message of running chats. */
export function withBotZgfaCloudSshTurnContext(inner: BotTurnContext): BotTurnContext {
  const stateBySession = new Map<string, { botId: string; lastDelivered: string }>()
  return {
    ...inner,
    launched: (sessionId, botId, folder, files, delivered, rules) => {
      const prior = stateBySession.get(sessionId)?.lastDelivered ?? ''
      stateBySession.set(sessionId, {
        botId,
        lastDelivered: delivered ? buildBotZgfaCloudSshMarkdown(botId) : prior
      })
      inner.launched(sessionId, botId, folder, files, delivered, rules)
    },
    plan: async (sessionId, message, held, clientMessageId) => {
      const base = await inner.plan(sessionId, message, held, clientMessageId)
      const tracked = stateBySession.get(sessionId)
      if (!tracked) {
        return base
      }
      const current = await buildBotZgfaCloudSshMarkdownAsync(tracked.botId).catch(() => '')
      if (current === tracked.lastDelivered) {
        return base
      }
      const updateBlock = current
        ? `[众高云服务器权限已更新]\n${current}`
        : '[众高云服务器权限已更新]\n用户已关闭你对所有众高云服务器的 SSH 运维权限，后续请勿再连接任何云服务器。'
      const markGiven = (): void => {
        stateBySession.set(sessionId, { botId: tracked.botId, lastDelivered: current })
      }
      if (!base) {
        return { text: updateBlock, given: markGiven }
      }
      return {
        ...base,
        text: `${base.text}\n\n${updateBlock}`,
        given: (receipt) => {
          markGiven()
          base.given(receipt)
        }
      }
    }
  }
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

export async function applyZgfaSshSectionToAgentsMd(
  agentsMdPath: string,
  botId: string
): Promise<boolean> {
  const existing = await readFile(agentsMdPath, 'utf8').catch(() => null)
  if (existing === null) {
    return false
  }
  const base = stripZgfaSshSection(existing).trimEnd()
  const bindings = await getBotZgfaCloudSshBindings(botId).catch(() => [])
  const section = formatBotSshSection(bindings)
  const next = section ? `${base}\n\n${section}\n` : `${base}\n`
  if (next === existing) {
    return false
  }
  await writeFile(agentsMdPath, next, 'utf8')
  return true
}

export function refreshBotAgentsMdInFolder(
  botFolderPath: string,
  botId: string
): Promise<boolean> {
  return applyZgfaSshSectionToAgentsMd(join(botFolderPath, 'AGENTS.md'), botId)
}

export async function refreshBotAgentsMdById(botId: string, botsRoot: string): Promise<boolean> {
  const entries = await readdir(botsRoot, { withFileTypes: true }).catch(() => null)
  if (!entries) {
    return false
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) {
      continue
    }
    const folderPath = join(botsRoot, entry.name)
    const metaRaw = await readFile(join(folderPath, 'bot.json'), 'utf8').catch(() => null)
    if (metaRaw === null) {
      continue
    }
    try {
      const meta = JSON.parse(metaRaw) as { id?: unknown }
      if (meta.id === botId) {
        return await refreshBotAgentsMdInFolder(folderPath, botId)
      }
    } catch {
      // skip unreadable folder
    }
  }
  return false
}
