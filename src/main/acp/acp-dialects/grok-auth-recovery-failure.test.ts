import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AcpAgentError } from '../transport/acp-errors'
import type { GrokAuthReadResult } from '../../rate-limits/providers/grok/grok-auth'
import { AcpTimelineTranslator } from '../timeline/acp-timeline-translator'
import { GROK_ACP_DIALECT } from './grok-dialect'
import {
  GROK_AUTH_RECOVERY_EXHAUSTED_DETAIL,
  isGrokAuthRecoveryExhausted
} from './grok-auth-recovery-failure'

const readGrokAuthSession = vi.hoisted(() => vi.fn<() => GrokAuthReadResult>())

vi.mock(import('../../rate-limits/providers/grok/grok-auth'), async (importOriginal) => {
  const actual = await importOriginal()
  return { ...actual, readGrokAuthSession }
})

const EXHAUSTED =
  'Auth recovery succeeded but 4 authenticated inference requests were still rejected (401); giving up after 3 retries.'

function statusRow(
  events: readonly {
    type: string
    body?: {
      kind?: string
      tone?: string
      text?: string
      failure?: { kind: string }
      providerFrame?: { payload: { head: string } }
    }
  }[]
) {
  return events.find((event) => event.type === 'item.update' && event.body?.kind === 'status')?.body
}

describe('grok auth recovery failure', () => {
  it('matches only an exhausted auth recovery 401', () => {
    expect(isGrokAuthRecoveryExhausted(EXHAUSTED)).toBe(true)
    expect(
      isGrokAuthRecoveryExhausted('authenticated inference requests were still rejected (401)')
    ).toBe(true)
    expect(isGrokAuthRecoveryExhausted('Auth recovery succeeded')).toBe(false)
    expect(isGrokAuthRecoveryExhausted('MCP tool returned 401')).toBe(false)
    expect(
      isGrokAuthRecoveryExhausted('Auth recovery succeeded. MCP server returned (401)')
    ).toBe(false)
  })

  it('drops the saved session after an inference 401 so the next send cannot resume it', () => {
    const lost = new AcpAgentError(-32603, EXHAUSTED)
    expect(GROK_ACP_DIALECT.replacesPoisonedSession?.(lost)).toBe(true)
    expect(GROK_ACP_DIALECT.poisonLostSessionWithoutResume).toBe(true)
    expect(
      GROK_ACP_DIALECT.replacesPoisonedSession?.(new Error('MCP tool returned 401'))
    ).toBe(false)
    expect(
      GROK_ACP_DIALECT.replacesPoisonedSession?.(
        new Error('Auth recovery succeeded. MCP server returned (401)')
      )
    ).toBe(false)
  })
})

function runningLane(): AcpTimelineTranslator {
  const lane = new AcpTimelineTranslator({
    sessionId: 'root',
    dialect: GROK_ACP_DIALECT,
    agentName: 'Grok'
  })
  lane.openPrompt('prompt-1', 1)
  // Grok stamps prompt identity itself. A retry has no prompt id, so it joins only an opened turn.
  lane.notification(
    'x.ai/queue/changed',
    { sessionId: 'root', runningPromptId: 'prompt:prompt-1' },
    2
  )
  return lane
}

describe('Grok dialect 401 exhaustion', () => {
  beforeEach(() => {
    readGrokAuthSession.mockReset()
  })

  it('keeps the raw provider diagnosis and retires the child after retries are exhausted', () => {
    const lane = runningLane()
    const events = lane.notification(
      'session/update',
      {
        sessionId: 'root',
        update: { sessionUpdate: 'retry_state', type: 'failed', message: EXHAUSTED }
      },
      2
    )
    const row = statusRow(events)
    expect(row?.text).toBe(GROK_AUTH_RECOVERY_EXHAUSTED_DETAIL)
    expect(row?.failure).toBeUndefined()
    expect(row?.providerFrame?.payload.head).toBe(EXHAUSTED)
    expect(lane.failures.takeSessionLoss()?.message).toBe(EXHAUSTED)
  })

  it('does not infer the Bot is signed out from the host account when its prompt reports inference 401', () => {
    readGrokAuthSession.mockReturnValue({ status: 'missing' })
    const lane = new AcpTimelineTranslator({
      sessionId: 'root',
      dialect: GROK_ACP_DIALECT,
      agentName: 'Grok'
    })
    lane.openPrompt('prompt-1', 1)
    const events = lane.notification(
      'session/update',
      {
        sessionId: 'root',
        update: {
          sessionUpdate: 'turn_completed',
          prompt_id: 'prompt-1',
          stop_reason: 'error',
          agent_result: 'authenticated inference requests were still rejected (401)'
        }
      },
      2
    )
    const row = statusRow(events)
    expect(row?.text).toContain(GROK_AUTH_RECOVERY_EXHAUSTED_DETAIL)
    expect(row?.failure).toBeUndefined()
    expect(readGrokAuthSession).not.toHaveBeenCalled()
    expect(row?.providerFrame?.payload.head).toBe(
      'authenticated inference requests were still rejected (401)'
    )
    expect(lane.failures.takeSessionLoss()?.message).toContain('(401)')
  })

  it('leaves an ordinary retry message unchanged', () => {
    const lane = runningLane()
    const events = lane.notification(
      'session/update',
      {
        sessionId: 'root',
        update: {
          sessionUpdate: 'retry_state',
          type: 'failed',
          message: 'temporary network error'
        }
      },
      2
    )
    expect(statusRow(events)?.text).toBe('temporary network error')
    expect(statusRow(events)?.providerFrame).toBeUndefined()
    expect(lane.failures.takeSessionLoss()).toBeUndefined()
    expect(readGrokAuthSession).not.toHaveBeenCalled()
  })

  it('does not treat an MCP 401 as Grok inference auth exhaustion', () => {
    const lane = new AcpTimelineTranslator({
      sessionId: 'root',
      dialect: GROK_ACP_DIALECT,
      agentName: 'Grok'
    })
    lane.openPrompt('prompt-1', 1)
    const events = lane.notification(
      'session/update',
      {
        sessionId: 'root',
        update: {
          sessionUpdate: 'turn_completed',
          prompt_id: 'prompt-1',
          stop_reason: 'error',
          agent_result: 'MCP tool returned 401'
        }
      },
      2
    )
    expect(statusRow(events)?.text).toBe('MCP tool returned 401')
    expect(statusRow(events)?.providerFrame).toBeUndefined()
    expect(lane.failures.takeSessionLoss()).toBeUndefined()
    expect(readGrokAuthSession).not.toHaveBeenCalled()
  })

  it('keeps a 401 exhaustion as an error when the turn stop reason is rate_limit', () => {
    const lane = new AcpTimelineTranslator({
      sessionId: 'root',
      dialect: GROK_ACP_DIALECT,
      agentName: 'Grok'
    })
    lane.openPrompt('prompt-1', 1)
    const events = lane.notification(
      'session/update',
      {
        sessionId: 'root',
        update: {
          sessionUpdate: 'turn_completed',
          prompt_id: 'prompt-1',
          stop_reason: 'rate_limit',
          agent_result: EXHAUSTED
        }
      },
      2
    )
    const row = statusRow(events)
    expect(row?.tone).toBe('error')
    expect(row?.text).toBe(GROK_AUTH_RECOVERY_EXHAUSTED_DETAIL)
    expect(row?.failure).toBeUndefined()
    expect(lane.failures.takeSessionLoss()?.message).toBe(EXHAUSTED)
  })
})
