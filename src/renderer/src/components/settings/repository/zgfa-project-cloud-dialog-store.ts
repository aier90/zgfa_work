import { useSyncExternalStore } from 'react'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { ProjectZgfaCloudBinding } from '../../../../../shared/remote-runtime/ssh/zgfa-cloud-ssh-bindings-types'

type Snapshot = {
  openRepo: Repo | null
  bindings: ReadonlyMap<string, ProjectZgfaCloudBinding>
  loaded: boolean
}

let snapshot: Snapshot = {
  openRepo: null,
  bindings: new Map(),
  loaded: false
}

const listeners = new Set<() => void>()
let loadPromise: Promise<void> | null = null

function emit(): void {
  for (const listener of listeners) {
    listener()
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  if (!snapshot.loaded && !loadPromise) {
    void refreshZgfaProjectCloudBindings()
  }
  return () => {
    listeners.delete(listener)
  }
}

function getSnapshot(): Snapshot {
  return snapshot
}

export async function refreshZgfaProjectCloudBindings(): Promise<void> {
  if (loadPromise) {
    return loadPromise
  }
  loadPromise = (async () => {
    try {
      const list = await window.api.ssh.listProjectCloudBindings().catch(() => [])
      const next = new Map<string, ProjectZgfaCloudBinding>()
      for (const item of list) {
        next.set(item.repoId, item)
      }
      snapshot = { ...snapshot, bindings: next, loaded: true }
      emit()
    } finally {
      loadPromise = null
    }
  })()
  return loadPromise
}

export function setZgfaProjectCloudBindingCached(
  repoId: string,
  binding: ProjectZgfaCloudBinding | null
): void {
  const next = new Map(snapshot.bindings)
  if (binding) {
    next.set(repoId, binding)
  } else {
    next.delete(repoId)
  }
  snapshot = { ...snapshot, bindings: next, loaded: true }
  emit()
}

export function openZgfaProjectCloudDialog(repo: Repo): void {
  snapshot = { ...snapshot, openRepo: repo }
  emit()
  void refreshZgfaProjectCloudBindings()
}

export function closeZgfaProjectCloudDialog(): void {
  if (!snapshot.openRepo) {
    return
  }
  snapshot = { ...snapshot, openRepo: null }
  emit()
}

export function useZgfaProjectCloudDialogRepo(): Repo | null {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot).openRepo
}

export function useZgfaProjectCloudBinding(repoId: string): ProjectZgfaCloudBinding | null {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot).bindings.get(repoId) ?? null
}
