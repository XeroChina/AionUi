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
    expect(fs.existsSync(path.join(root, 'patch-portable-agents.js'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'Data'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'Data', '.gitkeep'))).toBe(true);
    expect(fs.existsSync(zip)).toBe(true);
    // bsdtar treats a drive-letter path as a remote host, so list from the zip's own directory.
    const entries = execFileSync('tar', ['-tf', path.basename(zip)], {
      cwd: path.dirname(zip),
      encoding: 'utf-8',
    });
    expect(entries).toContain('AionUi/portable');
    expect(entries).toContain('AionUi/patch-portable-agents.js');
    expect(entries).toContain('AionUi/Data/.gitkeep');
    expect(entries).toContain('AionUi/Program/AionUi.exe');
  });
});
