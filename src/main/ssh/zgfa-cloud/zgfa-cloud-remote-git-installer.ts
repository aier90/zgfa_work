import type { SshTarget } from '../../../shared/remote-runtime/ssh/ssh-types'
import { runRemoteSshCommand } from './zgfa-cloud-ssh-command'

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
