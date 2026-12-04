#!/usr/bin/env python3
"""Verify ZGFA branding, auth, updater, and menu customizations survive upstream syncs."""

from pathlib import Path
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
    # 4. Mobile companion UI entry points stay hidden until ZGFA mobile client and relay ship.
    forbid(
        'src/renderer/src/components/sidebar/chrome/SidebarNav.tsx',
        ['settings?.showMobileButton === true'],
        'Mobile button must stay hidden in sidebar and app rail',
    )
    require(
        'src/renderer/src/components/app-rail/AppRail.tsx',
        ["id !== 'mobile'"],
        'Mobile must stay excluded from App Rail customize menu',
    )
    forbid(
        'src/renderer/src/components/settings/navigation/settings-navigation-capability-sections.ts',
        ["id: 'mobile'", 'getMobileSettingsPaneSearchEntries'],
        'Mobile section must stay hidden from Settings navigation',
    )
    forbid(
        'src/renderer/src/components/settings/page/settings-page-renderer.tsx',
        ['renderMobileSettingsSection'],
        'Mobile section must not be rendered in Settings page',
    )
    forbid(
        'src/renderer/src/components/settings/appearance/AppearanceWindowSidebarSection.tsx',
        ['Show Orca Mobile button', 'showMobileButton'],
        'Show Mobile button toggle must stay hidden in Appearance settings',
    )
    forbid(
        'src/main/menu/register-app-menu.ts',
        ['menu.showMobileButton', 'Show Orca Mobile Button'],
        'Show Mobile button menu item must stay hidden in app menu',
    )
    require(
        'config/electron-builder.config.cjs',
        ["owner: 'aier90'", "'zgfa_work'", "productName: '众高AI工作台'"],
        'electron-builder must preserve ZGFA branding and GitHub publish repo',
    )
    require(
        '.github/workflows/zgfa-release.yml',
        ['./.github/workflows/qualified-orcad-template.yml', "ORCA_REQUIRE_ORCAD_TEMPLATE: '1'"],
        'release workflow must bundle orcad-template so SSH remote hosts can deploy orcad',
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
