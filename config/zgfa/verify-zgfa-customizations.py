#!/usr/bin/env python3
"""Verify ZGFA branding, auth, updater, and menu customizations survive upstream syncs."""

from pathlib import Path
import struct
import sys

ROOT = Path(__file__).resolve().parents[2]


def read_text(rel_path: str) -> str:
    path = ROOT / rel_path
    if not path.is_file():
        raise FileNotFoundError(f'Missing required file: {rel_path}')
    return path.read_text(encoding='utf-8')


def main() -> int:
    errors: list[str] = []

    def forbid(rel_path: str, needles: list[str], reason: str) -> None:
        text = read_text(rel_path)
        for needle in needles:
            if needle in text:
                errors.append(f'[{rel_path}] forbidden "{needle}" found ({reason})')

    def require(rel_path: str, needles: list[str], reason: str) -> None:
        text = read_text(rel_path)
        for needle in needles:
            if needle not in text:
                errors.append(f'[{rel_path}] missing required "{needle}" ({reason})')

    # 1. Help menu must keep Onboarding only in the middle group (no feedback/docs/changelog/socials).
    forbid(
        'src/renderer/src/components/sidebar/chrome/HelpMenuItems.tsx',
        [
            'Send Feedback',
            'orca.dev/docs',
            'orca.dev/changelog',
            'github.com/stablyai/orca',
            'discord.gg',
            'x.com/orca_build',
            'DiscordIcon',
            'XIcon',
            'ExternalMenuItem',
        ],
        'removed help menu items must not return after upstream merges',
    )
    require(
        'src/renderer/src/components/sidebar/chrome/HelpMenuItems.tsx',
        ['Onboarding'],
        'Onboarding item must stay in HelpMenuItems',
    )

    # 2. Auto-updater and release notes must always target aier90/zgfade, never stablyai/orca or legacy zgfa_work.
    require(
        'src/shared/updater/release-channel.ts',
        [
            "MAIN_RELEASE_REPO = 'aier90/zgfade'",
            "HOURLY_RELEASE_REPO = 'aier90/zgfade'",
            "ADHOC_RELEASE_REPO = 'aier90/zgfade'",
        ],
        'updater channels must point to aier90/zgfade',
    )
    for rel_path in [
        'src/shared/updater/release-channel.ts',
        'src/main/updater/lifecycle/updater-setup.ts',
        'src/main/updater/releases/updater-latest-stable-release.ts',
        'src/main/updater/releases/updater-release-feed-fetch.ts',
        'src/main/updater/releases/updater-release-readiness.ts',
    ]:
        forbid(
            rel_path,
            ['stablyai/orca', 'aier90/zgfa_work'],
            'updater must never pull releases from upstream stablyai/orca or legacy zgfa_work',
        )

    for rel_path in [
        'src/main/updater/releases/updater-changelog.ts',
        'src/main/updater/nudges/nudge-campaign.ts',
    ]:
        forbid(
            rel_path,
            ['https://orca.dev/'],
            'updater must not fetch upstream orca.dev changelog or nudges',
        )

    # 3. Mandatory ZGFA sign-in gate, App Rail default-on, and electron-builder publish target.
    require(
        'src/shared/settings/default-experimental-settings.ts',
        ['experimentalAppRail: true'],
        'App Rail must be enabled by default for new installs',
    )
    require(
        'src/main/persistence/loading-store/profile-loading/loaded-cohort-migrations.ts',
        ['experimentalAppRail: true'],
        'App Rail must default to enabled for existing profiles without an explicit choice',
    )
    require(
        'src/renderer/src/App.tsx',
        ['<ZgfaSignInGate />'],
        'mandatory ZGFA sign-in gate must remain wired in App.tsx',
    )
    require(
        'src/renderer/src/components/settings/ssh/SshPane.tsx',
        ['<ZgfaCloudHostImportDialog'],
        'ZGFA Cloud SSH host import entry must remain wired in SshPane.tsx',
    )
    require(
        'src/renderer/src/components/new-workspace/run-target/RunTargetSubmenus.tsx',
        ['onAddZgfaCloudHost'],
        'ZGFA Cloud SSH host entry must remain wired in RunTargetSubmenus.tsx',
    )
    forbid(
        'src/renderer/src/components/onboarding/landing/landing-layout.tsx',
        ['#12181e'],
        'landing logo must not render with the legacy dark tile background',
    )
    # 4. Mobile relay and mobile download links must target ZGFA services (relay.zgfa.com / m.zgfa.com).
    require(
        'src/main/orca-profiles/cloud-auth/profile-cloud-auth-config.ts',
        ["PRODUCTION_RELAY_DIRECTOR_URL = 'https://relay.zgfa.com'"],
        'mobile relay director must point to https://relay.zgfa.com',
    )
    forbid(
        'src/main/orca-profiles/cloud-auth/profile-cloud-auth-config.ts',
        ['relay.onorca.dev'],
        'mobile relay director must not fall back to upstream relay.onorca.dev',
    )
    require(
        'src/renderer/src/components/mobile/mobile-platform-copy.ts',
        ['https://m.zgfa.com'],
        'mobile install QR/links must point to ZGFA mobile portal',
    )
    forbid(
        'src/renderer/src/components/mobile/mobile-platform-copy.ts',
        ['apps.apple.com/app/orca-ide', 'orca.dev/download/android'],
        'mobile install links must not point to upstream Orca downloads',
    )
    require(
        'src/renderer/src/components/settings/mobile/MobileSettingsPane.tsx',
        ['https://m.zgfa.com'],
        'Mobile settings install links must point to ZGFA mobile portal',
    )
    require(
        'config/electron-builder.config.cjs',
        [
            "const appId = 'com.zgfa.workbench'",
            "owner: 'aier90'",
            "repo: devChannelRepo ?? 'zgfade'",
            "productName: '众高AI工作台'",
            "updaterCacheDirName: zgfade-updater",
            "executableName: 'zgfade'",
            "to: 'cli/zgfade.exe'",
            "to: 'bin/zgfade'",
            "artifactName: 'zgfade-macos-${arch}.${ext}'",
        ],
        'electron-builder must preserve ZGFA branding, zgfade isolation, ASCII macOS names, and aier90/zgfade publish repo',
    )
    forbid(
        'config/electron-builder.config.cjs',
        ["executableName: 'ZGFA'", "'zgfa_work'"],
        'ZGFA Workbench must not share ZGFA.exe with ZGFA AI Browser or point to legacy zgfa_work',
    )
    require(
        'config/nsis/orca-installer-hooks.nsh',
        [
            '$INSTDIR\\ZGFA.exe',
            '$APPDATA\\zgfade\\wsl-distro-holders\\*.json',
            '$INSTDIR\\resources\\cli',
            '$LOCALAPPDATA\\zgfade\\daemon-host',
        ],
        'NSIS hooks must isolate zgfade daemon-host, preserve legacy ZGFA.exe shortcut upgrades, and clean zgfade CLI PATH',
    )
    forbid(
        'config/nsis/orca-installer-hooks.nsh',
        ['orca-terminal-daemon.exe', '$LOCALAPPDATA\\Orca\\daemon-host'],
        'NSIS uninstall must never kill or delete Official Orca terminal daemon files',
    )
    require(
        'src/main/daemon/executable-host/windows/daemon-host-relocation.ts',
        ["LOCAL_HOST_ROOT_NAME = 'zgfade'"],
        'Windows daemon host relocation must stay isolated under %LOCALAPPDATA%\\zgfade',
    )
    require(
        'package.json',
        ['"name": "zgfade"', '"homepage": "https://ade.zgfa.com"'],
        'package name must be zgfade and the public site must be https://ade.zgfa.com',
    )
    require(
        'src/shared/zgfa/public-site.ts',
        ["export const ZGFA_PUBLIC_ORIGIN = 'https://ade.zgfa.com'"],
        'in-app public site must be https://ade.zgfa.com',
    )
    require(
        'src/main/startup/windows-startup/windows-app-data-path.ts',
        ["ZGFA_PROFILE_DIRECTORY = 'zgfade'"],
        'Windows, macOS, and Linux userData must stay isolated under zgfade',
    )
    forbid(
        'src/main/startup/windows-startup/windows-app-data-path.ts',
        ['maybeCopyLegacyZgfaProfileOnce', "LEGACY_ORCA_PROFILE_DIRECTORY"],
        'fresh installs must not copy an existing Orca or legacy zgfa profile',
    )
    require(
        'src/main/startup/main-process-preflight.ts',
        ['ensureIsolatedNonWindowsAppDataPath(app)'],
        'macOS/Linux preflight must isolate userData from Official Orca',
    )
    require(
        'src/main/bots/bot-skill-copy-manifest.ts',
        ["COPIES_MANIFEST_DIR = '.zgfade'"],
        'Bot skill copy manifest must stay isolated in ~/.zgfade',
    )
    forbid(
        'src/main/uninstall/orca-install-identity.ts',
        ["'Orca.exe'"],
        'Uninstall identity check must not misidentify Official Orca as another ZGFA Workbench install',
    )
    require(
        'src/main/cli/installation/cli-install-constants.ts',
        ["DEFAULT_MAC_COMMAND_PATH = '/usr/local/bin/zgfade'", "ZGFA_CLI_COMMAND_NAME = 'zgfade'"],
        'Global CLI command must stay zgfade to coexist cleanly with Official Orca',
    )
    require(
        'src/main/cli/packaged-assets/bundled-cli-launcher-path.ts',
        ["join(resourcesPath, 'cli', 'zgfade.exe')", "join(resourcesPath, 'bin', 'zgfade')"],
        'Public packaged CLI launchers must use isolated zgfade paths',
    )
    require(
        'native/windows-cli-launcher/src/main.rs',
        ['"zgfade.exe"', 'ORCA_USER_DATA_PATH'],
        'Windows CLI launcher must resolve zgfade.exe and default to %APPDATA%\\zgfade',
    )
    require(
        'resources/darwin/bin/orca',
        [
            'CFBundleExecutable',
            'export ORCA_USER_DATA_PATH="$HOME/Library/Application Support/zgfade"',
        ],
        'macOS CLI launcher must resolve CFBundleExecutable dynamically and pin zgfade userData',
    )
    forbid(
        'resources/darwin/bin/orca',
        ['MAC_APP_SUPPORT/众高AI工作台'],
        'macOS CLI launcher must not fall back to the legacy Chinese profile folder',
    )
    require(
        'src/main/agent-hooks/installation/commands/managed-hook-command-ownership.ts',
        ['\\.zgfade\\/agent-hooks'],
        'hook ownership must stay inside the zgfade hook directory',
    )
    require(
        'src/main/cli/wsl/wsl-cli-status.ts',
        ["WSL_COMMAND_NAME = 'zgfade'"],
        'WSL CLI command must be zgfade',
    )
    forbid(
        'src/main/cli/wsl/wsl-cli-status.ts',
        ["WSL_COMMAND_NAME = 'orca-ide'"],
        'WSL CLI must not register Official Orca command orca-ide',
    )
    require(
        'src/main/updater/linux-package/linux-update-package-type.ts',
        ['/var/lib/dpkg/info/zgfade.list'],
        'deb ownership check must use the zgfade package file list',
    )
    forbid(
        'src/main/cli/installation/cli-command-inspection.ts',
        ["'/opt/Orca'", "'/opt/orca-ide'"],
        'Linux CLI inspection must not treat Official Orca install directories as this app',
    )
    require(
        'mobile/app.json',
        ['"scheme": ["zgfa"]'],
        'mobile URL scheme must be zgfa only',
    )
    require(
        'src/main/orcad/host-runtime/orcad-app-paths.ts',
        ["join(xdg, 'zgfade')", "join(homedir(), '.zgfade')"],
        'headless orcad user data must stay under zgfade',
    )
    for mac_iso_path in [
        'src/main/daemon/executable-host/macos/macos-daemon-job-label.ts',
        'src/shared/remote-runtime/serve-supervisor/serve-bundle-coordination.ts',
        'src/main/computer/macos-permissions/macos-computer-use-permissions.ts',
        'src/main/orca-profiles/managed-policy/managed-policy-paths.ts',
        'config/scripts/native-build/macos/build-computer-macos.mjs',
        'config/scripts/native-build/macos/build-menu-bar-macos.mjs',
        'config/scripts/native-build/macos/build-notification-status-macos.mjs',
    ]:
        forbid(
            mac_iso_path,
            ['com.stablyai.orca'],
            'macOS launchd labels, helpers, and managed policies must use com.zgfa.workbench.*',
        )
    for wf_path in [
        '.github/workflows/zgfa-release.yml',
        '.github/workflows/zgfa-mobile-android.yml',
        '.github/workflows/zgfa-mobile-ios.yml',
    ]:
        forbid(
            wf_path,
            ['aier90/zgfa_work'],
            'ZGFA workflows must match renamed repository aier90/zgfade',
        )
        require(
            wf_path,
            ["'aier90/zgfade'"],
            'ZGFA workflows must gate on aier90/zgfade',
        )
    require(
        '.github/workflows/zgfa-release.yml',
        ['./.github/workflows/qualified-orcad-template.yml', "ORCA_REQUIRE_ORCAD_TEMPLATE: '1'"],
        'release workflow must bundle orcad-template so SSH remote hosts can deploy orcad',
    )
    require(
        'mobile/src/pairing/pairing.ts',
        ['(?:zgfa|orca):\\/\\/'],
        'mobile pairing parser must accept both zgfa:// and orca:// QR URLs',
    )
    require(
        'mobile/app.json',
        ['"com.zgfa.workbench.mobile"', '"com.zgfa.workbench"', '"zgfa"'],
        'mobile app.json must preserve ZGFA bundle IDs and zgfa URL scheme',
    )
    forbid(
        'mobile/app.json',
        ['Orca connects', 'Allow Orca'],
        'iOS Info.plist permission prompts must not reference Orca',
    )
    forbid(
        'mobile/src/app-update/app-store-update-source.ts',
        ['com.stably.orca.mobile'],
        'iOS App Store update lookup must target ZGFA bundle ID, never Orca',
    )
    require(
        'mobile/src/app-update/github-release-update-source.ts',
        ['https://m.zgfa.com/download/android/version.json', 'aier90/zgfade'],
        'Android update check must target ZGFA m.zgfa.com and aier90/zgfade',
    )
    forbid(
        'mobile/src/settings/about-screen.tsx',
        ['https://orca.dev', 'github.com/stablyai/orca', 'x.com/orca_build'],
        'mobile About screen must not link to upstream Orca properties',
    )
    forbid(
        'mobile/src/settings/mobile-settings-menu-items.ts',
        ['https://orca.dev/privacy', 'github.com/stablyai/orca'],
        'mobile Settings links must point to ZGFA privacy policy and support',
    )
    forbid(
        'mobile/src/diagnostics/connection-diagnostics-submission.ts',
        ['https://orca.dev/v1/feedback'],
        'mobile diagnostics must not submit reports to upstream orca.dev',
    )
    forbid(
        'src/main/ipc/feedback/feedback-request.ts',
        ['https://orca.dev/v1/feedback'],
        'desktop feedback/diagnostics must not submit reports to upstream orca.dev',
    )
    forbid(
        'mobile/fastlane/Fastfile',
        ['BUNDLE_ID = "com.stably.orca.mobile"', 'WORKSPACE = File.join(MOBILE_ROOT, "ios", "Orca.xcworkspace")'],
        'Fastfile must resolve ZGFA bundle ID and workspace dynamically',
    )
    require(
        '.github/workflows/zgfa-mobile-android.yml',
        ['--prerelease', '--latest=false'],
        'Android releases must never hijack GitHub /releases/latest from desktop auto-updater',
    )
    require(
        'src/main/runtime/mobile-cloud-relay/desktop-relay-service.ts',
        ["identity.profileId.startsWith('zgfa:')", 'onAutoPairRequest'],
        'Desktop relay must stay online for signed-in ZGFA users and answer zero-QR auto-pair requests',
    )
    require(
        'mobile/src/home/MobileHomeEmptyState.tsx',
        ['ZgfaAccountConnectView'],
        'Mobile empty state must default to ZGFA account zero-QR auto-connect',
    )
    require(
        'src/main/skills/cloud/skill-cloud-auth.ts',
        ["startsWith('zgfa:')"],
        'ZGFA tokens must never be sent to upstream share.onorca.dev for skill/bot shares',
    )
    require(
        'src/main/artifacts/artifact-cloud-service.ts',
        ["startsWith('zgfa:')"],
        'ZGFA tokens must never be sent to upstream share.onorca.dev for artifact shares',
    )
    require(
        'src/shared/zgfa/zgfa-local-first-policy.ts',
        ['ZGFA_LOCAL_FIRST_CREATION: boolean = true'],
        'ZGFA edition must default Bots and Projects to local-first creation',
    )
    require(
        'src/main/bots/bot-home.ts',
        ['buildBotZgfaCloudSshMarkdown'],
        'Bound Bots must receive scoped ZGFA Cloud SSH ops instructions in AGENTS.md',
    )
    require(
        'src/main/ssh/application/ssh-application.ts',
        [
            'registerZgfaCloudSshBindingHandlers',
            'registerZgfaCloudConsoleHandlers',
            'startAllProjectLiveSyncWatchers',
            'autoSyncZgfaCloudManagedHosts',
        ],
        'ZGFA Cloud SSH binding handlers, cloud console handlers, key auto-sync, and live sync watchers must stay registered',
    )
    require(
        'src/renderer/src/components/app-rail/app-rail-layout.ts',
        ["'zgfa-cloud'"],
        'App Rail must keep 众高云 (zgfa-cloud) destination below mobile',
    )
    require(
        'src/renderer/src/components/app-rail/app-rail-navigation.ts',
        ["'zgfa-cloud': 'closeZgfaCloudPage'"],
        'App Rail navigation must close zgfa-cloud when returning to Workspaces or Activity',
    )
    require(
        'src/main/window/security/main-window-webview-security.ts',
        ['tryHandleZgfaCloudConsoleAttach', 'attachZgfaCloudConsoleGuestPolicies'],
        'Webview security must allowlist the isolated ZGFA Cloud console partition',
    )
    require(
        'src/main/startup/desktop-orca-account-service.ts',
        ['prepareZgfaCloudConsoleSession', 'clearZgfaCloudConsoleSession'],
        'ZGFA Cloud console session must sync with desktop sign-in and clear on sign-out',
    )
    require(
        'src/main/ssh/zgfa-cloud/zgfa-cloud-ecs-importer.ts',
        ['upsertZgfaSshConfigHost', 'hardenWindowsKeyPermissionsFallback'],
        'ZGFA Cloud ECS importer must sync ~/.ssh/config and harden Windows key permissions',
    )
    require(
        'src/main/ipc/ssh/ssh-connect-flow.ts',
        ['ensureZgfaCloudTargetKeyReady'],
        'SSH connect flow must auto-fetch missing or rotated ZGFA Cloud ECS keys',
    )
    require(
        'src/renderer/src/components/settings/repository/RepositoryPane.tsx',
        ['RepositoryZgfaCloudSyncSection'],
        'Project settings must keep ZGFA Cloud SSH & Git sync panel wired',
    )
    require(
        'src/shared/remote-runtime/ssh/zgfa-cloud-ssh-bindings-types.ts',
        ['完全信任（完全信任Bot）'],
        'Bot SSH full-trust label must preserve exact approved copy',
    )
    for rel_path in [
        'src/main/github/client/fetch/orca-star.ts',
        'src/renderer/src/components/star-nag/StarNagToastHost.tsx',
        'src/renderer/src/components/star-nag/StarNagCard.tsx',
        'src/renderer/src/components/onboarding/landing/Landing.tsx',
        'src/renderer/src/components/settings/general/GeneralSupportSection.tsx',
        'src/renderer/src/components/sidebar/sidebar-feedback/SidebarFeedbackDialog.tsx',
        'src/renderer/src/components/terminal-pane/errors/TerminalErrorToast.tsx',
        'src/renderer/src/components/github-project/view/ProjectViewStates.tsx',
        'src/renderer/src/components/stats/ShareUsageButton.tsx',
        'src/renderer/src/components/stats/share-card-utils.tsx',
    ]:
        forbid(
            rel_path,
            ['stablyai/orca', 'aier90/zgfa_work'],
            'user-facing GitHub Star / Issues / Share links must target aier90/zgfade',
        )
        require(
            rel_path,
            ['aier90/zgfade'],
            'user-facing GitHub Star / Issues / Share links must target aier90/zgfade',
        )
    icon_path = ROOT / 'mobile/assets/icon.png'
    if icon_path.is_file():
        hdr = icon_path.read_bytes()[:26]
        if len(hdr) >= 26 and hdr[:8] == b'\x89PNG\r\n\x1a\n':
            _w, _h, _depth, color_type = struct.unpack('>IIBB', hdr[16:26])
            if color_type in (4, 6):
                errors.append(
                    '[mobile/assets/icon.png] PNG contains alpha channel (color_type='
                    f'{color_type}); App Store Connect rejects transparent iOS icons'
                )

    if errors:
        print('ZGFA customization guard failed:', file=sys.stderr)
        for err in errors:
            print(f'  - {err}', file=sys.stderr)
        return 1

    print('ZGFA customization guard passed.')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
