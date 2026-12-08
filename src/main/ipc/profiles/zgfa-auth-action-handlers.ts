import type { OrcaAccountService } from '../../orca-profiles/orca-account-service'
import type { IpcHandleRegistrar } from '../lazy-ipc-handle-group'

function asRecord(rawArgs: unknown): Record<string, unknown> {
  return typeof rawArgs === 'object' && rawArgs !== null ? (rawArgs as Record<string, unknown>) : {}
}

export function registerZgfaAuthActionHandlers(
  ipc: IpcHandleRegistrar,
  orcaAccount: OrcaAccountService
): void {
  ipc.handle('orcaProfiles:zgfaLoginPassword', async (_event, rawArgs: unknown) => {
    const record = asRecord(rawArgs)
    return orcaAccount.zgfaLoginPassword({
      phone: typeof record.phone === 'string' ? record.phone : '',
      password: typeof record.password === 'string' ? record.password : ''
    })
  })

  ipc.handle('orcaProfiles:zgfaSendSms', async (_event, rawArgs: unknown) => {
    const record = asRecord(rawArgs)
    const purpose = record.purpose === 'bind' ? 'bind' : 'login'
    return orcaAccount.zgfaSendSms({
      phone: typeof record.phone === 'string' ? record.phone : '',
      purpose
    })
  })

  ipc.handle('orcaProfiles:zgfaLoginSms', async (_event, rawArgs: unknown) => {
    const record = asRecord(rawArgs)
    return orcaAccount.zgfaLoginSms({
      phone: typeof record.phone === 'string' ? record.phone : '',
      smsCode: typeof record.smsCode === 'string' ? record.smsCode : '',
      inviteCode: typeof record.inviteCode === 'string' ? record.inviteCode : undefined
    })
  })

  ipc.handle('orcaProfiles:zgfaCreateWechatQr', async () => orcaAccount.zgfaCreateWechatQr())

  ipc.handle('orcaProfiles:zgfaPollWechatStatus', async (_event, rawArgs: unknown) => {
    const record = asRecord(rawArgs)
    return orcaAccount.zgfaPollWechatStatus({
      state: typeof record.state === 'string' ? record.state : ''
    })
  })

  ipc.handle('orcaProfiles:zgfaBindWechatPhone', async (_event, rawArgs: unknown) => {
    const record = asRecord(rawArgs)
    return orcaAccount.zgfaBindWechatPhone({
      bindToken: typeof record.bindToken === 'string' ? record.bindToken : '',
      phone: typeof record.phone === 'string' ? record.phone : '',
      smsCode: typeof record.smsCode === 'string' ? record.smsCode : '',
      inviteCode: typeof record.inviteCode === 'string' ? record.inviteCode : undefined
    })
  })
}
