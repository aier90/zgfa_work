import { useCallback, useEffect, useState } from 'react'
import type { SshTarget } from '../../../../shared/remote-runtime/ssh/ssh-types'
import type { ZgfaCloudEcsInstance } from '../../../../shared/remote-runtime/ssh/zgfa-cloud-ecs-types'

export type ZgfaCloudHostPoolState = {
  targets: SshTarget[]
  cloudInstances: ZgfaCloudEcsInstance[]
  loading: boolean
  cloudError: string | null
  importingId: number | null
  refresh: () => Promise<void>
  findImportedTarget: (instance: ZgfaCloudEcsInstance) => SshTarget | undefined
  ensureImportedTarget: (instance: ZgfaCloudEcsInstance) => Promise<SshTarget | null>
}

export function useZgfaCloudHostPool(): ZgfaCloudHostPoolState {
  const [targets, setTargets] = useState<SshTarget[]>([])
  const [cloudInstances, setCloudInstances] = useState<ZgfaCloudEcsInstance[]>([])
  const [loading, setLoading] = useState(true)
  const [cloudError, setCloudError] = useState<string | null>(null)
  const [importingId, setImportingId] = useState<number | null>(null)

  const refresh = useCallback(async () => {
    setLoading(true)
    setCloudError(null)
    try {
      const [localTargets, cloudRes] = await Promise.all([
        window.api.ssh.listTargets().catch(() => [] as SshTarget[]),
        window.api.ssh.listZgfaCloudHosts().catch(() => ({
          ok: false as const,
          code: 'unavailable',
          message: '暂时无法拉取众高云主机列表'
        }))
      ])
      setTargets(localTargets)
      if (cloudRes.ok) {
        setCloudInstances(cloudRes.instances.filter((item) => !item.isWindows))
      } else {
        setCloudInstances([])
        setCloudError(cloudRes.message)
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const findImportedTarget = useCallback(
    (instance: ZgfaCloudEcsInstance): SshTarget | undefined => {
      const keySuffix = `ecs-${instance.id}.pem`
      return targets.find(
        (t) =>
          (t.identityFile && t.identityFile.replace(/\\/g, '/').endsWith(keySuffix)) ||
          (instance.publicIp &&
            t.host === instance.publicIp &&
            t.username === instance.loginUser &&
            (t.port || 22) === (instance.loginPort || 22))
      )
    },
    [targets]
  )

  const ensureImportedTarget = useCallback(
    async (instance: ZgfaCloudEcsInstance): Promise<SshTarget | null> => {
      const existing = findImportedTarget(instance)
      const keySuffix = `ecs-${instance.id}.pem`
      const hasMatchingManagedKey =
        Boolean(existing?.identityFile?.replace(/\\/g, '/').endsWith(keySuffix)) &&
        existing?.host === instance.publicIp &&
        existing?.username === instance.loginUser &&
        (existing?.port || 22) === (instance.loginPort || 22)
      if (existing && (!instance.hasManagedKey || hasMatchingManagedKey)) {
        return existing
      }
      setImportingId(instance.id)
      setCloudError(null)
      try {
        const res =
          instance.hasManagedKey && instance.loginAuth === 'key'
            ? await window.api.ssh.importZgfaCloudHost({ instanceId: instance.id })
            : await window.api.ssh.upgradeAndImportZgfaCloudHost({ instanceId: instance.id })
        if (!res.ok) {
          setCloudError(res.message)
          return null
        }
        const nextTargets = await window.api.ssh.listTargets().catch(() => targets)
        setTargets(nextTargets)
        return res.target
      } finally {
        setImportingId(null)
      }
    },
    [findImportedTarget, targets]
  )

  return {
    targets,
    cloudInstances,
    loading,
    cloudError,
    importingId,
    refresh,
    findImportedTarget,
    ensureImportedTarget
  }
}
