# AionUi Windows 便携版 实现计划

> **面向 AI 代理的工作者：** 必需子技能：使用 subagent-driven-development（推荐）或 executing-plans 逐任务实现此计划。步骤使用复选框（`- [ ]`）语法来跟踪进度。

**目标：** 产出免安装、全部用户数据存 `Data\`、仅简体中文/美式英文的 Windows 11 x64 便携版，并由 GitHub Actions 云端构建。

**架构：** 在 `configureChromium.ts` 最早处把 Electron 的 `userData`/`temp` 指向启动器注入的 `AIONUI_PORTABLE_ROOT` 下的 `Data`；根目录新增一个几十 KB 的 .NET 启动器 `AionUi.exe`；新增 `scripts/build-portable-win.js` 用 electron-builder 的 `dir` 产物组装 `Program\` + 启动器 + `portable` + `Data\` 并打成 zip；新增 CI workflow 只构建 win-x64。

**技术栈：** Electron 37、electron-vite、electron-builder、TypeScript、Vitest、.NET Framework `csc.exe`、GitHub Actions。

**规格：** `docs/superpowers/specs/2026-12-12-portable-win-design.md`

## 全局约束

- 目标平台仅 Windows 11 x64；其他平台/架构不在维护范围。
- 版本号沿用 `package.json` 的 `2.2.2`；产物名固定为 `AionUi-<version>-win-x64-portable.zip`。
- 便携目录布局固定：根目录 `AionUi.exe`（启动器）、`portable`（空标志文件）、`Program\`、`Data\`。
- 便携模式下不得写入 `%APPDATA%\AionUi`；`Data\` 下含 `aionui\`、`config\`、`logs\`、`temp\`。
- 启动器必须注入环境变量 `AIONUI_PORTABLE_ROOT=<根目录>` 与 `AIONUI_DISABLE_AUTO_UPDATE=1`。
- 语言仅保留 `zh-CN` 与 `en-US`；`DEFAULT_LANGUAGE` 为 `en-US`。
- 提交信息使用仓库现有风格（英文 Conventional Commits）。

## 审查重点（Review Focus）

- `portable` 标志缺失时，主程序必须返回 `null`（退回 `%APPDATA%` 安装版行为），不能把任意目录当数据根。
- `AIONUI_PORTABLE_ROOT` 指向不存在或相对路径时，要被规范化为绝对路径并创建目录。
- 直接双击 `Program\AionUi.exe`（无环境变量）时，要能通过上级目录的 `portable` 标志识别便携根。
- 系统语言为 `ja`/`de` 等已移除语言时，必须回退到 `en-US` 而不是崩溃或保留旧映射。
- 启动器退出码与命令行参数必须透传；`portable` 缺失时不得静默进入便携模式。

## 文件结构

- 创建 `packages/desktop/src/process/utils/portableRoot.ts`：便携根解析与路径应用（纯逻辑，可单测）。
- 修改 `packages/desktop/src/process/utils/configureChromium.ts`：在所有分支最早处接入便携判定。
- 创建 `launcher/AionUi.Launcher.cs`：启动器源码。
- 创建 `scripts/build-portable-win.js`：构建/组装/打包脚本（含可单测的布局组装函数）。
- 修改 `packages/desktop/electron-builder.yml`：仅补充 dir 目标所需的最小配置（若 CLI 已足够则不改）。
- 修改 `package.json`：新增 `build:portable:win` 脚本。
- 修改 `packages/desktop/src/common/config/i18n-config.json`、`common/config/i18n.ts`、`renderer/services/i18n/index.ts`、`renderer/pages/login/index.tsx`，删除多余语言目录。
- 创建 `.github/workflows/portable-win.yml`；修改 `.github/workflows/_build-reusable.yml` 的 artifact 上传路径。
- 测试：`tests/unit/process/portableRoot.test.ts`、`tests/unit/common/i18n.test.ts`（更新）、`tests/unit/build-scripts/portableLayout.test.ts`。

---

### 任务 1：便携根解析与路径应用

**文件：**

- 创建：`packages/desktop/src/process/utils/portableRoot.ts`
- 测试：`tests/unit/process/portableRoot.test.ts`

- [ ] **步骤 1：编写失败的测试**

```ts
import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { resolvePortableRoot, applyPortablePaths } from '@/process/utils/portableRoot';

const noopExists = () => false;

