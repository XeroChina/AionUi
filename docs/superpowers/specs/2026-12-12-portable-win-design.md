# AionUi Windows 便携版改造设计

- 日期：2026-12-12
- 上游：https://github.com/XeroChina/AionUi （Electron 37 + electron-vite + electron-builder）
- 状态：待批准

## 意图

在作者现有 AionUi 基础上做定制化改进，产出一个**免安装、可拷贝到 U 盘运行的 Windows 11 x64 版本**：

1. **便携化**：运行程序归拢到 `Program\`，根目录放一个 `AionUi.exe` 作为启动器，用根目录的 `portable` 标志文件激活便携模式，所有用户数据写入 `Data\`。
2. **精简**：只保留简体中文（zh-CN）与美式英文（en-US）；只保证 Windows 11 x64 下可运行；尽量减少体积。
3. **登录持久化**：登录状态随 `Data\` 保存，换机器/换盘不丢失。
4. **云编译**：改动推送到 GitHub 后由 Actions 编译，只产出 Windows 11 x64 便携版。

## 目标

- 解压即用：把整个目录拷到任意位置（含中文、空格路径），双击根目录 `AionUi.exe` 启动。
- 便携模式下不读写 `%APPDATA%\AionUi`，全部状态落在 `Data\`。
- 语言设置里只有「简体中文 / English」两项，切换正常。
- 同一 U 盘再次启动无需重新登录（云端账号与本地会话都保留）。
- CI 只构建 win-x64 便携包，产物为一个 zip。

## 非目标

- 不改动 `aioncore` 后端业务逻辑（仅当登录持久化验证失败时才回头处理）。
- 不做安装版、不做 macOS/Linux 构建。
- **禁用应用内自动更新**：便携版不连接更新源、不弹安装器（升级靠整体替换便携目录）。
- 不重写界面，不做功能增删。

## 反目标

- 便携模式下仍把用户数据写到 `%APPDATA%`（失去便携意义）。
- 为便携而牺牲单实例、托盘、深链等既有能力。
- 引入需要用户额外安装的运行时。

## 约束

- 构建在 GitHub Actions 的 Windows runner 上完成；启动器用系统自带的 .NET Framework `csc.exe` 编译，不引入第三方工具。
- 只保证 Windows 11 x64；其他平台/架构即使误构建也不维护。

## 实现方案（采用方案 A：绿色目录 + 轻量启动器）

### 目录布局

```
AionUi/                     ← 整个目录可拷贝
├─ AionUi.exe               ← 启动器（.NET 编译，几十 KB）
├─ portable                 ← 空标志文件，存在即便携模式
├─ Program/                 ← electron-builder 的 dir 产物
│   ├─ AionUi.exe           ← 真正的主程序
│   ├─ resources/           ← asar、app.asar.unpacked、bundled-aioncore、hub…
│   └─ locales/ dll 等
└─ Data/                    ← 用户数据根
    ├─ aionui/              ← 后端 SQLite（账号/会话/助手等）
    ├─ config/              ← aionui-config.txt 等
    ├─ logs/
    ├─ temp/
    └─ Network/Cookies…     ← Chromium 登录态
