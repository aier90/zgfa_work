import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, relative } from 'node:path'
import { writeSecureFile } from '../../../shared/secure-storage/secure-file'

const BLOCK_START = '# >>> ZGFA CLOUD ECS (managed by 众高AI工作台) >>>'
const BLOCK_END = '# <<< ZGFA CLOUD ECS <<<'

export type ZgfaSshConfigEntry = {
  host: string
  username: string
  port: number
  identityFile: string
}

let writeQueue: Promise<void> = Promise.resolve()

function sshConfigPath(): string {
  return join(homedir(), '.ssh', 'config')
}

function toPortableIdentityFile(identityFile: string): string {
  const trimmed = identityFile.trim()
  if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    return trimmed.replace(/\\/g, '/')
  }
  const home = homedir()
  const rel = relative(home, trimmed)
  if (rel && !rel.startsWith('..') && !/^[A-Za-z]:/.test(rel) && !rel.startsWith('/') && !rel.startsWith('\\')) {
    return `~/${rel.replace(/\\/g, '/')}`
  }
  return trimmed.replace(/\\/g, '/')
}

function sanitizeToken(value: string): string {
  return value.replace(/[\r\n\0]/g, '').trim()
}

function parseManagedEntries(blockBody: string): Map<string, ZgfaSshConfigEntry> {
  const entries = new Map<string, ZgfaSshConfigEntry>()
  let current: Partial<ZgfaSshConfigEntry> | null = null
  const flush = (): void => {
    if (current?.host && current.identityFile) {
      entries.set(current.host, {
        host: current.host,
        username: current.username || 'ecsuser',
        port: current.port || 1993,
        identityFile: current.identityFile
      })
    }
    current = null
  }
  for (const rawLine of blockBody.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) {
      continue
    }
    const match = /^([A-Za-z]+)\s+(.+)$/.exec(line)
    if (!match) {
      continue
    }
    const key = match[1].toLowerCase()
    const val = match[2].trim().replace(/^"(.*)"$/, '$1')
    if (key === 'host') {
      flush()
      current = { host: val }
    } else if (current) {
      if (key === 'user') {
        current.username = val
      } else if (key === 'port') {
        const parsed = Number.parseInt(val, 10)
        if (Number.isFinite(parsed) && parsed > 0 && parsed <= 65535) {
          current.port = parsed
        }
      } else if (key === 'identityfile') {
        current.identityFile = val
      }
    }
  }
  flush()
  return entries
}

function renderManagedBlock(entries: Map<string, ZgfaSshConfigEntry>): string {
  if (entries.size === 0) {
    return ''
  }
  const sections: string[] = []
  for (const entry of entries.values()) {
    const host = sanitizeToken(entry.host)
    const user = sanitizeToken(entry.username) || 'ecsuser'
    const port = Number.isFinite(entry.port) && entry.port > 0 ? entry.port : 1993
    const key = sanitizeToken(toPortableIdentityFile(entry.identityFile))
    if (!host || !key) {
      continue
    }
    sections.push(
      [
        `Host ${host}`,
        `  HostName ${host}`,
        `  User ${user}`,
        `  Port ${port}`,
        `  IdentityFile "${key}"`,
        '  IdentitiesOnly yes',
        '  StrictHostKeyChecking accept-new'
      ].join('\n')
    )
  }
  if (sections.length === 0) {
    return ''
  }
  return [BLOCK_START, ...sections, BLOCK_END].join('\n')
}

function spliceManagedBlock(existingText: string, renderedBlock: string): string {
  const normalized = existingText.replace(/\r\n/g, '\n')
  const startIdx = normalized.indexOf(BLOCK_START)
  const endIdx = normalized.indexOf(BLOCK_END)
  let withoutBlock = normalized
  if (startIdx !== -1 && endIdx !== -1 && endIdx >= startIdx) {
    const before = normalized.slice(0, startIdx).trimEnd()
    const after = normalized.slice(endIdx + BLOCK_END.length).trimStart()
    withoutBlock = before && after ? `${before}\n\n${after}` : before || after
  }
  if (!renderedBlock) {
    return withoutBlock ? `${withoutBlock.trimEnd()}\n` : ''
  }
  if (!withoutBlock.trim()) {
    return `${renderedBlock}\n`
  }
  // Insert right before the first Host/Match block so top-level global directives stay global
  // while our Host <ip> entries still take precedence over any later Host * wildcards.
  const lines = withoutBlock.split('\n')
  let insertAt = 0
  while (insertAt < lines.length) {
    const trimmed = lines[insertAt].trim()
    if (/^(?:host|match)\s+/i.test(trimmed)) {
      break
    }
    insertAt += 1
  }
  const head = lines.slice(0, insertAt).join('\n').trimEnd()
  const tail = lines.slice(insertAt).join('\n').trimStart()
  return `${[head, renderedBlock, tail].filter(Boolean).join('\n\n')}\n`
}

function enqueueConfigMutation(mutate: (entries: Map<string, ZgfaSshConfigEntry>) => void): Promise<void> {
  const run = async (): Promise<void> => {
    const path = sshConfigPath()
    const existing = await readFile(path, 'utf8').catch(() => '')
    const startIdx = existing.indexOf(BLOCK_START)
    const endIdx = existing.indexOf(BLOCK_END)
    const currentBody =
      startIdx !== -1 && endIdx !== -1 && endIdx >= startIdx
        ? existing.slice(startIdx + BLOCK_START.length, endIdx)
        : ''
    const entries = parseManagedEntries(currentBody)
    mutate(entries)
    const rendered = renderManagedBlock(entries)
    const next = spliceManagedBlock(existing, rendered)
    if (next === existing.replace(/\r\n/g, '\n')) {
      return
    }
    writeSecureFile(path, next, { durable: true })
  }
  writeQueue = writeQueue.then(run, run).catch((error) => {
    console.warn('[zgfa-ssh-config] Failed to update ~/.ssh/config:', error)
  })
  return writeQueue
}

/** Upserts a ZGFA Cloud ECS host into ~/.ssh/config so terminals and AI agents authenticate passwordlessly. */
export function upsertZgfaSshConfigHost(entry: ZgfaSshConfigEntry): Promise<void> {
  const host = sanitizeToken(entry.host)
  if (!host || !entry.identityFile.trim()) {
    return Promise.resolve()
  }
  return enqueueConfigMutation((entries) => {
    entries.set(host, { ...entry, host })
  })
}

export function removeZgfaSshConfigHost(host: string): Promise<void> {
  const cleanHost = sanitizeToken(host)
  if (!cleanHost) {
    return Promise.resolve()
  }
  return enqueueConfigMutation((entries) => {
    entries.delete(cleanHost)
  })
}