describe('resolvePortableRoot', () => {
  it('uses AIONUI_PORTABLE_ROOT when provided', () => {
    const r = resolvePortableRoot({
      env: { AIONUI_PORTABLE_ROOT: 'E:/pendrive/AionUi' },
      execPath: 'E:/pendrive/AionUi/Program/AionUi.exe',
      exists: noopExists,
    });
    expect(r).not.toBeNull();
    expect(r!.root).toBe(path.resolve('E:/pendrive/AionUi'));
    expect(r!.dataDir).toBe(path.join(r!.root, 'Data'));
    expect(r!.tempDir).toBe(path.join(r!.dataDir, 'temp'));
  });

  it('detects portable marker above the Program directory', () => {
    const expectedRoot = path.resolve('F:/app');
    const r = resolvePortableRoot({
      env: {},
      execPath: 'F:/app/Program/AionUi.exe',
      exists: (p) => p === path.join(expectedRoot, 'portable'),
    });
    expect(r).not.toBeNull();
    expect(r!.root).toBe(expectedRoot);
    expect(r!.dataDir).toBe(path.join(expectedRoot, 'Data'));
  });

  it('returns null when no env override and no marker exist', () => {
    expect(resolvePortableRoot({ env: {}, execPath: 'C:/x/Program/AionUi.exe', exists: noopExists })).toBeNull();
    expect(
      resolvePortableRoot({ env: {}, execPath: 'C:/Program Files/AionUi/AionUi.exe', exists: noopExists })
    ).toBeNull();
  });
});

describe('applyPortablePaths', () => {
  it('points userData and temp into the portable Data dir', () => {
    const calls: Array<[string, string]> = [];
    const app = { setPath: (name: string, value: string) => calls.push([name, value]) };
    const r = resolvePortableRoot({
      env: { AIONUI_PORTABLE_ROOT: 'E:/p/AionUi' },
      execPath: 'E:/p/AionUi/Program/AionUi.exe',
      exists: noopExists,
    })!;
    applyPortablePaths(app, r);
    const root = path.resolve('E:/p/AionUi');
    expect(calls).toContainEqual(['userData', path.join(root, 'Data')]);
    expect(calls).toContainEqual(['temp', path.join(root, 'Data', 'temp')]);
  });
});
```

- [ ] **步骤 2：运行测试验证失败**

运行：`bunx vitest run tests/unit/process/portableRoot.test.ts`
预期：FAIL，提示无法解析 `@/process/utils/portableRoot`。

- [ ] **步骤 3：实现 `portableRoot.ts`**

导出签名（实现者编写函数体，按下述规则）：

```ts
export interface PortableResolution {
  /** 便携根目录（包含 portable、Program、Data 的目录） */
  root: string;
  dataDir: string;
  tempDir: string;
}

export function resolvePortableRoot(options: {
  env: Record<string, string | undefined>;
  execPath: string;
  exists?: (path: string) => boolean;
}): PortableResolution | null;

export function applyPortablePaths(
  app: { setPath: (name: 'userData' | 'temp', value: string) => void },
  resolution: PortableResolution
): void;
```

规则：

- `exists` 缺省为 `fs.existsSync`。
- `env.AIONUI_PORTABLE_ROOT` 非空：`root = path.resolve(value)`，**不**再校验 `portable` 文件（启动器已确认，信任环境变量）。
- 否则取 `execDir = path.dirname(execPath)`；当 `path.basename(execDir).toLowerCase() === 'program'` 且 `exists(path.join(execDir, '..', 'portable'))` 时，`root = path.resolve(path.join(execDir, '..'))`。
- 否则返回 `null`。
- `dataDir = path.join(root, 'Data')`，`tempDir = path.join(dataDir, 'temp')`。
- `applyPortablePaths` 依次调用 `app.setPath('userData', dataDir)`、`app.setPath('temp', tempDir)`，并用 `fs.mkdirSync(dataDir, { recursive: true })` 建目录。

- [ ] **步骤 4：运行测试验证通过**

运行：`bunx vitest run tests/unit/process/portableRoot.test.ts`
预期：PASS（3 + 1 个用例）。

- [ ] **步骤 5：Commit**

```bash
git add packages/desktop/src/process/utils/portableRoot.ts tests/unit/process/portableRoot.test.ts
git commit -m "feat: resolve portable data root"
```

---

### 任务 2：在主进程最早处接入便携路径

**文件：**

- 修改：`packages/desktop/src/process/utils/configureChromium.ts`（文件顶部导入区与第一个可执行语句之间）
- 测试：`tests/unit/process/configureChromiumPortableOrder.test.ts`

- [ ] **步骤 1：编写失败的测试**

```ts
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

