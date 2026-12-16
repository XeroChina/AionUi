import { describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { verifyDownloadedArchive } = require('../../../packages/shared-scripts/src/prepare-aioncore');

describe('verifyDownloadedArchive', () => {
  it('rejects a corrupt/non-archive download with the URL and leading bytes in the error', () => {
    const dir = mkdtempSync(join(tmpdir(), 'aionui-dl-check-'));
    try {
      const archivePath = join(dir, 'aioncore.zip');
      writeFileSync(archivePath, '<html>rate limited by CDN</html>');
      expect(() =>
        verifyDownloadedArchive({
          archivePath,
          binaryName: 'aioncore.exe',
          url: 'https://example.invalid/aioncore-v0.2.2-x86_64-pc-windows-msvc.zip',
        })
      ).toThrow(/missing "aioncore\.exe".*example\.invalid.*rate limited/is);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects an empty archive instead of silently reporting a missing binary', () => {
    const dir = mkdtempSync(join(tmpdir(), 'aionui-dl-check-'));
    try {
      const archivePath = join(dir, 'aioncore.zip');
      writeFileSync(archivePath, '');
      expect(() =>
        verifyDownloadedArchive({ archivePath, binaryName: 'aioncore.exe', url: 'https://example.invalid/x.zip' })
      ).toThrow(/missing "aioncore\.exe"/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
