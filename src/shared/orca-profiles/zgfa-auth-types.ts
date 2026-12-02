import type { OrcaProfileAuthStatus, OrcaProfileSummary } from './orca-profiles'

export type ZgfaAuthUser = {
  id: number
  uid: number
  phone: string
  name: string
  avatar: string | null
  type: 'user' | 'admin'
}

export type ZgfaPasswordLoginArgs = {
  phone: string
  password: string
}

export type ZgfaSmsSendArgs = {
  phone: string
  purpose: 'login' | 'bind'
}

export type ZgfaSmsLoginArgs = {
  phone: string
  smsCode: string
  inviteCode?: string
}

export type ZgfaWechatPollArgs = {
  state: string
}

export type ZgfaWechatBindArgs = {
  bindToken: string
  phone: string
  smsCode: string
  inviteCode?: string
}

export type ZgfaAuthSuccessPayload = {
  ok: true
  auth: OrcaProfileAuthStatus
  activeProfileId: string
  profiles: OrcaProfileSummary[]
  user: ZgfaAuthUser
}

export type ZgfaAuthErrorPayload = {
  ok: false
  code: string
  message: string
}

export type ZgfaAuthActionResult = ZgfaAuthSuccessPayload | ZgfaAuthErrorPayload

export type ZgfaSmsSendResult =
  | { ok: true; expiresIn: number }
  | ZgfaAuthErrorPayload

export type ZgfaWechatQrResult =
  | { ok: true; qrUrl: string; state: string; expiresAt: number }
  | ZgfaAuthErrorPayload

export type ZgfaWechatPollResult =
  | { ok: true; status: 'pending' }
  | {
      ok: true
      status: 'need_bind'
      bindToken: string
      nickname: string
      avatar: string
    }
  | ({ ok: true; status: 'success' } & Omit<ZgfaAuthSuccessPayload, 'ok'>)
  | ZgfaAuthErrorPayload
