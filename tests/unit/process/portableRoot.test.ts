import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolvePortableRoot, applyPortablePaths } from '@/process/utils/portableRoot';

describe('resolvePortableRoot', () => {
  let tmp: string;
  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aionui-portable-root-'));
  });
  afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

  it('uses AIONUI_PORTABLE_ROOT when provided', () => {
    const root = path.join(tmp, 'env-root');
    const r = resolvePortableRoot({
      env: { AIONUI_PORTABLE_ROOT: root },
      execPath: path.join(root, 'Program', 'AionUi.exe'),
    });
    expect(r).not.toBeNull();
    expect(r!.root).toBe(root);
    expect(r!.dataDir).toBe(path.join(root, 'Data'));
    expect(r!.tempDir).toBe(path.join(root, 'Data', 'temp'));
  });

  it('detects portable marker above the Program directory', () => {
    const root = path.join(tmp, 'marker-root');
    fs.mkdirSync(path.join(root, 'Program'), { recursive: true });
    fs.writeFileSync(path.join(root, 'portable'), '');
    const r = resolvePortableRoot({ env: {}, execPath: path.join(root, 'Program', 'AionUi.exe') });
    expect(r).not.toBeNull();
    expect(r!.root).toBe(root);
    expect(r!.dataDir).toBe(path.join(root, 'Data'));
  });

  it('returns null when no env override and no marker exist', () => {
    const root = path.join(tmp, 'plain');
    fs.mkdirSync(path.join(root, 'Program'), { recursive: true });
    expect(resolvePortableRoot({ env: {}, execPath: path.join(root, 'Program', 'AionUi.exe') })).toBeNull();
    expect(resolvePortableRoot({ env: {}, execPath: path.join(tmp, 'AionUi.exe') })).toBeNull();
  });
});

describe('applyPortablePaths', () => {
  it('creates Data and points userData/temp into it', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aionui-portable-apply-'));
    try {
      const calls: Array<[string, string]> = [];
      const app = { setPath: (name: string, value: string) => calls.push([name, value]) };
      const r = resolvePortableRoot({
        env: { AIONUI_PORTABLE_ROOT: tmp },
        execPath: path.join(tmp, 'Program', 'AionUi.exe'),
      })!;
      applyPortablePaths(app, r);
      expect(fs.existsSync(path.join(tmp, 'Data'))).toBe(true);
      expect(calls).toContainEqual(['userData', path.join(tmp, 'Data')]);
      expect(calls).toContainEqual(['temp', path.join(tmp, 'Data', 'temp')]);
      // Electron's logs dir does not follow userData on Windows; redirect it too.
      expect(calls).toContainEqual(['logs', path.join(tmp, 'Data', 'logs')]);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