describe('configureChromium portable ordering', () => {
  it('resolves the portable root before any other userData decision', () => {
    const src = readFileSync(
      path.resolve(process.cwd(), 'packages/desktop/src/process/utils/configureChromium.ts'),
      'utf-8'
    );
    const portableIdx = src.indexOf('resolvePortableRoot');
    const e2eIdx = src.indexOf('e2eUserDataDir');
    expect(portableIdx).toBeGreaterThan(-1);
    expect(e2eIdx).toBeGreaterThan(-1);
    expect(portableIdx).toBeLessThan(e2eIdx);
  });
});
```

- [ ] **步骤 2：运行测试验证失败**

运行：`bunx vitest run tests/unit/process/configureChromiumPortableOrder.test.ts`
预期：FAIL（`resolvePortableRoot` 尚不存在于该文件）。

- [ ] **步骤 3：修改 `configureChromium.ts`**

- 在文件顶部 import 区加入：

```ts
import { resolvePortableRoot, applyPortablePaths } from './portableRoot';
```

- 在 `e2eUserDataDir` 常量定义**之前**插入：

```ts
// Portable mode: redirect all Electron state (userData/session/temp) into the
// portable Data directory before any other getPath('userData') call.
const portableResolution = resolvePortableRoot({
  env: process.env,
  execPath: app.getPath('exe'),
});
if (portableResolution) {
  applyPortablePaths(app, portableResolution);
}
```

- [ ] **步骤 4：运行测试验证通过**

运行：`bunx vitest run tests/unit/process/configureChromiumPortableOrder.test.ts tests/unit/process/portableRoot.test.ts`
预期：全部 PASS。

- [ ] **步骤 5：Commit**

```bash
git add packages/desktop/src/process/utils/configureChromium.ts tests/unit/process/configureChromiumPortableOrder.test.ts
git commit -m "feat: enable portable data dir at startup"
```

---

### 任务 3：启动器

**文件：**

- 创建：`launcher/AionUi.Launcher.cs`

- [ ] **步骤 1：实现启动器源码**

创建 `launcher/AionUi.Launcher.cs`，完整内容如下（用 C# 编写，`/target:winexe` 编译，无第三方依赖）：

```csharp
using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Windows.Forms;

internal static class Launcher
{
    private static string Quote(string value)
    {
        if (value.IndexOfAny(new[] { ' ', '\t', '"' }) < 0) return value;
        var sb = new StringBuilder();
        sb.Append('"');
        int slashes = 0;
        foreach (char c in value)
        {
            if (c == '\\') { slashes++; continue; }
            if (c == '"') { sb.Append('\\', slashes * 2 + 1); sb.Append('"'); }
            else { sb.Append('\\', slashes); sb.Append(c); }
            slashes = 0;
        }
        sb.Append('\\', slashes * 2);
        sb.Append('"');
        return sb.ToString();
    }

    private static string BuildArguments(string[] args)
    {
        var sb = new StringBuilder();
        for (int i = 0; i < args.Length; i++)
        {
            if (i > 0) sb.Append(' ');
            sb.Append(Quote(args[i]));
        }
        return sb.ToString();
    }

