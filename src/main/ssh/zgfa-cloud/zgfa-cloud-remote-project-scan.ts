import { shellQuotePosix } from './zgfa-cloud-ssh-command'

export type RemoteProjectCandidate = {
  path: string
  domains: string[]
  gitRootCommit: string | null
  gitRemoteRepo: string | null
  packageName: string | null
  htmlTitle: string | null
  topEntries: string[]
}

export const IGNORED_PROJECT_ENTRIES = new Set([
  '.git',
  '.gitignore',
  '.gitattributes',
  '.env',
  '.env.local',
  '.env.production',
  '.env.development',
  '.env.example',
  '.user.ini',
  '.htaccess',
  '.DS_Store',
  'Thumbs.db',
  'node_modules',
  'vendor',
  'dist',
  'build',
  'out',
  'logs',
  'tmp',
  'temp',
  '.cache',
  '.vscode',
  '.idea',
  '__pycache__',
  '.venv',
  'venv'
])

const GENERIC_NAMES = new Set([
  'app',
  'web',
  'www',
  'wwwroot',
  'site',
  'project',
  'frontend',
  'backend',
  'server',
  'client',
  'admin',
  'api',
  'demo',
  'test',
  'my-app',
  'vite-project',
  'react-app',
  'vue-app',
  'next-app',
  'nuxt-app',
  'document',
  'vite app',
  'vite + react',
  'vite + vue',
  'react app',
  'vue app',
  'welcome to nginx!',
  'index',
  'home',
  'html',
  'public'
])

