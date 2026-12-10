import { describe, expect, it } from 'vitest'
import { BotToolRelay } from './bot-tool-relay'
import { call as httpCall, json } from './bot-tool-relay.test-fixtures'
import { botVideoWorkerUrl, HaiboshiVideoWorkers } from './haiboshi-video-workers'

const videoUrl = 'https://haiboshi.zgfa.com/mcp/grok'
const ready = (url: string, key: string) => ({
  kind: 'ready' as const,
  url,
  headers: { Authorization: `Bearer ${key}` },
  session: 'session'
})
const call = (name: string, args: Record<string, unknown> = {}) =>
  Buffer.from(
    JSON.stringify({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name, arguments: args }
    })
  )
const claim = call('claim_video_role')
const connector = ready(videoUrl, 'hbs_mcp_fake-key')
const oauth = ready(videoUrl, 'hbs_at_fake-access')

describe('Haiboshi video worker identity', () => {
  it('keeps one local owner for a connector across named jobs and aliases until its binding ends', () => {
    const workers = new HaiboshiVideoWorkers()
    const own = (owner: string, cred: string) =>
      workers.requestBody(owner, 'bot', cred, connector, claim)
    expect(own('bot-a', 'own:1')).toBe(claim)
    expect(own('bot-a', 'own:2')).toBe(claim)
    const claimedWithWorker = call('claim_video_role', { worker: 'other' })
    const sharedKeyWithDifferentUrl = { ...connector, url: `${videoUrl}?worker=bot-b` }
    expect(() =>
      workers.requestBody('bot-b', 'host', 'host-key', sharedKeyWithDifferentUrl, claimedWithWorker)
    ).toThrow(/独立连接器钥匙/)
    workers.forgetCredential('own:1')
    workers.forgetBot('bot-a', 'host')
    expect(() => own('bot-b', 'own:3')).toThrow()
    expect(
      workers.requestBody('bot-b', 'host', 'new', ready(videoUrl, 'hbs_mcp_other'), claim)
    ).toBe(claim)
    workers.forgetBot('bot-a')
    expect(own('bot-b', 'own:3')).toBe(claim)
  })

  it('admits only one upstream claim when two bots concurrently use the same connector', async () => {
    let forwarded = 0
    const relay = new BotToolRelay(
      async () => {
        forwarded++
        return Response.json({ jsonrpc: '2.0', id: 3, result: {} })
      },
      async () => connector
    )
    try {
      const submit = async (botId: string) => {
        const { origin, token } = await relay.grant(botId, { bot: botId })
        return httpCall(`${origin}/bot-tools/credential/mcp`, {
          headers: { ...json, authorization: `Bearer ${token}` },
          body: claim.toString()
        })
      }
      const responses = await Promise.all([submit('bot-a'), submit('bot-b')])
      expect(responses.map((result) => result.status).sort()).toEqual([200, 409])
      expect(forwarded).toBe(1)
      const winner = responses[0].status === 200 ? 'bot-a' : 'bot-b'
      await relay.revoke(winner)
      expect((await submit(winner === 'bot-a' ? 'bot-b' : 'bot-a')).status).toBe(200)
    } finally {
      relay.close()
    }
  })

  it('keeps OAuth work stable from claim through delivery and release, preserving an explicit worker', () => {
    const workers = new HaiboshiVideoWorkers()
    for (const name of ['claim_video_role', 'deliver_video', 'release_video_role']) {
      const body = call(name, { task_id: 'test-task' })
      for (const owner of ['bot-a', 'bot-b']) {
        const outgoing = workers.requestBody(owner, 'host', 'common-oauth', oauth, body)
        expect(JSON.parse(outgoing!.toString()).params.arguments).toEqual({
          worker: owner,
          task_id: 'test-task'
        })
      }
    }
    const message = {
      jsonrpc: '2.0',
      id: 3,
      trace: 'trace',
      method: 'tools/call',
      params: { name: 'claim_video_role', _meta: { progressToken: 'progress' } }
    }
    const forwarded = workers.requestBody(
      'bot-a',
      'host',
      'common-oauth',
      oauth,
      Buffer.from(JSON.stringify(message))
    )
    expect(JSON.parse(forwarded!.toString())).toEqual({
      ...message,
      params: { ...message.params, arguments: { worker: 'bot-a' } }
    })
    const explicit = call('claim_video_role', { worker: 'named-worker' })
    expect(workers.requestBody('bot-a', 'bot', 'own', oauth, explicit)).toBe(explicit)
    expect(
      workers.requestBody(
        'bot-a',
        'bot',
        'own',
        { ...oauth, url: `${videoUrl}?worker=named` },
        claim
      )
    ).toBe(claim)
    expect(workers.requestBody('mcp-host-list', 'host', 'common', oauth, claim)).toBe(claim)
    const read = call('list_video_queue')
    expect(workers.requestBody('bot-a', 'host', 'common', oauth, read)).toBe(read)
  })

  it('scopes a direct client sign-in to its bot while retaining explicit workers and unrelated servers', () => {
    expect(botVideoWorkerUrl(`${videoUrl}?extra=1`, 'bot-a')).toBe(
      `${videoUrl}?extra=1&worker=bot-a`
    )
    expect(botVideoWorkerUrl(`${videoUrl}?worker=desk`, 'bot-b')).toBe(`${videoUrl}?worker=desk`)
    for (const url of [
      'https://haiboshi.zgfa.com/mcp',
      videoUrl.replace('haiboshi.', 'dev.'),
      videoUrl.replace('https:', 'http:')
    ]) {
      expect(botVideoWorkerUrl(url, 'bot-a')).toBe(url)
      expect(
        new HaiboshiVideoWorkers().requestBody(
          'bot-a',
          'bot',
          'own',
          ready(url, 'hbs_at_access'),
          claim
        )
      ).toBe(claim)
    }
  })
})
