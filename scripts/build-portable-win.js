#!/usr/bin/env node
/**
 * Build the portable Windows 11 x64 edition of AionUi.
 *
 * Layout produced inside <outputDir>:
 *   AionUi/            portable root (copied anywhere, e.g. a U disk)
 *     AionUi.exe       launcher (sets AIONUI_PORTABLE_ROOT, starts Program\AionUi.exe)
 *     portable         marker file enabling portable mode
 *     Program/         electron-builder `dir` output
 *     Data/            created on first run; holds all user state
 *   AionUi-<version>-win-x64-portable.zip
 */

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: 'inherit', ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} exited with code ${result.status}`);
  }
}

function createZip(outputDir, rootName, zipPath) {
  fs.rmSync(zipPath, { force: true });

  // Win11 ships bsdtar, which writes a normal zip with `-a`. Keep every
  // argument drive-letter-free: bsdtar parses an absolute `C:\...` value as
  // a remote host spec, so run it from the output directory with plain names.
  const tar = spawnSync('tar', ['-a', '-c', '-f', path.basename(zipPath), '-C', '.', rootName], {
    cwd: outputDir,
    stdio: 'inherit',
  });
  if (tar.status === 0 && fs.existsSync(zipPath)) return;

  fs.rmSync(zipPath, { force: true });

  const powershell = spawnSync(
    'pwsh',
    [
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-Command',
      `Compress-Archive -Path '${path.join(outputDir, rootName)}' -DestinationPath '${zipPath}' -Force`,
    ],
    { stdio: 'inherit' }
  );
  if (powershell.status !== 0) {
    throw new Error(`failed to create ${zipPath}`);
  }
}

function buildPortableLayout({ unpackedDir, outputDir, launcherExe, version }) {
  const root = path.join(outputDir, 'AionUi');
  fs.rmSync(root, { recursive: true, force: true });
  fs.mkdirSync(root, { recursive: true });

  fs.cpSync(unpackedDir, path.join(root, 'Program'), { recursive: true });
  fs.copyFileSync(launcherExe, path.join(root, 'AionUi.exe'));
  // Shipped next to the launcher; AionUi.Launcher.exe runs it before startup.
  const agentsPatch = path.join(__dirname, '..', 'launcher', 'patch-portable-agents.js');
  if (fs.existsSync(agentsPatch)) {
    fs.copyFileSync(agentsPatch, path.join(root, 'patch-portable-agents.js'));
  }
  fs.writeFileSync(path.join(root, 'portable'), '');
  fs.mkdirSync(path.join(root, 'Data'), { recursive: true });
  // Keep the empty Data directory present inside the zip archive.
  fs.writeFileSync(path.join(root, 'Data', '.gitkeep'), '');

  const zipPath = path.join(outputDir, `AionUi-${version}-win-x64-portable.zip`);
  createZip(outputDir, 'AionUi', zipPath);
  return zipPath;
}

function main() {
  const repoRoot = path.resolve(__dirname, '..');
  const outDir = path.join(repoRoot, 'out');
  const pkg = require(path.join(repoRoot, 'package.json'));

  // Extra CLI tokens (x64 / --win / --x64) are accepted for CI compatibility and ignored.
  run('bunx', ['electron-vite', 'build', '--config', 'packages/desktop/electron.vite.config.ts'], { cwd: repoRoot });
  run(
    'bunx',
    [
      'electron-builder',
      '--config',
      'packages/desktop/electron-builder.yml',
      '--config.win.target=dir',
      '--win',
      '--x64',
      '--publish=never',
    ],
    { cwd: repoRoot }
  );

  const launcherExe = path.join(outDir, 'AionUi.Launcher.exe');
  run(
    'pwsh',
    [
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      path.join(repoRoot, 'scripts', 'compile-launcher.ps1'),
      '-OutputPath',
      launcherExe,
    ],
    { cwd: repoRoot }
  );

  const zip = buildPortableLayout({
    unpackedDir: path.join(outDir, 'win-unpacked'),
    outputDir: outDir,
    launcherExe,
    version: pkg.version,
  });

  // Keep only the deliverable in out/: the CI artifact glob would otherwise
  // also pick up the intermediate launcher exe and electron-builder debug yml.
  fs.rmSync(launcherExe, { force: true });
  fs.rmSync(path.join(outDir, 'builder-debug.yml'), { force: true });

  console.log(`[portable] built ${zip}`);
}

if (require.main === module) {
  main();
}

module.exports = { buildPortableLayout };
