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

    # 2. Auto-updater and release notes must always target aier90/zgfa_work, never stablyai/orca.
    require(
        'src/shared/updater/release-channel.ts',
        [
            "MAIN_RELEASE_REPO = 'aier90/zgfa_work'",
            "HOURLY_RELEASE_REPO = 'aier90/zgfa_work'",
            "ADHOC_RELEASE_REPO = 'aier90/zgfa_work'",
        ],
        'updater channels must point to aier90/zgfa_work',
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
            ['stablyai/orca'],
            'updater must never pull releases from upstream stablyai/orca',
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
            "owner: 'aier90'",
            "'zgfa_work'",
            "productName: '众高AI工作台'",
            "artifactName: 'zgfa-macos-${arch}.${ext}'",
        ],
        'electron-builder must preserve ZGFA branding, ASCII macOS zip/dmg names, and GitHub publish repo',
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
        ['https://m.zgfa.com/download/android/version.json', 'aier90/zgfa_work'],
        'Android update check must target ZGFA m.zgfa.com and aier90/zgfa_work',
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
            ['stablyai/orca'],
            'user-facing GitHub Star / Issues / Share links must target aier90/zgfa_work',
        )
        require(
            rel_path,
            ['aier90/zgfa_work'],
            'user-facing GitHub Star / Issues / Share links must target aier90/zgfa_work',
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
