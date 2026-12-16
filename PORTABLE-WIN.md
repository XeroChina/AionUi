# AionUi Windows 便携版（Win11 x64）

面向 Windows 11（64 位）的免安装绿色版。把整个目录复制到任意位置（U 盘、移动硬盘、本地文件夹均可），双击根目录的 `AionUi.exe` 启动。

## 目录结构

```
AionUi/
├─ AionUi.exe     启动器：识别 portable 标志并以便携模式拉起 Program\AionUi.exe
├─ portable       便携标志文件（请勿删除；删除后将退回安装版行为，数据写入 %APPDATA%）
├─ patch-portable-agents.js  启动前自愈脚本（由启动器调用，无需手动运行）
├─ Program/       程序本体（Electron 运行时 + 应用资源）
└─ Data/          全部用户数据（首次启动自动创建）
   ├─ aionui/     后端数据库（账号、会话、助手、技能等）
   ├─ config/     配置文件
   ├─ logs/       日志
   ├─ temp/       临时文件
   └─ Network/    Chromium 会话与 Cookie（登录态）
```

## 使用说明

- **启动**：双击根目录 `AionUi.exe`。不要直接运行 `Program\AionUi.exe`（虽然也能识别上级标志，但启动器还会禁用自动更新并透传退出码）。
- **数据存储**：所有状态都在 `Data\`，便携模式下不会写入 `%APPDATA%\AionUi`。
- **登录持久化**：同一台电脑、同一个 Windows 账户下，登录状态随 `Data\` 保留；配合影子系统时，请把整个便携目录放入影子的排除/不还原位置（例如 U 盘或例外文件夹），重启还原后无需重新登录。跨电脑/跨 Windows 账户因操作系统 Cookie 加密机制，首次需重新登录一次。
- **CodeBuddy**：启动器会在启动前检查 `Data\aionui\aionui-backend.db`。若本机 PATH 上已安装并登录 CodeBuddy CLI，会把内置的 CodeBuddy Agent 从上游的 npx 下载方式改为直接调用本机 CLI（避免 ACP 初始化超时）。未安装则不做任何改动；该检查每次启动执行、可重复运行且不会阻塞启动。
- **升级**：本版本禁用了应用内自动更新。升级方式为下载新的便携包，停止旧程序后用新目录整体替换（`Data\` 可保留复用）。
- **语言**：仅提供简体中文与 English。

## 构建

GitHub Actions 工作流 `Portable Win11 x64`（手动触发，分支填 `main`）产出 `windows-portable-x64` artifact，其中包含 `AionUi-<version>-win-x64-portable.zip`。