    [STAThread]
    private static int Main(string[] args)
    {
        string root = Path.GetFullPath(AppContext.BaseDirectory).TrimEnd(Path.DirectorySeparatorChar);
        string marker = Path.Combine(root, "portable");

        if (!File.Exists(marker))
        {
            MessageBox.Show(
                "Missing 'portable' marker next to AionUi.exe. Restore the portable folder or run Program\\AionUi.exe directly.",
                "AionUi Portable",
                MessageBoxButtons.OK,
                MessageBoxIcon.Warning);
            return 2;
        }

        string program = Path.Combine(root, "Program", "AionUi.exe");
        if (!File.Exists(program))
        {
            MessageBox.Show("Cannot find Program\\AionUi.exe.", "AionUi Portable", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 3;
        }

        var start = new ProcessStartInfo
        {
            FileName = program,
            WorkingDirectory = Path.Combine(root, "Program"),
            UseShellExecute = false,
        };
        start.Arguments = BuildArguments(args);
        start.EnvironmentVariables["AIONUI_PORTABLE_ROOT"] = root;
        start.EnvironmentVariables["AIONUI_DISABLE_AUTO_UPDATE"] = "1";

        try
        {
            using (Process p = Process.Start(start))
            {
                p.WaitForExit();
                return p.ExitCode;
            }
        }
        catch (Exception ex)
        {
            MessageBox.Show("Failed to start AionUi: " + ex.Message, "AionUi Portable", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 4;
        }
    }
}
```

- [ ] **步骤 2：编译验证**

运行（PowerShell）：

```powershell
$csc = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
& $csc /nologo /target:winexe /out:$env:TEMP\AionUi.Launcher.Test.exe /reference:System.Windows.Forms.dll launcher/AionUi.Launcher.cs
if ($LASTEXITCODE -ne 0) { exit 1 }
Get-Item $env:TEMP\AionUi.Launcher.Test.exe | Select-Object Name,Length
```

预期：退出码 0，输出一个 PE 文件及大小。

- [ ] **步骤 3：Commit**

```bash
git add launcher/AionUi.Launcher.cs
git commit -m "feat: add portable launcher"
```

---

### 任务 4：仅保留简中/美英

**文件：**

- 删除：`packages/desktop/src/renderer/services/i18n/locales/{ja-JP,zh-TW,ko-KR,tr-TR,ru-RU,uk-UA,pt-BR,de-DE,es-ES,fr-FR,fa-IR}`
- 修改：`packages/desktop/src/common/config/i18n-config.json`
- 修改：`packages/desktop/src/common/config/i18n.ts`
- 修改：`packages/desktop/src/renderer/services/i18n/index.ts`
- 修改：`packages/desktop/src/renderer/pages/login/index.tsx`
- 测试：`tests/unit/common/i18n.test.ts`（更新）

- [ ] **步骤 1：更新失败的测试**

将 `tests/unit/common/i18n.test.ts` 中 `normalizeLanguageCode` 的用例替换为：

```ts
it('passes through exact supported tags', () => {
  expect(normalizeLanguageCode('en-US')).toBe('en-US');
  expect(normalizeLanguageCode('zh-CN')).toBe('zh-CN');
});

it('normalizes underscores to hyphens', () => {
  expect(normalizeLanguageCode('zh_CN')).toBe('zh-CN');
  expect(normalizeLanguageCode('en_US')).toBe('en-US');
});

it('resolves any zh variant to zh-CN (no Traditional Chinese support)', () => {
  expect(normalizeLanguageCode('zh')).toBe('zh-CN');
  expect(normalizeLanguageCode('zh-HK')).toBe('zh-CN');
  expect(normalizeLanguageCode('zh-MO')).toBe('zh-CN');
  expect(normalizeLanguageCode('zh-Hant')).toBe('zh-CN');
  expect(normalizeLanguageCode('zh-Hant-HK')).toBe('zh-CN');
  expect(normalizeLanguageCode('zh-TW')).toBe('zh-CN');
});

it('falls back to en-US for removed and unsupported languages', () => {
  expect(normalizeLanguageCode('ja')).toBe('en-US');
  expect(normalizeLanguageCode('de-DE')).toBe('en-US');
  expect(normalizeLanguageCode('fr')).toBe('en-US');
  expect(normalizeLanguageCode('fa')).toBe('en-US');
  expect(normalizeLanguageCode('it')).toBe(DEFAULT_LANGUAGE);
  expect(normalizeLanguageCode('')).toBe(DEFAULT_LANGUAGE);
});
```

- [ ] **步骤 2：运行测试验证失败**

运行：`bunx vitest run tests/unit/common/i18n.test.ts`
预期：FAIL（`ja` 仍映射到 `ja-JP` 等）。

- [ ] **步骤 3：修改源码**

- `i18n-config.json`：`supportedLanguages` 改为 `["zh-CN","en-US"]`。
- `common/config/i18n.ts`：`normalizeLanguageCode` 改为——先按 `SUPPORTED_LANGUAGES` 精确匹配；若 `lower.startsWith('zh')` 返回 `'zh-CN'`；否则返回 `DEFAULT_LANGUAGE`。删除 ja/ko/tr/ru/uk/pt/de/es/fr/fa 与 zh-Hant→zh-TW 的所有分支。
- `renderer/services/i18n/index.ts`：仅保留 `import enUS`、`import zhCN`，`localeData` 只含这两个键。
- `renderer/pages/login/index.tsx`：`supportedLanguages` 数组只保留 `{ code: 'zh-CN', label: '简体中文' }` 与 `{ code: 'en-US', label: 'English' }`。
- 删除上述 11 个 locale 目录。

- [ ] **步骤 4：运行测试验证通过**

运行：`bunx vitest run tests/unit/common/i18n.test.ts && node scripts/check-i18n.js`
预期：Vitest PASS；`check-i18n.js` 无错误（退出码 0）。

- [ ] **步骤 5：Commit**

```bash
git add -A packages/desktop/src/common/config/i18n-config.json packages/desktop/src/common/config/i18n.ts packages/desktop/src/renderer/services/i18n packages/desktop/src/renderer/pages/login/index.tsx tests/unit/common/i18n.test.ts
git commit -m "feat: keep only zh-CN and en-US locales"
```

---

### 任务 5：便携版构建脚本

**文件：**

- 创建：`scripts/build-portable-win.js`
- 测试：`tests/unit/build-scripts/portableLayout.test.ts`
- 修改：`package.json`（新增脚本）

- [ ] **步骤 1：编写失败的测试**

```ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { buildPortableLayout } from '../../../scripts/build-portable-win.js';

describe('buildPortableLayout', () => {
  let tmp: string;
  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aionui-portable-'));
    fs.mkdirSync(path.join(tmp, 'win-unpacked'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'win-unpacked', 'AionUi.exe'), 'dummy');
    fs.writeFileSync(path.join(tmp, 'launcher.exe'), 'dummy');
  });
  afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

  it('assembles Program, launcher, portable marker and Data, then zips', () => {
    const zip = buildPortableLayout({
      unpackedDir: path.join(tmp, 'win-unpacked'),
      outputDir: tmp,
      launcherExe: path.join(tmp, 'launcher.exe'),
      version: '2.2.2',
    });
    expect(zip).toBe(path.join(tmp, 'AionUi-2.2.2-win-x64-portable.zip'));
    const root = path.join(tmp, 'AionUi');
    expect(fs.existsSync(path.join(root, 'Program', 'AionUi.exe'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'AionUi.exe'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'portable'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'Data'))).toBe(true);
    expect(fs.existsSync(zip)).toBe(true);
    const entries = execFileSync('tar', ['-tf', zip], { encoding: 'utf-8' });
    expect(entries).toContain('AionUi/portable');
    expect(entries).toContain('AionUi/Program/AionUi.exe');
  });
});
```

- [ ] **步骤 2：运行测试验证失败**

运行：`bunx vitest run tests/unit/build-scripts/portableLayout.test.ts`
预期：FAIL（模块不存在）。

- [ ] **步骤 3：实现 `scripts/build-portable-win.js`**

用 CommonJS 或 ESM 均可，导出 `buildPortableLayout`：

```js
function buildPortableLayout({ unpackedDir, outputDir, launcherExe, version }) {
  // 返回 zip 绝对路径
}
```

规则：

- 组装根目录固定为 `<outputDir>/AionUi`；若已存在先删除。
- `fs.cpSync(unpackedDir, <root>/Program, { recursive: true })`。
- `fs.copyFileSync(launcherExe, <root>/AionUi.exe)`。
- `fs.writeFileSync(<root>/portable, '')`。
- `fs.mkdirSync(<root>/Data, { recursive: true })`。
- zip 路径 `<outputDir>/AionUi-<version>-win-x64-portable.zip`；已存在先删除。
- 压缩：优先使用 `tar -a -c -f <zip> -C <outputDir> AionUi`（Win11 自带 bsdtar）；失败则回退 `Compress-Archive -Path <root> -DestinationPath <zip> -Force`。

脚本主流程（`main()`，仅在直接执行时运行，`require.main === module` 判断）：

1. `execSync('bunx electron-vite build --config packages/desktop/electron.vite.config.ts', { stdio: 'inherit' })`
2. `execSync('bunx electron-builder --config packages/desktop/electron-builder.yml --config.win.target=dir --win --x64 --publish=never', { stdio: 'inherit' })`
3. 编译启动器：定位 `C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe`，执行 `/nologo /target:winexe /out:<dist>/AionUi.exe /reference:System.Windows.Forms.dll <repo>/launcher/AionUi.Launcher.cs`
4. `buildPortableLayout({ unpackedDir: 'out/win-unpacked', outputDir: 'out', launcherExe: <dist>/AionUi.exe, version: <package.json version> })`
5. 打印 zip 路径。

参数：接受 `x64` / `--win` / `--x64` 忽略即可（保持与 CI 命令兼容）。

- [ ] **步骤 4：运行测试验证通过**

运行：`bunx vitest run tests/unit/build-scripts/portableLayout.test.ts`
预期：PASS。

- [ ] **步骤 5：在 `package.json` 增加脚本**

`"build:portable:win": "node scripts/build-portable-win.js x64 --win --x64"`（放在 `build-win:x64` 附近）。

- [ ] **步骤 6：Commit**

```bash
git add scripts/build-portable-win.js tests/unit/build-scripts/portableLayout.test.ts package.json
git commit -m "feat: add portable windows build script"
```

---

### 任务 6：CI 工作流

**文件：**

- 创建：`.github/workflows/portable-win.yml`
- 修改：`.github/workflows/_build-reusable.yml`（artifact 清理与上传路径）

- [ ] **步骤 1：创建 `portable-win.yml`**

```yaml
name: 'Portable Win11 x64'

