import type { SshTarget } from '../../../shared/remote-runtime/ssh/ssh-types'
import { runRemoteSshCommand } from './zgfa-cloud-ssh-command'

export function buildRemoteDirWritableLines(qPath: string): string[] {
  // When SSH logs in as ecsuser on a server whose existing project dir (e.g. /opt/station or /www/wwwroot/*)
  // was deployed by root/www, grant ecsuser write access via sudo before git init/push.
  return [
    `mkdir -p ${qPath} 2>/dev/null || { sudo -n mkdir -p ${qPath} && sudo -n chown "$(id -un):$(id -gn)" ${qPath}; }`,
    'if [ "$(id -u)" -ne 0 ] && command -v sudo >/dev/null 2>&1 && sudo -n true >/dev/null 2>&1; then',
    '  NEED_PERM=0',
    `  if [ ! -w ${qPath} ] || { [ -d ${qPath}/.git ] && [ ! -w ${qPath}/.git ]; }; then`,
    '    NEED_PERM=1',
    `  elif [ -n "$(find ${qPath} -maxdepth 3 \\( -name node_modules -o -name vendor -o -name .venv -o -name venv \\) -prune -o ! -name .user.ini ! -writable -print 2>/dev/null | head -n 1)" ]; then`,
    '    NEED_PERM=1',
    '  fi',
    '  if [ "$NEED_PERM" = "1" ]; then',
    '    ME="$(id -un)"; MG="$(id -gn)"',
    `    OWN="$(stat -c '%U' ${qPath} 2>/dev/null || ls -ld ${qPath} | awk '{print $3}')"`,
    `    GRP="$(stat -c '%G' ${qPath} 2>/dev/null || ls -ld ${qPath} | awk '{print $4}')"`,
    '    if [ "$OWN" = "root" ] || [ "$OWN" = "$ME" ]; then',
    `      sudo -n chown -R "$ME:$MG" ${qPath} 2>/dev/null || true`,
    '    elif command -v setfacl >/dev/null 2>&1; then',
    `      sudo -n setfacl -R -m "u:$ME:rwX" -m "d:u:$ME:rwX" ${qPath} 2>/dev/null || true`,
    '    else',
    `      sudo -n chown -R "$ME:$GRP" ${qPath} 2>/dev/null || true`,
    `      sudo -n chmod -R g+rwX ${qPath} 2>/dev/null || true`,
    '    fi',
    '  fi',
    'fi',
    `if [ ! -w ${qPath} ]; then echo "云端目录无写入权限（${qPath}），请检查目录属主或 sudo 权限" >&2; exit 43; fi`
  ]
}

export async function ensureRemoteGitInstalled(
  target: SshTarget
): Promise<{ ok: true; installedNow: boolean } | { ok: false; code: string; message: string }> {
  const installScript = [
    'PATH="$PATH:/usr/local/bin:/usr/bin:/bin"',
    'export PATH',
    'if command -v git >/dev/null 2>&1; then',
    '  echo "ZGFA_GIT_STATUS=already"',
    '  exit 0',
    'fi',
    'SUDO=""',
    'if [ "$(id -u)" -ne 0 ]; then',
    '  if command -v sudo >/dev/null 2>&1 && sudo -n true >/dev/null 2>&1; then',
    '    SUDO="sudo -n"',
    '  else',
    '    echo "ZGFA_GIT_ERR=no_sudo"',
    '    exit 40',
    '  fi',
    'fi',
    'if command -v dnf >/dev/null 2>&1; then',
    '  $SUDO dnf install -y git',
    'elif command -v yum >/dev/null 2>&1; then',
    '  $SUDO yum install -y git',
    'elif command -v apt-get >/dev/null 2>&1; then',
    '  $SUDO env DEBIAN_FRONTEND=noninteractive apt-get update -y && $SUDO env DEBIAN_FRONTEND=noninteractive apt-get install -y git',
    'elif command -v zypper >/dev/null 2>&1; then',
    '  $SUDO zypper --non-interactive install git',
    'elif command -v apk >/dev/null 2>&1; then',
    '  $SUDO apk add --no-cache git',
    'elif command -v pacman >/dev/null 2>&1; then',
    '  $SUDO pacman -Sy --noconfirm git',
    'else',
    '  echo "ZGFA_GIT_ERR=no_pkg_mgr"',
    '  exit 41',
    'fi',
    'if command -v git >/dev/null 2>&1; then',
    '  echo "ZGFA_GIT_STATUS=installed"',
    '  exit 0',
    'fi',
    'echo "ZGFA_GIT_ERR=verify_failed"',
    'exit 42'
  ].join('\n')

  const res = await runRemoteSshCommand(target, installScript, { timeoutMs: 180_000 })
  if (res.code === 0 && res.stdout.includes('ZGFA_GIT_STATUS=already')) {
    return { ok: true, installedNow: false }
  }
  if (res.code === 0 && res.stdout.includes('ZGFA_GIT_STATUS=installed')) {
    return { ok: true, installedNow: true }
  }
  if (res.stdout.includes('ZGFA_GIT_ERR=no_sudo')) {
    return {
      ok: false,
      code: 'remote_git_no_sudo',
      message: '服务器未安装 Git 且当前 SSH 账号无免密管理员权限，请先在服务器安装 git 后再关联'
    }
  }
  if (res.stdout.includes('ZGFA_GIT_ERR=no_pkg_mgr')) {
    return {
      ok: false,
      code: 'remote_git_no_pkg_mgr',
      message: '未识别到服务器包管理器（dnf/yum/apt-get），请手动安装 git 后再关联'
    }
  }
  const detail = (res.stderr.trim() || res.stdout.trim()).split('\n').slice(-3).join(' ')
  return {
    ok: false,
    code: 'remote_git_install_failed',
    message: `自动在云端安装 Git 失败：${detail || '请检查服务器网络或软件源'}`
  }
}
