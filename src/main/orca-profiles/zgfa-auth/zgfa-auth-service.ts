import type {
  OrcaProfileCloudSummary,
  RefreshCurrentOrcaProfileAuthResult
} from '../../../shared/orca-profiles/orca-profiles'
import type {
  ZgfaAuthActionResult,
  ZgfaAuthUser,
  ZgfaPasswordLoginArgs,
  ZgfaSmsLoginArgs,
  ZgfaSmsSendArgs,
  ZgfaSmsSendResult,
  ZgfaWechatBindArgs,
  ZgfaWechatPollArgs,
  ZgfaWechatPollResult,
  ZgfaWechatQrResult
} from '../../../shared/orca-profiles/zgfa-auth-types'
import { ensureActiveOrcaProfile } from '../profile-index-store'
import { getOrcaProfileAuthStatusFromProfile } from '../cloud-auth/profile-cloud-auth-status'
import { linkOrcaProfileToCloud, unlinkOrcaProfileFromCloud } from '../cloud-auth/profile-cloud-index'
import {
  readCloudSession,
  signInCloudSession,
  signOutCloudSession
} from '../cloud-session/profile-cloud-session-owner'
import type { OrcaCloudSessionExchangeResponse } from '../cloud-session/profile-cloud-session-exchange'
import {
  zgfaBindWechatPhone,
  zgfaCreateWechatQr,
  zgfaFetchCurrentUser,
  zgfaPasswordLogin,
  zgfaPollWechatStatus,
  zgfaSendSmsCode,
  zgfaTouchTokenRenewal,
  zgfaVerifySmsLogin
} from './zgfa-auth-client'
import { buildZgfaDeviceMeta, ZGFA_TOKEN_LIFETIME_MS } from './zgfa-auth-config'

function zgfaUserToCloudSummary(user: ZgfaAuthUser, existingLinkedAt?: number): OrcaProfileCloudSummary {
  const fallbackName = user.name || (user.phone ? user.phone : `ZGFA${user.uid}`)
  const secondary = user.phone || `UID ${user.uid}`
  return {
    cloudProfileId: `zgfa:${user.uid}`,
    userId: String(user.id),
    email: secondary,
    displayName: fallbackName,
    ...(user.avatar ? { avatarUrl: user.avatar } : {}),
    zgfaUid: user.uid,
    linkedAt: existingLinkedAt ?? Date.now()
  }
}

function commitZgfaLogin(
  userDataPath: string,
  user: ZgfaAuthUser,
  token: string
): ZgfaAuthActionResult {
  const active = ensureActiveOrcaProfile(userDataPath)
  const cloud = zgfaUserToCloudSummary(user, active.profile.cloud?.linkedAt)
  const exchange: OrcaCloudSessionExchangeResponse = {
    accessToken: token,
    refreshToken: token,
    expiresAt: Date.now() + ZGFA_TOKEN_LIFETIME_MS,
    cloud,
    capabilities: { flags: { 'relay.use': true }, refreshedAt: Date.now() }
  }
  signInCloudSession(active.profile.id, userDataPath, exchange)
  const list = linkOrcaProfileToCloud(active.profile.id, cloud, userDataPath)
  const auth = getOrcaProfileAuthStatusFromProfile(ensureActiveOrcaProfile(userDataPath), userDataPath)
  return {
    ok: true,
    auth,
    activeProfileId: list.activeProfileId,
    profiles: list.profiles,
    user
  }
}

export async function loginZgfaWithPassword(
  userDataPath: string,
  args: ZgfaPasswordLoginArgs
): Promise<ZgfaAuthActionResult> {
  const active = ensureActiveOrcaProfile(userDataPath)
  const deviceMeta = buildZgfaDeviceMeta(userDataPath, active.profile.id)
  const res = await zgfaPasswordLogin(args.phone.trim(), args.password, deviceMeta)
  if (!res.ok) {
    return { ok: false, code: res.code, message: res.message }
  }
  return commitZgfaLogin(userDataPath, res.data.user, res.data.token)
}

export async function sendZgfaSmsCode(args: ZgfaSmsSendArgs): Promise<ZgfaSmsSendResult> {
  const res = await zgfaSendSmsCode(args.phone.trim(), args.purpose)
  if (!res.ok) {
    return { ok: false, code: res.code, message: res.message }
  }
  return { ok: true, expiresIn: res.data.expiresIn }
}

