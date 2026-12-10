import type { AcpDialectNotification, AcpHookBlock, AcpTurnEnding } from './acp-dialect'
import {
  isGrokAccessTokenFresh,
  readGrokAuthSession,
  type GrokAuthReadResult
} from '../../rate-limits/providers/grok/grok-auth'

/** Shown on the failure row. The CLI's English line stays under Details. */
export const GROK_AUTH_RECOVERY_EXHAUSTED_DETAIL =
  'Grok 推理凭证被拒绝（401），不是业务 MCP 故障。多个 Grok Bot 同时跑长任务时会抢同一份登录状态。请为并发 Bot 配置 XAI_API_KEY，或为每个 Bot 使用独立的 GROK_HOME。'

export type GrokPresentedFailure = {
  failureDetail: string
  failureFrame?: string
  notSignedIn?: true
}

type GrokSessionLoss = {
  failure: Pick<AcpTurnEnding, 'stopReason' | 'failureDetail' | 'failureFrame' | 'notSignedIn'>
}

/** Grok's own auth refresh still received HTTP 401 on the model call. */
export function isGrokAuthRecoveryExhausted(message: string): boolean {
  return (
    /authenticated inference requests were still rejected\s*\(401\)/i.test(message) ||
    (/auth recovery succeeded/i.test(message) && /\(401\)/.test(message))
  )
}

/** Missing, expired, or Cursor-issued local auth cannot serve another turn. */
export function grokAuthRecoveryNeedsSignIn(read: GrokAuthReadResult): boolean {
  if (read.status === 'missing') {
    return true
  }
  if (read.status !== 'ok') {
    return false
  }
  return read.cursorIssued === true || !isGrokAccessTokenFresh(read.session)
}

export function grokAuthRecoveryFailure(
  message: string,
  read: () => GrokAuthReadResult = readGrokAuthSession
): GrokPresentedFailure | undefined {
  const frame = message.trim()
  if (!isGrokAuthRecoveryExhausted(frame)) {
    return undefined
  }
  let notSignedIn = false
  try {
    notSignedIn = grokAuthRecoveryNeedsSignIn(read())
  } catch {
    notSignedIn = false
  }
  return {
    failureDetail: GROK_AUTH_RECOVERY_EXHAUSTED_DETAIL,
    failureFrame: frame,
    ...(notSignedIn ? { notSignedIn: true as const } : {})
  }
}

/** Rewrite a failed-turn detail when it is this 401; leave every other detail unchanged. */
export function grokPresentedFailure(
  raw: string | undefined,
  read?: () => GrokAuthReadResult
): GrokPresentedFailure | undefined {
  if (!raw) {
    return undefined
  }
  const recovered = read ? grokAuthRecoveryFailure(raw, read) : grokAuthRecoveryFailure(raw)
  return recovered ?? { failureDetail: raw }
}

/** A 401 exhaustion must ride on `failure` so the turn settlement retires the child. */
export function grokSessionLossFailure(
  presented: GrokPresentedFailure | undefined
): GrokSessionLoss | undefined {
  if (!presented?.failureFrame) {
    return undefined
  }
  return {
    failure: {
      stopReason: 'error',
      failureDetail: presented.failureDetail,
      failureFrame: presented.failureFrame,
      ...(presented.notSignedIn ? { notSignedIn: true as const } : {})
    }
  }
}

/** A failed retry: 401 exhaustion retires the child; any other retry stays a detail. */
export function grokRetryMapping(
  message: string | undefined,
  read?: () => GrokAuthReadResult
): GrokSessionLoss | { failureDetail: string } | undefined {
  const trimmed = message?.trim()
  if (!trimmed) {
    return undefined
  }
  const presented = grokPresentedFailure(trimmed, read)
  if (!presented) {
    return undefined
  }
  // Keep the agent's own spacing on an ordinary retry. A 401 frame is the trimmed sentence.
  return grokSessionLossFailure(presented) ?? { failureDetail: message ?? trimmed }
}

const FAILED_STOP_REASONS = ['error', 'rate_limit']

function failedTurnDetail(
  stopReason: string,
  result: string | null | undefined
): string | undefined {
  return FAILED_STOP_REASONS.includes(stopReason) && result?.trim() ? result : undefined
}

type GrokTurnCompletion = {
  stop_reason: string
  elapsed_ms?: number
  agent_result?: string | null
}

type GrokMappedTurn = Pick<
  Extract<AcpDialectNotification, { disposition: 'map' }>,
  'end' | 'failure' | 'failureDetail'
>

/** `prompt_complete` may repeat a turn ending. A 401 still retires the child. */
export function grokPromptCompleteFailure(
  stopReason: string,
  agentResult: string | null | undefined
): GrokSessionLoss {
  const presented = grokPresentedFailure(failedTurnDetail(stopReason, agentResult))
  return (
    grokSessionLossFailure(presented) ?? {
      failure: {
        stopReason,
        ...(presented ? { failureDetail: presented.failureDetail } : {})
      }
    }
  )
}

/**
 * One notice carries the loss. A turn_completed 401 wins over a retry on the same frame,
 * and that turn ends as an error so a rate-limit stop cannot replace the auth row.
 */
export function grokCompletionMapping(
  completion: GrokTurnCompletion | undefined,
  hook: AcpHookBlock | undefined,
  retryMessage: string | undefined
): GrokMappedTurn {
  const presented = completion
    ? grokPresentedFailure(failedTurnDetail(completion.stop_reason, completion.agent_result))
    : undefined
  const loss = grokSessionLossFailure(presented)
  return {
    ...(completion
      ? {
          end: {
            stopReason: loss ? 'error' : completion.stop_reason,
            durationMs: completion.elapsed_ms,
            ...(presented
              ? {
                  failureDetail: presented.failureDetail,
                  ...(presented.failureFrame ? { failureFrame: presented.failureFrame } : {})
                }
              : {}),
            ...(hook ? { hookBlock: hook } : {})
          }
        }
      : {}),
    ...(loss ?? grokRetryMapping(retryMessage))
  }
}
