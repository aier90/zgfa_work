import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { AcpAgentError, acpErrorDataWords } from '../transport/acp-errors'
import type { AcpDialectNotification, AcpHookBlock, AcpTurnEnding } from './acp-dialect'

/** Shown on the failure row. The CLI's English line stays under Details. */
export const GROK_AUTH_RECOVERY_EXHAUSTED_DETAIL =
  'Grok 尝试恢复认证后，推理请求仍返回 401。这条会话不能再续上，下一次发送会新开一个 Grok 会话。请核对这个 Bot 的登录或 API 密钥。'

export type GrokPresentedFailure = {
  failureDetail: string
  failureFrame?: string
}

type GrokSessionLoss = {
  failure: Pick<AcpTurnEnding, 'stopReason' | 'failureDetail' | 'failureFrame'>
}

/** Grok's own auth refresh still received HTTP 401 on the model call. */
export function isGrokAuthRecoveryExhausted(message: string): boolean {
  return /\bauthenticated inference requests were still rejected\s*\(401\)/i.test(message)
}

const promptErrorDataSchema = lazyZodSchema(() => z.looseObject({ message: z.string() }))

/** The saved Grok session cannot be resumed after this loss. */
export function grokLostSessionIsUnusable(error: Error): boolean {
  if (error instanceof AcpAgentError && grokAuthErrorFrame(error) !== undefined) {
    return true
  }
  return isGrokAuthRecoveryExhausted(error.message)
}

export function grokAuthErrorFrame(error: AcpAgentError): string | undefined {
  return [
    promptErrorDataSchema.safeParse(error.data).data?.message,
    acpErrorDataWords(error.data),
    error.message
  ].find((line): line is string => typeof line === 'string' && isGrokAuthRecoveryExhausted(line))
}

export function grokPromptErrorDetail(error: AcpAgentError): string | undefined {
  return grokAuthErrorFrame(error)
    ? GROK_AUTH_RECOVERY_EXHAUSTED_DETAIL
    : promptErrorDataSchema.safeParse(error.data).data?.message
}

/** Rewrite a failed-turn detail when it is this 401; leave every other detail unchanged. */
function grokPresentedFailure(raw: string | undefined): GrokPresentedFailure | undefined {
  if (!raw) {
    return undefined
  }
  const frame = raw.trim()
  return isGrokAuthRecoveryExhausted(frame)
    ? { failureDetail: GROK_AUTH_RECOVERY_EXHAUSTED_DETAIL, failureFrame: frame }
    : { failureDetail: raw }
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
      failureFrame: presented.failureFrame
    }
  }
}

/** A failed retry: 401 exhaustion retires the child; any other retry stays a detail. */
function grokRetryMapping(
  message: string | undefined
): GrokSessionLoss | { failureDetail: string } | undefined {
  const trimmed = message?.trim()
  if (!trimmed) {
    return undefined
  }
  const presented = grokPresentedFailure(trimmed)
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
