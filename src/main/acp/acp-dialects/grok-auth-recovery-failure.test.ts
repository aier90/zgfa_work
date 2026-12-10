import { beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  GrokAuthReadResult,
  GrokAuthSession
} from '../../rate-limits/providers/grok/grok-auth'
import { AcpTimelineTranslator } from '../timeline/acp-timeline-translator'
import { GROK_ACP_DIALECT } from './grok-dialect'
import {
  GROK_AUTH_RECOVERY_EXHAUSTED_DETAIL,
  grokAuthRecoveryFailure,
  grokAuthRecoveryNeedsSignIn,
  isGrokAuthRecoveryExhausted
} from './grok-auth-recovery-failure'

const readGrokAuthSession = vi.hoisted(() => vi.fn<() => GrokAuthReadResult>())

vi.mock(import('../../rate-limits/providers/grok/grok-auth'), async (importOriginal) => {
  const actual = await importOriginal()
  return { ...actual, readGrokAuthSession }
})

const EXHAUSTED =
  'Auth recovery succeeded but 4 authenticated inference requests were still rejected (401); giving up after 3 retries.'

function session(expiresAtMs: number | null): GrokAuthSession {
  return {
    accessToken: 'token',
    userId: null,
    email: 'a@b.c',
    teamId: null,
    expiresAtMs,
    oidcClientId: null
  }
}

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
  })

  it('asks for sign-in when the local token is missing, expired, or Cursor-issued', () => {
    expect(grokAuthRecoveryNeedsSignIn({ status: 'missing' })).toBe(true)
    expect(
      grokAuthRecoveryNeedsSignIn({ status: 'error', error: 'Unable to read Grok auth file' })
    ).toBe(false)
    expect(
      grokAuthRecoveryNeedsSignIn({ status: 'ok', session: session(Date.now() - 60_000) })
    ).toBe(true)
    expect(
      grokAuthRecoveryNeedsSignIn({
        status: 'ok',
        session: session(Date.now() + 3_600_000),
        cursorIssued: true
      })
    ).toBe(true)
    expect(
      grokAuthRecoveryNeedsSignIn({ status: 'ok', session: session(Date.now() + 3_600_000) })
    ).toBe(false)
  })

  it('keeps the English line and names a fresh token as a credential race, not a sign-out', () => {
    const failure = grokAuthRecoveryFailure(EXHAUSTED, () => ({
      status: 'ok',
      session: session(Date.now() + 3_600_000)
    }))
    expect(failure).toEqual({
      failureDetail: GROK_AUTH_RECOVERY_EXHAUSTED_DETAIL,
      failureFrame: EXHAUSTED
    })
  })

  it('does not claim signed-out when auth.json cannot be read', () => {
    const thrown = grokAuthRecoveryFailure(EXHAUSTED, () => {
      throw new Error('disk')
    })
    const unreadable = grokAuthRecoveryFailure(EXHAUSTED, () => ({
      status: 'error',
      error: 'Unable to read Grok auth file'
    }))
    expect(thrown?.failureDetail).toBe(GROK_AUTH_RECOVERY_EXHAUSTED_DETAIL)
    expect(thrown?.notSignedIn).toBeUndefined()
    expect(unreadable?.failureDetail).toBe(GROK_AUTH_RECOVERY_EXHAUSTED_DETAIL)
    expect(unreadable?.notSignedIn).toBeUndefined()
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

  it('shows the Chinese cause, keeps the English line, and retires the child when the token is still fresh', () => {
    readGrokAuthSession.mockReturnValue({
      status: 'ok',
      session: session(Date.now() + 3_600_000)
    })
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

  it('marks notSignedIn when auth.json has no usable xAI token', () => {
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
    expect(row?.failure?.kind).toBe('notSignedIn')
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
    readGrokAuthSession.mockReturnValue({
      status: 'ok',
      session: session(Date.now() + 3_600_000)
    })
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