on:
  workflow_dispatch:
    inputs:
      branch:
        description: 'Branch to build from'
        required: true
        default: 'portable-win'
        type: string
  push:
    branches: [portable-win]

permissions:
  contents: write
  actions: write

jobs:
  build:
    uses: ./.github/workflows/_build-reusable.yml
    with:
      matrix: '{"include":[{"platform":"windows-x64","os":"windows-2022","command":"node scripts/build-portable-win.js x64 --win --x64","artifact-name":"windows-portable-x64","arch":"x64"}]}'
      ref: ${{ github.event.inputs.branch || github.ref_name }}
      skip_code_quality: false
      upload_installers_only: false
      append_commit_hash: false
    secrets: inherit
```

- [ ] **步骤 2：修改 `_build-reusable.yml` 的产物保留与上传**

- 「Clean up non-installer artifacts」的 `rm` 命令改为不删除便携包：
  `rm -f out/*.blockmap out/*.yml out/builder-debug.yml 2>/dev/null || true`，并保留除 `*-portable.zip` 外的 zip：`find out -maxdepth 1 -name '*.zip' ! -name '*-portable.zip' -delete 2>/dev/null || true`
- 「Upload build artifacts」的 `path` 列表末尾增加一行 `out/*-portable.zip`。

- [ ] **步骤 3：验证 YAML**

运行：

```bash
node -e "const y=require('js-yaml'),fs=require('fs');for(const f of ['.github/workflows/portable-win.yml','.github/workflows/_build-reusable.yml']){y.load(fs.readFileSync(f,'utf8'));console.log('ok',f)}"
```

预期：两行 `ok ...`，无异常。

- [ ] **步骤 4：Commit**

```bash
git add .github/workflows/portable-win.yml .github/workflows/_build-reusable.yml
git commit -m "ci: build win11 x64 portable artifact"
```

---

### 任务 7：推送、云编译与端到端验收

**文件：**

- 修改：`README.md`（新增「Windows 便携版」小节，说明布局、`portable` 标志、Data 含义、自动更新已禁用、影子系统建议把整个目录放入排除区）

- [ ] **步骤 1：补充 README**

在 README 中加入简短使用说明，至少覆盖：解压即用、勿删 `portable`、所有数据在 `Data\`、升级方式为整体替换、跨机器首次需重新登录。

- [ ] **步骤 2：提交并推送**

```bash
git add README.md
git commit -m "docs: document portable windows edition"
git push -u origin portable-win
```

- [ ] **步骤 3：触发并核对 CI**

在 GitHub Actions 运行 `Portable Win11 x64`，确认构建成功且产物 `windows-portable-x64` 中包含 `AionUi-2.2.2-win-x64-portable.zip`。

- [ ] **步骤 4：按验收标准实测**

1. 解压到任意目录，双击根目录 `AionUi.exe` 正常启动。
2. 运行期间 `%APPDATA%\AionUi` 不再被写入；`Data\` 下出现 `aionui\`、\`config\`、\`logs\`。
3. 设置中语言只有简体中文/English，切换生效。
4. 同一台电脑同一账户下，U 盘换盘符/目录再次启动保持登录；影子系统重启还原后仍保持登录（便携目录位于排除区时）。
5. 断网启动不触发任何更新检查。

- [ ] **步骤 5：Commit（如有修正）**

若实测发现回归，修复后提交并推送，重复步骤 3-4。
