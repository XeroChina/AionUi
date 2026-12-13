/**
 * @license
 * Copyright 2026 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'node:fs';
import path from 'node:path';

export interface PortableResolution {
  /** 便携根目录（包含 portable、Program、Data 的目录） */
  root: string;
  dataDir: string;
  tempDir: string;
}

/**
 * Resolve the portable installation root, if this launch is in portable mode.
 *
 * Two triggers, in priority order:
 *  1. AIONUI_PORTABLE_ROOT env var, set by the launcher only after it has
 *     confirmed the `portable` marker exists. Trusted as-is.
 *  2. Running Program\AionUi.exe directly with a `portable` marker next to
 *     the Program directory (defensive fallback).
 *
 * Returns null when neither applies, so the caller keeps the packaged-app
 * default (%APPDATA%\<app>) behavior.
 */
export function resolvePortableRoot(options: {
  env: Record<string, string | undefined>;
  execPath: string;
  exists?: (path: string) => boolean;
}): PortableResolution | null {
  const exists = options.exists ?? fs.existsSync;

  let root: string | null = null;
  const envRoot = options.env.AIONUI_PORTABLE_ROOT?.trim();
  if (envRoot) {
    root = path.resolve(envRoot);
  } else {
    const execDir = path.dirname(path.resolve(options.execPath));
    if (path.basename(execDir).toLowerCase() === 'program') {
      const candidate = path.resolve(path.join(execDir, '..'));
      if (exists(path.join(candidate, 'portable'))) {
        root = candidate;
      }
    }
  }

  if (!root) return null;

  const dataDir = path.join(root, 'Data');
  return { root, dataDir, tempDir: path.join(dataDir, 'temp') };
}

/**
 * Point Electron's persistent state at the portable Data directory.
 * Must run before any app.getPath('userData') / app.getPath('temp') call.
 */
export function applyPortablePaths(
  app: { setPath: (name: 'userData' | 'temp' | 'logs', value: string) => void },
  resolution: PortableResolution
): void {
  fs.mkdirSync(resolution.dataDir, { recursive: true });
  app.setPath('userData', resolution.dataDir);
  app.setPath('temp', resolution.tempDir);
  // Electron's logs dir does not follow userData on Windows; point it into Data too.
  app.setPath('logs', path.join(resolution.dataDir, 'logs'));
}
