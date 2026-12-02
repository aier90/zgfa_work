import type { SshRepoReadoption, SshTarget } from './ssh-types'

export type ZgfaCloudEcsInstance = {
  id: number
  instanceName: string
  regionId: string
  regionName: string
  imageName: string
  isWindows: boolean
  flavorCpu: number
  flavorRam: number
  bandwidth: number
  publicIp: string
  privateIp: string
  loginUser: string
  loginPort: number
  loginAuth: 'key' | 'password'
  keySource: string
  keyStatus: string
  loginKeyFp: string
  hasManagedKey: boolean
  status: string
  expireTime: string | null
}

export type ZgfaCloudEcsListResult =
  | {
      ok: true
      vaultReady: boolean
      instances: ZgfaCloudEcsInstance[]
    }
  | {
      ok: false
      code: string
      message: string
    }

export type ZgfaCloudEcsImportArgs = {
  instanceId: number
}

export type ZgfaCloudEcsImportResult =
  | {
      ok: true
      target: SshTarget
      repoReadoptions: SshRepoReadoption[]
      upgradedToKey: boolean
      identityFile: string
      updatedExisting: boolean
      message?: string
    }
  | {
      ok: false
      code: string
      message: string
    }