export function normalizeGitRemoteSlug(raw: string | null | undefined): string | null {
  const value = (raw ?? '').trim()
  if (!value) {
    return null
  }
  const cleaned = value
    .replace(/^ssh:\/\/[^@]+@/, '')
    .replace(/^https?:\/\//, '')
    .replace(/^git@/, '')
    .replace(/\.git$/i, '')
    .replace(/:(\d+)\//, '/')
    .replace(':', '/')
    .replace(/\/+$/, '')
    .toLowerCase()
  const parts = cleaned.split('/').filter(Boolean)
  if (parts.length < 2) {
    return null
  }
  return parts.slice(-2).join('/')
}

export function isNonGenericIdentifier(value: string | null | undefined): boolean {
  const norm = (value ?? '').trim().toLowerCase()
  if (norm.length < 3) {
    return false
  }
  return !GENERIC_NAMES.has(norm)
}

export function buildRemoteProjectScanScript(preferredBase?: string): string {
  const trimmedBase = preferredBase?.trim() ?? ''
  const baseBlock = trimmedBase
    ? `BASE=${shellQuotePosix(trimmedBase)}`
    : 'if [ -d /www/wwwroot ]; then BASE=/www/wwwroot; else BASE="$HOME"; fi'

  return [
    'PATH="$PATH:/usr/local/bin:/usr/bin:/bin"',
    'export PATH',
    baseBlock,
    'echo "BASE=$BASE"',
    'TMP_VHOST=$(mktemp 2>/dev/null || echo "/tmp/zgfa_vhost_$$")',
    'TMP_DIRS=$(mktemp 2>/dev/null || echo "/tmp/zgfa_dirs_$$")',
    'trap \'rm -f "$TMP_VHOST" "$TMP_DIRS"\' EXIT',
    ': > "$TMP_VHOST"',
    ': > "$TMP_DIRS"',
    'for cfg in /www/server/panel/vhost/nginx/*.conf /etc/nginx/conf.d/*.conf /etc/nginx/sites-enabled/*; do',
    '  [ -f "$cfg" ] || continue',
    '  SN=$(awk \'/^[[:space:]]*server_name[[:space:]]+/ { gsub(/;/, ""); for (i=2; i<=NF; i++) if ($i != "_" && $i != "localhost" && $i !~ /^127\\./) printf "%s,", $i }\' "$cfg" 2>/dev/null | sed \'s/,$//\')',
    '  awk \'/^[[:space:]]*root[[:space:]]+\\// { gsub(/;/, "", $2); print $2 }\' "$cfg" 2>/dev/null | sort -u | while IFS= read -r rp; do',
    '    rp="${rp%/}"',
    '    [ -d "$rp" ] || continue',
    '    printf "%s\\t%s\\n" "$rp" "$SN" >> "$TMP_VHOST"',
    '    printf "%s\\n" "$rp" >> "$TMP_DIRS"',
    '    base_leaf=$(basename "$rp")',
    '    case "$base_leaf" in dist|build|public|html|web|out)',
    '      parent_dir=$(dirname "$rp")',
    '      if [ -d "$parent_dir" ] && [ "$parent_dir" != "/" ] && [ "$parent_dir" != "/www" ] && [ "$parent_dir" != "/www/wwwroot" ] && [ "$parent_dir" != "/var/www" ]; then',
    '        printf "%s\\t%s\\n" "$parent_dir" "$SN" >> "$TMP_VHOST"',
    '        printf "%s\\n" "$parent_dir" >> "$TMP_DIRS"',
    '      fi',
    '    ;; esac',
    '  done',
    'done',
    'for root in "$BASE" /www/wwwroot "$HOME" "$HOME/projects" "$HOME/apps" "$HOME/www" /var/www /opt /srv /data; do',
    '  [ -d "$root" ] || continue',
    '  find "$root" -maxdepth 1 -mindepth 1 -type d ! -name ".*" 2>/dev/null | sort | head -n 40 >> "$TMP_DIRS"',
    'done',
    'HAS_GIT=0; command -v git >/dev/null 2>&1 && HAS_GIT=1',
    'awk \'!seen[$0]++\' "$TMP_DIRS" | while IFS= read -r d; do',
    '  d="${d%/}"',
    '  [ -d "$d" ] || continue',
    '  case "$d" in',
    '    /opt/containerd|/opt/cni|/opt/rh|/opt/google|/opt/microsoft|/opt/bt|/www/server|/www/server/*|/www/backup|/www/backup/*|/www/wwwlogs|/www/wwwlogs/*|/var/www/cgi-bin|/srv/salt) continue ;;',
    '    */snap|*/.local|*/.cache) continue ;;',
    '  esac',
    '  echo "$d"',
    'done | head -n 36 | while IFS= read -r d; do',
    '  echo "CAND_BEGIN"',
    '  echo "PATH=$d"',
    '  DOMS=$(awk -F"\\t" -v p="$d" \'$1 == p && $2 != "" { print $2 }\' "$TMP_VHOST" 2>/dev/null | paste -sd, -)',
    '  echo "DOMAINS=$DOMS"',
    '  if [ "$HAS_GIT" = "1" ] && [ -d "$d/.git" ]; then',
    '    GROOT=$(git -c safe.directory="$d" -C "$d" rev-list --max-parents=0 HEAD 2>/dev/null | head -n 1 || true)',
    '    GREM=$(git -c safe.directory="$d" -C "$d" remote get-url origin 2>/dev/null || true)',
    '    echo "GIT_ROOT=$GROOT"',
    '    echo "GIT_REMOTE=$GREM"',
    '  fi',
    '  PKG=""',
    '  if [ -f "$d/package.json" ]; then',
    '    PKG=$(head -n 30 "$d/package.json" 2>/dev/null | sed -n \'s/.*"name"[[:space:]]*:[[:space:]]*"\\([^"]*\\)".*/\\1/p\' | head -n 1 || true)',
    '  elif [ -f "$d/composer.json" ]; then',
    '    PKG=$(head -n 30 "$d/composer.json" 2>/dev/null | sed -n \'s/.*"name"[[:space:]]*:[[:space:]]*"\\([^"]*\\)".*/\\1/p\' | head -n 1 || true)',
    '  elif [ -f "$d/go.mod" ]; then',
    '    PKG=$(awk \'/^[[:space:]]*module[[:space:]]+/ { print $2; exit }\' "$d/go.mod" 2>/dev/null || true)',
    '  elif [ -f "$d/pyproject.toml" ]; then',
    '    PKG=$(head -n 40 "$d/pyproject.toml" 2>/dev/null | awk -F\'["\\047]\' \'/^[[:space:]]*name[[:space:]]*=/ { print $2; exit }\' || true)',
    '  fi',
    '  echo "PKG_NAME=$PKG"',
    '  HTITLE=""',
    '  for hf in "$d/index.html" "$d/public/index.html" "$d/dist/index.html" "$d/src/index.html"; do',
    '    if [ -f "$hf" ]; then',
    '      HTITLE=$(head -c 12000 "$hf" 2>/dev/null | tr "\\n\\r" "  " | sed -n \'s/.*<[Tt][Ii][Tt][Ll][Ee][^>]*>\\([^<]*\\)<\\/[Tt][Ii][Tt][Ll][Ee]>.*/\\1/p\' | head -n 1 | cut -c1-120 || true)',
    '      [ -n "$HTITLE" ] && break',
    '    fi',
    '  done',
    '  echo "HTML_TITLE=$HTITLE"',
    '  ENTS=$(ls -1A "$d" 2>/dev/null | grep -Ev \'^(\\.git|\\.user\\.ini|node_modules|vendor|\\.DS_Store)$\' | sort | head -n 25 | paste -sd"|" - || true)',
    '  echo "ENTRIES=$ENTS"',
    '  echo "CAND_END"',
    'done'
  ].join('\n')
}

export function parseRemoteProjectScanOutput(stdout: string): {
  basePath: string
  candidates: RemoteProjectCandidate[]
} {
  let basePath = '/www/wwwroot'
  const candidates: RemoteProjectCandidate[] = []
  let current: RemoteProjectCandidate | null = null

  for (const rawLine of stdout.split('\n')) {
    const line = rawLine.trim()
    if (!line) {
      continue
    }
    if (line.startsWith('BASE=')) {
      const parsedBase = line.slice(5).trim()
      if (parsedBase.startsWith('/')) {
        basePath = parsedBase
      }
      continue
    }
    if (line === 'CAND_BEGIN') {
      current = {
        path: '',
        domains: [],
        gitRootCommit: null,
        gitRemoteRepo: null,
        packageName: null,
        htmlTitle: null,
        topEntries: []
      }
      continue
    }
    if (line === 'CAND_END') {
      if (current && current.path.startsWith('/')) {
        candidates.push(current)
      }
      current = null
      continue
    }
    if (!current) {
      continue
    }
    const eqIdx = line.indexOf('=')
    if (eqIdx <= 0) {
      continue
    }
    const key = line.slice(0, eqIdx)
    const val = line.slice(eqIdx + 1).trim()
    if (!val) {
      continue
    }
    switch (key) {
      case 'PATH':
        current.path = val
        break
      case 'DOMAINS':
        current.domains = Array.from(
          new Set(
            val
              .split(',')
              .map((d) => d.trim())
              .filter(Boolean)
          )
        )
        break
      case 'GIT_ROOT':
        if (/^[0-9a-f]{40}$/i.test(val)) {
          current.gitRootCommit = val.toLowerCase()
        }
        break
      case 'GIT_REMOTE':
        current.gitRemoteRepo = normalizeGitRemoteSlug(val)
        break
      case 'PKG_NAME':
        if (isNonGenericIdentifier(val)) {
          current.packageName = val
        }
        break
      case 'HTML_TITLE': {
        const cleanTitle = val.replace(/\s+/g, ' ').trim()
        if (
          cleanTitle &&
          !cleanTitle.includes('{{') &&
          !cleanTitle.includes('<%') &&
          isNonGenericIdentifier(cleanTitle)
        ) {
          current.htmlTitle = cleanTitle
        }
        break
      }
      case 'ENTRIES':
        current.topEntries = val
          .split('|')
          .map((e) => e.trim())
          .filter((e) => e && !IGNORED_PROJECT_ENTRIES.has(e) && !e.startsWith('.env.'))
        break
      default:
        break
    }
  }

  return { basePath, candidates }
}
