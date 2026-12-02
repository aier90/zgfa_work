# 众高AI工作台（ZGFA）上游同步指南

每次需要同步上游 `stablyai/orca` 更新时，按以下步骤操作即可保留我方全部 Logo、图标、品牌名与定制改动：

```powershell
# 1. 拉取上游最新 main
git fetch upstream main --no-tags

# 2. 合并上游（不自动提交）
git merge --no-commit --no-ff upstream/main

# 3. 语言包直接取上游最新再一键重跑品牌替换
git checkout --theirs -- src/renderer/src/i18n/locales src/renderer/src/i18n/en-runtime-required.json
python config/zgfa/rebrand-locales.py

# 4. 图标与 Logo 如发生冲突，强制保留我方
git checkout --ours -- resources/icon.png resources/icon-dev.png resources/icon-dev-mac.png resources/logo.svg resources/icon-source/icon.icon/Assets/logo.svg resources/build/icon.png resources/build/icon.ico resources/build/icon.icns resources/app-icons resources/tray

# 5. 手动核对剩余少量代码/配置冲突（如 config/electron-builder.config.cjs）后提交并推送
```
