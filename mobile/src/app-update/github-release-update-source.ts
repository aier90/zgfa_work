import * as z from 'zod'
import { compareAppVersions } from '../../../src/shared/app-lifecycle/identity/app-version'
import type { AppUpdateCheckResult, AppUpdateSource } from './app-update-source'
import { isNewerReleaseVersion } from './app-update-source'

const REPO_API = 'https://api.github.com/repos/aier90/zgfa_work'
const ZGFA_ANDROID_VERSION_URL = 'https://m.zgfa.com/download/android/version.json'
const ZGFA_ANDROID_APK_URL = 'https://m.zgfa.com/downloads/zgfa-mobile-android.apk'
// Use tag refs: newest-first release/Atom windows can fill with desktop releases and hide mobile updates; Android releases all carry prerelease flag.
export const ANDROID_RELEASE_TAG_PREFIX = 'android-v'
export const RETIRED_ANDROID_RELEASE_TAG_PREFIX = 'mobile-android-v'
// Probe bounded older candidates: workflow tags before APK build, so failed build can leave unpublished tag.
const MAX_RELEASE_PROBES = 3

type Fetch = typeof fetch

const zgfaAndroidVersionSchema = z.looseObject({
  version: z.string(),
  url: z.string().optional(),
  apkUrl: z.string().optional()
})

const tagRefsSchema = z.array(z.looseObject({ ref: z.string() }))
const installableReleaseSchema = z.looseObject({
  draft: z.literal(false),
  html_url: z.string(),
  assets: z.array(z.looseObject({ name: z.string(), browser_download_url: z.string().optional() }))
})

export type InstallableRelease = {
  readonly version: string
  readonly pageUrl: string
  readonly apkUrl: string | null
}

/** Versions named by the tag refs GitHub returns for the prefix. */
export function parseTagVersions(refs: unknown, tagPrefix: string): string[] {
  const prefix = `refs/tags/${tagPrefix}`
  return tagRefsSchema
    .parse(refs)
    .filter(({ ref }) => ref.startsWith(prefix))
    .map(({ ref }) => ref.slice(prefix.length))
}

function installableRelease(version: string, release: unknown): InstallableRelease | null {
  const parsed = installableReleaseSchema.safeParse(release)
  const apk = parsed.success
    ? parsed.data.assets.find((asset) => asset.name.endsWith('.apk'))
    : null
  return parsed.success && apk
    ? { version, pageUrl: parsed.data.html_url, apkUrl: apk.browser_download_url ?? null }
    : null
}

/** The newest published release under the tag prefix that carries an APK, or null. */
export async function findNewestInstallableRelease(
  fetchImpl: Fetch,
  tagPrefix: string,
  signal: AbortSignal,
  isCandidate: (version: string) => boolean = () => true
): Promise<InstallableRelease | null> {
  const refsReply = await fetchImpl(`${REPO_API}/git/matching-refs/tags/${tagPrefix}`, { signal })
  if (!refsReply.ok) {
    throw new Error(`tag refs HTTP ${refsReply.status}`)
  }
  const candidates = parseTagVersions(await refsReply.json(), tagPrefix)
    .filter(isCandidate)
    .sort((left, right) => compareAppVersions(right, left))
    .slice(0, MAX_RELEASE_PROBES)
  for (const version of candidates) {
    const releaseReply = await fetchImpl(
      `${REPO_API}/releases/tags/${encodeURIComponent(`${tagPrefix}${version}`)}`,
      { signal }
    )
    if (releaseReply.status === 404) {
      continue
    }
    if (!releaseReply.ok) {
      throw new Error(`release HTTP ${releaseReply.status}`)
    }
    const release = installableRelease(version, await releaseReply.json())
    if (release) {
      return release
    }
  }
  return null
}

export function createGithubReleaseUpdateSource(
  fetchImpl: Fetch,
  tagPrefix: string
): AppUpdateSource {
  return {
    async check(installedVersion, signal): Promise<AppUpdateCheckResult> {
      const release = await findNewestInstallableRelease(fetchImpl, tagPrefix, signal, (version) =>
        isNewerReleaseVersion(version, installedVersion)
      )
      return release
        ? { kind: 'available', version: release.version, url: release.apkUrl ?? release.pageUrl }
        : { kind: 'current' }
    }
  }
}

export function createZgfaAndroidUpdateSource(
  fetchImpl: Fetch,
  tagPrefix: string = ANDROID_RELEASE_TAG_PREFIX
): AppUpdateSource {
  const githubFallback = createGithubReleaseUpdateSource(fetchImpl, tagPrefix)
  return {
    async check(installedVersion, signal): Promise<AppUpdateCheckResult> {
      try {
        const reply = await fetchImpl(ZGFA_ANDROID_VERSION_URL, { signal })
        if (reply.ok) {
          const parsed = zgfaAndroidVersionSchema.safeParse(await reply.json())
          if (parsed.success) {
            const candidate = parsed.data.version.replace(/^v/i, '')
            return isNewerReleaseVersion(candidate, installedVersion)
              ? {
                  kind: 'available',
                  version: candidate,
                  url: parsed.data.apkUrl || parsed.data.url || ZGFA_ANDROID_APK_URL
                }
              : { kind: 'current' }
          }
        }
      } catch {
        if (signal.aborted) {
          throw new Error('aborted')
        }
      }
      return githubFallback.check(installedVersion, signal)
    }
  }
}
