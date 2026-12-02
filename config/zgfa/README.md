# 众高AI工作台（ZGFA）上游同步指南

每次需要同步上游 `stablyai/orca` 更新时，按以下步骤操作即可保留我方全部 Logo、图标、品牌名、登录体系、自动更新源与精简菜单改动：

```powershell
# 1. 拉取上游最新 main
git fetch upstream main --no-tags

# 2. 合并上游（不自动提交）
git merge --no-commit --no-ff upstream/main

# 3. 语言包直接取上游最新再一键重跑品牌替换
git checkout --theirs -- src/renderer/src/i18n/locales src/renderer/src/i18n/en-runtime-required.json
python config/zgfa/rebrand-locales.py

# 4. 图标、Logo、精简帮助菜单、众高自动更新源强制保留我方版本
git checkout --ours -- `
  resources/icon.png resources/icon-dev.png resources/icon-dev-mac.png resources/logo.svg `
  resources/icon-source/icon.icon/Assets/logo.svg resources/build/icon.png resources/build/icon.ico `
  resources/build/icon.icns resources/app-icons resources/tray `
  src/renderer/src/components/sidebar/chrome/HelpMenuItems.tsx `
  src/renderer/src/components/sidebar/chrome/help-menu-controller.tsx `
  src/renderer/src/components/onboarding/landing/landing-layout.tsx `
  src/shared/settings/default-experimental-settings.ts `
  src/renderer/src/components/ssh/ZgfaCloudHostImportDialog.tsx `
  src/shared/updater/release-channel.ts `
  src/main/updater/lifecycle/updater-setup.ts `
  src/main/updater/releases/updater-latest-stable-release.ts `
  src/main/updater/releases/updater-release-readiness.ts `
  src/main/updater/releases/updater-changelog.ts `
  src/main/updater/nudges/nudge-campaign.ts `
  .github/workflows/zgfa-release.yml

# 5. 手动核对剩余少量代码/配置冲突（如 config/electron-builder.config.cjs、src/renderer/src/App.tsx）

# 6. 运行众高定制守护检查（确认删除的菜单项、上游更新源未回流）后再提交推送
python config/zgfa/verify-zgfa-customizations.py
```