export async function loginZgfaWithSms(
  userDataPath: string,
  args: ZgfaSmsLoginArgs
): Promise<ZgfaAuthActionResult> {
  const active = ensureActiveOrcaProfile(userDataPath)
  const deviceMeta = buildZgfaDeviceMeta(userDataPath, active.profile.id)
  const res = await zgfaVerifySmsLogin(
    args.phone.trim(),
    args.smsCode.trim(),
    deviceMeta,
    args.inviteCode
  )
  if (!res.ok) {
    return { ok: false, code: res.code, message: res.message }
  }
  return commitZgfaLogin(userDataPath, res.data.user, res.data.token)
}

export async function createZgfaWechatQr(userDataPath: string): Promise<ZgfaWechatQrResult> {
  const active = ensureActiveOrcaProfile(userDataPath)
  const deviceMeta = buildZgfaDeviceMeta(userDataPath, active.profile.id)
  const res = await zgfaCreateWechatQr(deviceMeta)
  if (!res.ok) {
    return { ok: false, code: res.code, message: res.message }
  }
  return {
    ok: true,
    qrUrl: res.data.qrUrl,
    state: res.data.state,
    expiresAt: res.data.expiresAt
  }
}

export async function pollZgfaWechatStatus(
  userDataPath: string,
  args: ZgfaWechatPollArgs
): Promise<ZgfaWechatPollResult> {
  const res = await zgfaPollWechatStatus(args.state.trim())
  if (!res.ok) {
    return { ok: false, code: res.code, message: res.message }
  }
  if (res.data.status === 'pending') {
    return { ok: true, status: 'pending' }
  }
  if (res.data.status === 'need_bind') {
    return {
      ok: true,
      status: 'need_bind',
      bindToken: res.data.bindToken,
      nickname: res.data.nickname,
      avatar: res.data.avatar
    }
  }
  const committed = commitZgfaLogin(userDataPath, res.data.user, res.data.token)
  if (!committed.ok) {
    return committed
  }
  return {
    ok: true,
    status: 'success',
    auth: committed.auth,
    activeProfileId: committed.activeProfileId,
    profiles: committed.profiles,
    user: committed.user
  }
}

export async function bindZgfaWechatPhone(
  userDataPath: string,
  args: ZgfaWechatBindArgs
): Promise<ZgfaAuthActionResult> {
  const res = await zgfaBindWechatPhone(
    args.bindToken.trim(),
    args.phone.trim(),
    args.smsCode.trim(),
    args.inviteCode
  )
  if (!res.ok) {
    return { ok: false, code: res.code, message: res.message }
  }
  return commitZgfaLogin(userDataPath, res.data.user, res.data.token)
}

export async function refreshZgfaAuthSession(
  userDataPath: string
): Promise<RefreshCurrentOrcaProfileAuthResult> {
  const active = ensureActiveOrcaProfile(userDataPath)
  const auth = () => getOrcaProfileAuthStatusFromProfile(ensureActiveOrcaProfile(userDataPath), userDataPath)
  if (!active.profile.cloud) {
    return { status: 'local', auth: auth() }
  }
  const stored = readCloudSession(active.profile.id, userDataPath)
  if (stored.status !== 'found' || !stored.session.accessToken) {
    return { status: 'reconnect-required', auth: auth() }
  }
  const token = stored.session.accessToken
  const me = await zgfaFetchCurrentUser(token)
  if (!me.ok) {
    // Keep local session intact on transient network failure so offline users are not abruptly logged out.
    return { status: 'failed', auth: auth(), error: me.message }
  }
  if (!me.data.user) {
    signOutCloudSession(active.profile.id, userDataPath)
    unlinkOrcaProfileFromCloud(active.profile.id, userDataPath)
    return { status: 'reconnect-required', auth: auth() }
  }
  void zgfaTouchTokenRenewal(token)
  const cloud = zgfaUserToCloudSummary(me.data.user, active.profile.cloud.linkedAt)
  const list = linkOrcaProfileToCloud(active.profile.id, cloud, userDataPath)
  return {
    status: 'refreshed',
    auth: auth(),
    activeProfileId: list.activeProfileId,
    profiles: list.profiles
  }
}
