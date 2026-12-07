import { describe, expect, it } from 'vitest'
import {
  matchRemoteProjectCandidates,
  normalizeGitRemoteSlug,
  parseRemoteProjectScanOutput,
  type LocalProjectFingerprint
} from './zgfa-cloud-project-matcher'

describe('zgfa-cloud-project-matcher', () => {
  it('normalizes ssh and https git remote urls into owner/repo slugs', () => {
    expect(normalizeGitRemoteSlug('git@github.com:Acme/Energy-Station.git')).toBe(
      'acme/energy-station'
    )
    expect(normalizeGitRemoteSlug('https://github.com/Acme/Energy-Station.git')).toBe(
      'acme/energy-station'
    )
    expect(normalizeGitRemoteSlug('ssh://ecsuser@203.205.91.19:1993/www/wwwroot/energy')).toBe(
      'wwwroot/energy'
    )
    expect(normalizeGitRemoteSlug('')).toBeNull()
  })

  it('parses remote scan output and ranks matching deployed sites even when folder names differ', () => {
    const stdout = [
      'BASE=/www/wwwroot',
      'CAND_BEGIN',
      'PATH=/www/wwwroot/6plus1.zgfa.com',
      'DOMAINS=6plus1.zgfa.com,www.6plus1.zgfa.com',
      'GIT_ROOT=',
      'GIT_REMOTE=',
      'PKG_NAME=six-plus-one-station',
      'HTML_TITLE=六加一综合能源电站管理系统',
      'ENTRIES=index.html|package.json|src|vite.config.ts|tsconfig.json',
      'CAND_END',
      'CAND_BEGIN',
      'PATH=/www/wwwroot/unrelated-blog',
      'DOMAINS=blog.example.com',
      'PKG_NAME=my-blog',
      'HTML_TITLE=个人技术博客',
      'ENTRIES=wp-config.php|wp-content|index.php',
      'CAND_END'
    ].join('\n')

    const parsed = parseRemoteProjectScanOutput(stdout)
    expect(parsed.basePath).toBe('/www/wwwroot')
    expect(parsed.candidates).toHaveLength(2)

    const local: LocalProjectFingerprint = {
      isEmpty: false,
      folderName: '六加一综合能源电站',
      displayName: '六加一综合能源电站',
      gitRootCommit: null,
      gitRemoteRepo: null,
      packageName: 'six-plus-one-station',
      htmlTitle: '六加一综合能源电站管理系统',
      topEntries: ['index.html', 'package.json', 'src', 'tsconfig.json', 'vite.config.ts']
    }

    const matches = matchRemoteProjectCandidates(local, parsed.candidates)
    expect(matches).toHaveLength(1)
    expect(matches[0]?.path).toBe('/www/wwwroot/6plus1.zgfa.com')
    expect(matches[0]?.confidence).toBe('high')
    expect(matches[0]?.domains).toEqual(['6plus1.zgfa.com', 'www.6plus1.zgfa.com'])
  })

  it('returns no matches when local folder is empty', () => {
    const parsed = parseRemoteProjectScanOutput(
      [
        'BASE=/www/wwwroot',
        'CAND_BEGIN',
        'PATH=/www/wwwroot/site-a',
        'PKG_NAME=site-a',
        'ENTRIES=index.html|package.json|src',
        'CAND_END'
      ].join('\n')
    )
    const emptyLocal: LocalProjectFingerprint = {
      isEmpty: true,
      folderName: 'new-folder',
      displayName: 'new-folder',
      gitRootCommit: null,
      gitRemoteRepo: null,
      packageName: null,
      htmlTitle: null,
      topEntries: []
    }
    expect(matchRemoteProjectCandidates(emptyLocal, parsed.candidates)).toEqual([])
  })
})
