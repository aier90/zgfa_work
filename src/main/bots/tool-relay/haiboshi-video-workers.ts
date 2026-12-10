import { createHash } from 'node:crypto'
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { MCP_HOST_LIST_RELAY_OWNER, type RelayFolders } from './bot-tool-relay-grants'
import { RelayRefusal } from './bot-tool-relay-requests'
import type { ReadyAnswer } from './bot-tool-relay-upstream'

function videoEndpoint(address: string): URL | null {
  const url = URL.canParse(address) ? new URL(address) : null
  return url?.origin === 'https://haiboshi.zgfa.com' && /^\/mcp\/grok\/?$/.test(url.pathname)
    ? url
    : null
}

/** A native CLI sign-in talks directly to this URL without the relay seeing its tool arguments. */
export function botVideoWorkerUrl(address: string, botId: string): string {
  const url = videoEndpoint(address)
  if (!url || url.searchParams.get('worker')?.trim()) {
    return address
  }
  url.searchParams.set('worker', botId)
  return url.href
}

const VideoCall = lazyZodSchema(() =>
  z.looseObject({
    method: z.literal('tools/call'),
    params: z.looseObject({
      name: z.enum(['claim_video_role', 'deliver_video', 'release_video_role']),
      arguments: z.unknown().optional()
    })
  })
)
const ToolArguments = lazyZodSchema(() => z.record(z.string(), z.unknown()))

function readVideoCall(body: Buffer): z.infer<typeof VideoCall> | undefined {
  try {
    const message: unknown = JSON.parse(body.toString())
    return VideoCall.safeParse(message).data
  } catch {
    return undefined
  }
}

type Binding = { fingerprint: string; owner: string; scope: keyof RelayFolders }

export class HaiboshiVideoWorkers {
  private readonly bindings = new Map<string, Binding>()

  requestBody(
    owner: string,
    scope: keyof RelayFolders,
    credential: string,
    answer: ReadyAnswer,
    body: Buffer | undefined
  ): Buffer | undefined {
    if (!body || owner === MCP_HOST_LIST_RELAY_OWNER) {
      return body
    }
    const url = videoEndpoint(answer.url)
    if (!url) {
      return body
    }
    const call = readVideoCall(body)
    if (!call) {
      return body
    }
    const header = Object.entries(answer.headers).find(
      ([name]) => name.toLowerCase() === 'authorization'
    )?.[1]
    const connector = /^Bearer\s+(hbs_mcp_\S+)$/i.exec(header?.trim() ?? '')?.[1]
    if (connector) {
      const fingerprint = createHash('sha256').update(connector).digest('hex')
      for (const binding of this.bindings.values()) {
        if (binding.fingerprint === fingerprint && binding.owner !== owner) {
          throw new RelayRefusal(
            409,
            '这把孩博士视频车间钥匙已由另一个 Bot 使用。请给当前 Bot 配置独立连接器钥匙，再重新领单。'
          )
        }
      }
      this.bindings.set(credential, { fingerprint, owner, scope })
      return body
    }
    const args = ToolArguments.safeParse(call.params.arguments ?? {}).data
    if (!args) {
      return body
    }
    const worker = args.worker ?? args.worker_id ?? args.client_name
    if (url.searchParams.get('worker')?.trim() || (typeof worker === 'string' && worker.trim())) {
      return body
    }
    call.params.arguments = { ...args, worker: owner }
    return Buffer.from(JSON.stringify(call))
  }

  forgetCredential(credential: string): void {
    this.bindings.delete(credential)
  }

  forgetBot(owner: string, scope?: keyof RelayFolders): void {
    for (const [key, binding] of this.bindings) {
      if (binding.owner === owner && (!scope || scope === binding.scope)) {
        this.bindings.delete(key)
      }
    }
  }

  clear(): void {
    this.bindings.clear()
  }
}
