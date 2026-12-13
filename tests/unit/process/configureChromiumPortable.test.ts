import { afterAll, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const hoistedRoot = path.join(os.tmpdir(), 'aionui-cc-portable-test');

vi.mock('electron', async () => {
  const osMod = await import('node:os');
  const fsMod = await import('node:fs');
  const pathMod = await import('node:path');
  const root = pathMod.join(osMod.tmpdir(), 'aionui-cc-portable-test');
  fsMod.mkdirSync(pathMod.join(root, 'Program'), { recursive: true });
  fsMod.writeFileSync(pathMod.join(root, 'portable'), '');
  const calls: Array<{ name: string; value: string }> = [];
  (globalThis as unknown as { __AIONUI_CC_SETPATH__: typeof calls }).__AIONUI_CC_SETPATH__ = calls;
  return {
    app: {
      // Development mode on purpose: the portable redirect must win over the
      // dev app-name override, which runs later in configureChromium.
      isPackaged: false,
      getPath: (name: string) =>
        name === 'exe' ? pathMod.join(root, 'Program', 'AionUi.exe') : pathMod.join(root, 'userData-fallback'),
      setPath: (name: string, value: string) => {
        calls.push({ name, value });
      },
      setName: vi.fn(),
    },
  };
});

describe('configureChromium portable integration', () => {
  afterAll(() => {
    fs.rmSync(hoistedRoot, { recursive: true, force: true });
    delete process.env.AIONUI_DISABLE_AUTO_UPDATE;
  });

  it('redirects userData and temp to the portable Data dir before dev overrides', async () => {
    await import('@/process/utils/configureChromium');
    const calls = (globalThis as unknown as { __AIONUI_CC_SETPATH__: Array<{ name: string; value: string }> })
      .__AIONUI_CC_SETPATH__;
    const userDataCalls = calls.filter((c) => c.name === 'userData');
    expect(userDataCalls.length).toBeGreaterThan(0);
    // The last word wins for Electron: portable must be applied after nothing else.
    expect(userDataCalls[userDataCalls.length - 1].value).toBe(path.join(hoistedRoot, 'Data'));
    expect(calls).toContainEqual({ name: 'temp', value: path.join(hoistedRoot, 'Data', 'temp') });
    // The launcher normally sets this; direct Program\AionUi.exe launches must
    // also stay clear of the NSIS auto-updater.
    expect(process.env.AIONUI_DISABLE_AUTO_UPDATE).toBe('1');
  });
});