```

### 数据路径改造

核心思路：**在最早的时机把 Electron 的 `userData` 指向 `Data`**，这样所有现成的 `app.getPath('userData')` 调用（数据库、配置、Cookie、日志、CDP/gpu/recovery 状态文件）无需逐个修改即可跟随。

- `packages/desktop/src/process/utils/configureChromium.ts`：在文件最前面（现有 E2E/dev 分支之前）加入便携判定：
  - 读取环境变量 `AIONUI_PORTABLE_ROOT`（由启动器写入，指向根目录）；
  - 或兜底检测 `Program` 上级目录是否存在 `portable` 文件；
  - 命中则 `fs.mkdirSync(Data, {recursive:true})`，`app.setPath('userData', <root>/Data)`，并 `app.setPath('temp', <root>/Data/temp)`。
- `packages/desktop/src/common/platform/index.ts` 的自动注册分支同样读 `app.getPath('userData')`，会自动跟随，无需改。
- `utils.ts` 的 `getTempPath()` 基于 `app.getPath('temp')`，也会落到 `Data/temp`；`getDataPath()/getConfigPath()` 基于 `userData`，落到 `Data/aionui`、`Data/config`。
- `backendManager` 的 `userDataPath` 与后端 `--data-dir` 均来自上述路径，自动指向 `Data/aionui`。

### 启动器

- 新增 `launcher/AionUi.Launcher.cs`：定位自身所在目录为根目录；确认 `portable` 存在；设置 `AIONUI_PORTABLE_ROOT=<root>` 与 `AIONUI_DISABLE_AUTO_UPDATE=1`（现有代码已识别该变量，会跳过 `autoUpdaterService` 初始化，避免下载 NSIS 安装包、写 `%LOCALAPPDATA%`）；启动 `Program\AionUi.exe` 并透传命令行参数；等待退出并返回其退出码。
- 以 `/target:winexe` 编译，避免弹出控制台黑框。
- 构建时用 `C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe` 编译到产物根目录，命名 `AionUi.exe`。

### portable 标志

- 根目录放置空文件 `portable`。
- 启动器只在标志存在时注入 `AIONUI_PORTABLE_ROOT`；主程序也兜底读取该标志（防止直接双击 `Program\AionUi.exe` 时退回到 `%APPDATA%\`）。
- 标志缺失时按普通安装版行为运行（写入 `%APPDATA%\AionUi\`），保持兼容。

### 语言精简

- 删除 `packages/desktop/src/renderer/services/i18n/locales/` 下除 `zh-CN`、`en-US` 外的 11 个目录。
- `renderer/services/i18n/index.ts`：移除对应 import 与 `localeData` 条目。
- `common/config/i18n-config.json`：`supportedLanguages` 改为 `["zh-CN","en-US"]`。
- `common/config/i18n.ts`：`normalizeLanguageCode` 移除 ja/ko/tr/ru/uk/pt/de/es/fr/fa 及 zh-Hant→zh-TW 的回退分支。
- `renderer/pages/login/index.tsx`：语言下拉只保留简中/English。

### 构建脚本

新增 `scripts/build-portable-win.js`，在 Windows 上依次：

1. `bunx electron-vite build --config packages/desktop/electron.vite.config.ts`
2. `bunx electron-builder --config packages/desktop/electron-builder.yml --win dir --x64 --publish=never`（复用现有 asarUnpack/extraResources，得到 `out/win-unpacked`）
3. 组装：`out/win-unpacked` → `dist/AionUi/Program`；编译并放入启动器 `dist/AionUi/AionUi.exe`；写 `dist/AionUi/portable`；建 `dist/AionUi/Data/`。
4. 打包为 `out/AionUi-<version>-win-x64-portable.zip`。

`package.json` 增加脚本 `build:portable:win`。

### CI

- 新增 `.github/workflows/portable-win.yml`：`workflow_dispatch`（branch 默认 `portable-win`）+ `push` 到 `portable-win` 分支触发；调用现有 `.github/workflows/_build-reusable.yml`，matrix 只含 `windows-x64`，`command` 为 `node scripts/build-portable-win.js x64 --win --x64`，`upload_installers_only=false`。
- 修改 `_build-reusable.yml` 的 artifact 上传路径，增加 `out/*-portable.zip`（否则通用 zip 不会被上传）。
- 产物为 Actions artifact，供下载；不发布 Release。

## 登录持久化

- 桌面端登录态由两处承载：后端 `aioncore` 的 SQLite 用户/会话表（在 `Data/aionui`）与 Chromium 的 Cookie/localStorage（在 `Data`）。两者都随 `userData→Data` 落盘。
- 加密机制：Electron/Chromium 在 Windows 上的 Cookie 使用 **DPAPI** 加密，密钥绑定 **Windows 用户账户**（主密钥在 `%APPDATA%\Microsoft\Protect\<SID>`），与程序路径无关。Google Chrome 的 v20「应用绑定加密」只作用于 Chrome 自身进程，不影响 Electron。
- **同机免登录（含影子系统）**：只要整个便携目录（含 `Data`）放在影子系统的排除/不还原位置（U 盘或例外文件夹），且用同一 Windows 账户登录，影子系统重启还原系统盘后，用户主密钥与 `Data` 都在，Cookie 仍可解密，无需重新登录。
- **跨机器/跨账户不适用**：DPAPI 密钥不随目录迁移，换机器或换 Windows 账户首次需重新登录一次。这是操作系统级限制，不在本次改动范围内。
- 后备：若云编译实测发现 Cookie 无法跨重启解密，再定位具体加密方案（例如 Electron 是否启用应用绑定加密）并做针对性处理；若云端 OAuth token 不落盘，再迁移其存储位置。

## 我的决定（如不认可请指出）

- 推送目标：在**原仓库** `XeroChina/AionUi` 新建分支 `portable-win`，从 `main` 切出；改动提交到该分支并推送触发 CI。
- 精简尺度：**保留** `mobile/`、`web-cli/`、`docs/` 等源码以降低风险；只让 CI 产出精简的 Win11 x64 便携包，并从渲染包中移除多余语言。
- 交付形态：只产出便携 zip（artifact），不发布正式 Release、不做自动更新。
- 版本号沿用 `package.json` 的 `2.2.2`，文件名追加 `-portable`。
- 便携版禁用应用内自动更新（启动器注入 `AIONUI_DISABLE_AUTO_UPDATE=1`）。
- 登录持久化按「同机免登录」实现并验收，接受跨机器首次需登录一次的操作系统限制。

## 留给建造者决定

- 启动器的失败提示文案与图标细节。
- 是否在 zip 内预置空的 `Data/`（建议保留，便于用户识别）。
- zip 压缩级别与是否分卷。

## 验收标准

1. 在 Win11 x64 上把 zip 解压到任意目录，双击根目录 `AionUi.exe` 能正常启动。
2. 运行期间 `%APPDATA%\AionUi` 不再被写入；`Data\` 下出现 `aionui\`、`config\`、`logs\`、Cookies 等。
3. 设置中语言只有简体中文/English，切换生效。
4. 同一台电脑的同一 Windows 账户下，U 盘换目录/盘符再次启动保持登录；在影子系统中重启还原后仍保持登录（前提是便携目录位于排除/不还原位置）。跨机器首次登录一次属预期行为。
5. GitHub Actions 的 `portable-win` 工作流构建成功，并产出唯一的 Win11 x64 便携 zip。
