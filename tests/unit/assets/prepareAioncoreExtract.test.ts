import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const { extractArchive } = require('../../../packages/shared-scripts/src/prepare-aioncore');

const win32It = process.platform === 'win32' ? it : it.skip;

describe('extractArchive (win32)', () => {
  win32It('extracts a release zip via bsdtar into the target directory', () => {
    const dir = mkdtempSync(join(tmpdir(), 'aionui-extract-'));
    try {
      const stage = join(dir, 'stage');
      mkdirSync(stage, { recursive: true });
      writeFileSync(join(stage, 'aioncore.exe'), 'dummy');
      const archive = join(dir, 'aioncore.zip');
      const out = join(dir, 'out');
      execFileSync('tar', ['-a', '-c', '-f', archive, '-C', stage, 'aioncore.exe'], { stdio: 'inherit' });
      extractArchive(archive, out, 'win32');
      expect(existsSync(join(out, 'aioncore.exe'))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
