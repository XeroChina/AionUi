import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const { verifyDownloadedArchive } = require('../../../packages/shared-scripts/src/prepare-aioncore');

const win32It = process.platform === 'win32' ? it : it.skip;

describe('verifyDownloadedArchive', () => {
  win32It('rejects a readable archive that does not contain the expected binary, with diagnostics', () => {
    const dir = mkdtempSync(join(tmpdir(), 'aionui-dl-check-'));
    try {
      const stage = join(dir, 'stage');
      mkdirSync(stage, { recursive: true });
      writeFileSync(join(stage, 'readme.txt'), 'not the binary');
      const archivePath = join(dir, 'aioncore.zip');
      execFileSync('tar', ['-a', '-c', '-f', archivePath, '-C', stage, 'readme.txt'], { stdio: 'inherit' });

      expect(() =>
        verifyDownloadedArchive({
          archivePath,
          binaryName: 'aioncore.exe',
          url: 'https://example.invalid/aioncore-v0.2.2-x86_64-pc-windows-msvc.zip',
        })
      ).toThrow(/missing "aioncore\.exe".*example\.invalid.*readme\.txt/is);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('defers to the extraction step when the archive cannot be listed at all', () => {
    const dir = mkdtempSync(join(tmpdir(), 'aionui-dl-check-'));
    try {
      const archivePath = join(dir, 'aioncore.zip');
      // A mocked PATH toolchain / non-archive error page: no listing available.
      writeFileSync(archivePath, '<html>rate limited by CDN</html>');
      expect(() =>
        verifyDownloadedArchive({ archivePath, binaryName: 'aioncore.exe', url: 'https://example.invalid/x.zip' })
      ).not.toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
