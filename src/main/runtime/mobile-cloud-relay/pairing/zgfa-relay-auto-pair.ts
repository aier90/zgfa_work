import { hostname } from 'node:os'
import type { OrcaRuntimeRpcServer } from '../../rpc/server/runtime-rpc'
import type {
  ZgfaAutoPairRequest,
  ZgfaAutoPairResponse
} from '../control-channel/relay-control-client-options'

export function sendZgfaHostMeta(
  appVersion: string,
  send: (payload: Record<string, unknown>) => void
): void {
  send({
    type: 'zgfa-host-meta',
    hostName: hostname(),
    platform: process.platform,
    appVersion,
    autoPairSupported: true
  })
}

export function createZgfaAutoPairResponder(
  runtimeRpc: OrcaRuntimeRpcServer
): (request: ZgfaAutoPairRequest) => Promise<ZgfaAutoPairResponse> {
  let queue: Promise<unknown> = Promise.resolve()
  return ({ deviceName }) => {
    const run = async (): Promise<ZgfaAutoPairResponse> => {
      const offer = await runtimeRpc.createMobilePairingOffer({
        connectionMode: 'automatic',
        exposure: 'as-bound',
        rotate: true,
        name: deviceName?.trim() || '众高移动端'
      })
      if (!offer.available) {
        return { ok: false, error: offer.reason, message: offer.guidance }
      }
      return { ok: true, pairingUrl: offer.pairingUrl, hostName: hostname() }
    }
    const result = queue.then(run, run)
    queue = result.then(
      () => undefined,
      () => undefined
    )
    return result
  }
}

export function dispatchZgfaAutoPairMessage(
  message: Record<string, unknown>,
  onAutoPairRequest: ((request: ZgfaAutoPairRequest) => Promise<ZgfaAutoPairResponse>) | undefined,
  reply: (payload: Record<string, unknown>) => void
): boolean {
  if (
    message.type !== 'zgfa-auto-pair-request' ||
    typeof message.reqId !== 'string' ||
    !onAutoPairRequest
  ) {
    return false
  }
  const reqId = message.reqId
  const deviceName = typeof message.deviceName === 'string' ? message.deviceName : undefined
  void onAutoPairRequest({ reqId, deviceName })
    .catch(
      (error): ZgfaAutoPairResponse => ({
        ok: false,
        error: 'auto_pair_failed',
        message: error instanceof Error ? error.message : String(error)
      })
    )
    .then((result) => reply({ type: 'zgfa-auto-pair-response', reqId, ...result }))
  return true
}
