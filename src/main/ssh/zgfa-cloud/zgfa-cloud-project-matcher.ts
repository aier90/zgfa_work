import { readdir, readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { ProjectCloudDirMatch } from '../../../shared/remote-runtime/ssh/zgfa-cloud-ssh-bindings-types'
import {
  IGNORED_PROJECT_ENTRIES,
  isNonGenericIdentifier,
  normalizeGitRemoteSlug,
  type RemoteProjectCandidate
} from './zgfa-cloud-remote-project-scan'
import { runLocalGit } from './zgfa-cloud-ssh-command'

export type { RemoteProjectCandidate }
export {
  buildRemoteProjectScanScript,
  isNonGenericIdentifier,
  normalizeGitRemoteSlug,
  parseRemoteProjectScanOutput
} from './zgfa-cloud-remote-project-scan'

export type LocalProjectFingerprint = {
  isEmpty: boolean
  folderName: string
  displayName: string
  gitRootCommit: string | null
  gitRemoteRepo: string | null
  packageName: string | null
  htmlTitle: string | null
  topEntries: string[]
}

const BOILERPLATE_ONLY_FILES = new Set([
  'readme.md',
  'readme',
  'license',
  'license.md',
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock'
])

function normalizeText(value: string | null | undefined): string {
  return (value ?? '').trim().replace(/\s+/g, ' ').toLowerCase()
}

function extractHtmlTitle(html: string): string | null {
  const match = /<title[^>]*>([^<]{1,160})<\/title>/i.exec(html)
  const title = match?.[1]?.replace(/\s+/g, ' ').trim() ?? ''
  if (!title || title.includes('{{') || title.includes('<%') || title.includes('${')) {
    return null
  }
  return isNonGenericIdentifier(title) ? title : null
}

async function readTextHead(filePath: string, maxBytes = 8192): Promise<string | null> {
  try {
    const content = await readFile(filePath, 'utf8')
    return content.slice(0, maxBytes)
  } catch {
    return null
  }
}

async function readLocalPackageName(localPath: string): Promise<string | null> {
  for (const file of ['package.json', 'composer.json']) {
    const text = await readTextHead(join(localPath, file))
    if (!text) {
      continue
    }
    try {
      const parsed = JSON.parse(text) as { name?: unknown }
      if (typeof parsed.name === 'string' && isNonGenericIdentifier(parsed.name)) {
        return parsed.name.trim()
      }
    } catch {
      // Ignore malformed JSON manifest
    }
  }
  const goMod = await readTextHead(join(localPath, 'go.mod'), 2048)
  const goMatch = goMod ? /^\s*module\s+(\S+)/m.exec(goMod) : null
  if (goMatch?.[1] && isNonGenericIdentifier(goMatch[1])) {
    return goMatch[1].trim()
  }
  for (const toml of ['pyproject.toml', 'Cargo.toml']) {
    const content = await readTextHead(join(localPath, toml), 4096)
    const match = content ? /^\s*name\s*=\s*["']([^"']+)["']/m.exec(content) : null
    if (match?.[1] && isNonGenericIdentifier(match[1])) {
      return match[1].trim()
    }
  }
  return null
}

async function readLocalHtmlTitle(localPath: string): Promise<string | null> {
  for (const rel of ['index.html', 'public/index.html', 'src/index.html', 'dist/index.html']) {
    const html = await readTextHead(join(localPath, rel), 12_000)
    if (html) {
      const title = extractHtmlTitle(html)
      if (title) {
        return title
      }
    }
  }
  return null
}

export async function collectLocalProjectFingerprint(
  localPath: string,
  displayName?: string
): Promise<LocalProjectFingerprint> {
  const folderName = basename(localPath.replace(/[\\/]+$/, ''))
  let rawEntries: string[] = []
  try {
    rawEntries = await readdir(localPath)
  } catch {
    rawEntries = []
  }
  const visibleEntries = rawEntries.filter(
    (e) => e !== '.git' && e !== '.DS_Store' && e !== 'Thumbs.db'
  )
  const topEntries = rawEntries
    .filter((e) => !IGNORED_PROJECT_ENTRIES.has(e) && !e.startsWith('.env.'))
    .sort()
    .slice(0, 40)

  let gitRootCommit: string | null = null
  let gitRemoteRepo: string | null = null
  const rootRes = await runLocalGit(localPath, ['rev-list', '--max-parents=0', 'HEAD'])
  if (rootRes.code === 0) {
    const firstSha = rootRes.stdout.trim().split('\n')[0]?.trim() ?? ''
    if (/^[0-9a-f]{40}$/i.test(firstSha)) {
      gitRootCommit = firstSha.toLowerCase()
    }
  }
  const remoteRes = await runLocalGit(localPath, ['remote', 'get-url', 'origin'])
  if (remoteRes.code === 0) {
    gitRemoteRepo = normalizeGitRemoteSlug(remoteRes.stdout)
  }

  const [packageName, htmlTitle] = await Promise.all([
    readLocalPackageName(localPath),
    readLocalHtmlTitle(localPath)
  ])

  return {
    isEmpty: visibleEntries.length === 0,
    folderName,
    displayName: (displayName?.trim() || folderName).trim(),
    gitRootCommit,
    gitRemoteRepo,
    packageName,
    htmlTitle,
    topEntries
  }
}

export function scoreRemoteProjectMatch(
  local: LocalProjectFingerprint,
  candidate: RemoteProjectCandidate
): ProjectCloudDirMatch | null {
  if (local.isEmpty) {
    return null
  }
  let score = 0
  const reasons: string[] = []

  if (
    local.gitRootCommit &&
    candidate.gitRootCommit &&
    local.gitRootCommit === candidate.gitRootCommit
  ) {
    score += 100
    reasons.push('Git 提交历史完全一致')
  }

  if (
    local.gitRemoteRepo &&
    candidate.gitRemoteRepo &&
    local.gitRemoteRepo === candidate.gitRemoteRepo
  ) {
    score += 90
    reasons.push(`Git 仓库一致（${local.gitRemoteRepo}）`)
  }

  if (
    local.packageName &&
    candidate.packageName &&
    normalizeText(local.packageName) === normalizeText(candidate.packageName)
  ) {
    score += 80
    reasons.push(`项目包名一致（${candidate.packageName}）`)
  }

  const localTitleNorm = normalizeText(local.htmlTitle)
  const candTitleNorm = normalizeText(candidate.htmlTitle)
  const localDisplayNorm = normalizeText(local.displayName)
  if (candTitleNorm) {
    if (localTitleNorm && localTitleNorm === candTitleNorm) {
      score += 75
      reasons.push(`网页标题一致（${candidate.htmlTitle}）`)
    } else if (
      isNonGenericIdentifier(local.displayName) &&
      (candTitleNorm.includes(localDisplayNorm) || localDisplayNorm.includes(candTitleNorm))
    ) {
      score += 70
      reasons.push(`网页标题匹配项目名（${candidate.htmlTitle}）`)
    }
  }

  if (local.topEntries.length >= 2 && candidate.topEntries.length >= 2) {
    const localSet = new Set(local.topEntries.map((e) => e.toLowerCase()))
    const candSet = new Set(candidate.topEntries.map((e) => e.toLowerCase()))
    const shared = Array.from(localSet).filter((e) => candSet.has(e))
    const distinctiveShared = shared.filter((e) => !BOILERPLATE_ONLY_FILES.has(e))
    const unionSize = new Set([...localSet, ...candSet]).size
    const jaccard = unionSize > 0 ? shared.length / unionSize : 0
    if (distinctiveShared.length >= 3 && jaccard >= 0.55) {
      score += 65
      reasons.push(`目录文件结构高度一致（${Math.round(jaccard * 100)}%）`)
    } else if (distinctiveShared.length >= 3 && jaccard >= 0.35) {
      score += 40
      reasons.push(`目录文件结构相似（${Math.round(jaccard * 100)}%）`)
    }
  }

  const candLeafNorm = normalizeText(candidate.path.split('/').at(-1))
  const localFolderNorm = normalizeText(local.folderName)
  if (
    isNonGenericIdentifier(local.folderName) &&
    candLeafNorm &&
    (candLeafNorm === localFolderNorm ||
      candLeafNorm.includes(localFolderNorm) ||
      localFolderNorm.includes(candLeafNorm))
  ) {
    score += 35
    reasons.push('目录名称匹配')
  }

  if (score < 35 || reasons.length === 0) {
    return null
  }

  return {
    path: candidate.path,
    confidence: score >= 70 ? 'high' : 'medium',
    score,
    reasons,
    domains: candidate.domains.length > 0 ? candidate.domains : undefined,
    packageName: candidate.packageName,
    htmlTitle: candidate.htmlTitle
  }
}

export function matchRemoteProjectCandidates(
  local: LocalProjectFingerprint,
  candidates: RemoteProjectCandidate[]
): ProjectCloudDirMatch[] {
  const scored: ProjectCloudDirMatch[] = []
  for (const cand of candidates) {
    const m = scoreRemoteProjectMatch(local, cand)
    if (m) {
      scored.push(m)
    }
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, 5)
}
