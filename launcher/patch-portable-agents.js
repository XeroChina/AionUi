/**
 * Portable startup patch: repoint the builtin CodeBuddy agent at a locally
 * installed CLI instead of the npx-bridged npm package.
 *
 * AionCore seeds CodeBuddy as `npx -y --package @tencent-ai/codebuddy-code
 * codebuddy --acp`. That JS bundle cold-starts slowly and can miss the ACP
 * initialize timeout, so AionUi reports `acp_init_failed`. A locally installed
 * CodeBuddy CLI (same version, shared ~/.codebuddy login) starts instantly.
 *
 * The launcher runs this before Program\AionUi.exe (fast path for an existing
 * Data dir) and again in the background with --wait (first launch, where
 * aioncore creates the database only after the app has started). Everything is
 * best-effort: a missing DB, missing/unusable CLI, or any failure never blocks
 * startup. Re-running is idempotent, so a backend migration that restores the
 * npx command is repaired on the next launch.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');

const AGENT_BACKEND = 'codebuddy';
const BRIDGE_COMMAND = 'npx';
const LOCAL_ARGS = ['--acp'];

function resolveCodebuddyCommand(pathDirs) {
  if (!Array.isArray(pathDirs)) return null;
  for (const dir of pathDirs) {
    if (!dir || typeof dir !== 'string') continue;
    // Never point at npx's own cache: that is the slow JS bundle we are replacing.
    if (dir.includes('_npx')) continue;
    for (const name of ['codebuddy.cmd', 'codebuddy.exe', 'codebuddy']) {
      const candidate = path.join(dir, name);
      try {
        if (fs.statSync(candidate).isFile()) return candidate;
      } catch {
        // keep looking
      }
    }
  }
  return null;
}

/**
 * Confirm a candidate CLI exposes an ACP mode. --help needs no stdin (a
 * stdio handshake probe is unreliable through spawnSync's shell on Windows)
 * and returns promptly for a native install; it also rejects unrelated
 * same-named binaries on PATH.
 */
function validateAcpCli(command, { probe, timeoutMs = 8000 } = {}) {
  if (typeof probe === 'function') return Boolean(probe(command));
  try {
    const result = spawnSync(command, ['--help'], {
      encoding: 'utf8',
      timeout: timeoutMs,
      shell: true,
      windowsHide: true,
    });
    return /--acp\b/.test(String(result.stdout || '') + String(result.stderr || ''));
  } catch {
    return false;
  }
}

/** Synchronous bounded wait for the backend database (first launch). */
function waitForDatabase(dbPath, { timeoutMs = 0, intervalMs = 500 } = {}) {
  if (fs.existsSync(dbPath)) return true;
  if (timeoutMs <= 0) return false;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    // Atomics.wait gives a blocking sleep without timers (this is a CLI script).
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.max(1, intervalMs));
    if (fs.existsSync(dbPath)) return true;
  }
  return false;
}

function logPath(root) {
  return path.join(root, 'Data', 'logs', 'portable-patch.log');
}

function appendLog(root, message) {
  try {
    const file = logPath(root);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, `[${new Date().toISOString()}] ${message}\n`);
  } catch {
    // Logging must never break startup.
  }
}

function cachePath(root) {
  return path.join(root, 'Data', 'config', 'portable-agents-patch.json');
}

function isValidationCached(root, command) {
  try {
    const cached = JSON.parse(fs.readFileSync(cachePath(root), 'utf8'));
    return cached && cached.command === command;
  } catch {
    return false;
  }
}

function writeValidationCache(root, command) {
  try {
    const file = cachePath(root);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ command, validatedAt: Date.now() }));
  } catch {
    // Cache is an optimisation only.
  }
}

function patchPortableAgents({ root, codebuddyPath, dbPath }) {
  const result = { changed: false, reason: '' };
  const database = dbPath || path.join(root, 'Data', 'aionui', 'aionui-backend.db');
  if (!fs.existsSync(database)) {
    result.reason = 'no-database';
    return result;
  }
  if (!codebuddyPath) {
    result.reason = 'no-local-cli';
    return result;
  }

  let db;
  try {
    db = new DatabaseSync(database);
    const hasTable = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'agent_metadata'").get();
    if (!hasTable) {
      result.reason = 'no-table';
      return result;
    }

    // agent_id is an opaque random id; backend is the stable catalog key.
    const row = db
      .prepare('SELECT id, command, agent_source_info FROM agent_metadata WHERE backend = ? AND agent_source = ?')
      .get(AGENT_BACKEND, 'builtin');
    if (!row) {
      result.reason = 'no-agent';
      return result;
    }
    // Already repaired (or the user changed it themselves): leave it alone.
    if (row.command !== BRIDGE_COMMAND) {
      result.reason = 'already-local';
      return result;
    }

    let sourceInfo = {};
    try {
      sourceInfo = JSON.parse(row.agent_source_info || '{}') || {};
    } catch {
      sourceInfo = {};
    }
    delete sourceInfo.bridge_binary;
    if (!sourceInfo.binary_name) sourceInfo.binary_name = AGENT_BACKEND;

    db.prepare(
      'UPDATE agent_metadata SET command = ?, args = ?, agent_source_info = ?, updated_at = ? WHERE id = ?'
    ).run(codebuddyPath, JSON.stringify(LOCAL_ARGS), JSON.stringify(sourceInfo), Date.now(), row.id);
    result.changed = true;
    result.reason = 'repointed';
    return result;
  } catch (error) {
    result.reason = 'error: ' + (error instanceof Error ? error.message : String(error));
    return result;
  } finally {
    if (db) {
      try {
        db.close();
      } catch {
        /* ignore */
      }
    }
  }
}

/**
 * Full patch pass. Dependencies are injectable so the unit tests can exercise
 * every branch without spawning real processes or waiting on real timers.
 */
function runPortablePatch({ root, pathDirs, waitMs = 0, intervalMs = 500, resolveCli, probe, patch }) {
  const dbPath = path.join(root, 'Data', 'aionui', 'aionui-backend.db');
  const finish = (result, cli) => {
    appendLog(root, result.reason + (cli ? ' | ' + cli : ''));
    return result;
  };
  try {
    if (waitMs > 0) waitForDatabase(dbPath, { timeoutMs: waitMs, intervalMs });
    if (!fs.existsSync(dbPath)) return finish({ changed: false, reason: 'no-database' });

    const cli = typeof resolveCli === 'function' ? resolveCli() : resolveCodebuddyCommand(pathDirs || []);
    if (!cli) return finish({ changed: false, reason: 'no-local-cli' });

    if (!isValidationCached(root, cli)) {
      if (!validateAcpCli(cli, { probe })) return finish({ changed: false, reason: 'cli-not-acp' }, cli);
      writeValidationCache(root, cli);
    }

    const apply = typeof patch === 'function' ? patch : patchPortableAgents;
    // On a first launch aioncore may create the DB file before its migrations
    // seed agent_metadata. Retry those transient states briefly in wait mode.
    const deadline = Date.now() + (waitMs > 0 ? 30000 : 0);
    let result;
    do {
      result = apply({ root, codebuddyPath: cli, dbPath });
      const transient =
        result.reason === 'no-table' || result.reason === 'no-agent' || result.reason.startsWith('error:');
      if (result.changed || !transient || Date.now() >= deadline) break;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.max(1, intervalMs));
    } while (Date.now() < deadline);
    return finish(result, cli);
  } catch (error) {
    return finish({ changed: false, reason: 'error: ' + (error instanceof Error ? error.message : String(error)) });
  }
}

if (require.main === module) {
  const root = process.argv[2] || process.env.AIONUI_PORTABLE_ROOT;
  if (root) {
    const waitMs = process.argv.includes('--wait') ? 60000 : 0;
    const pathDirs = (process.env.PATH || '').split(path.delimiter);
    const outcome = runPortablePatch({ root, pathDirs, waitMs });
    console.log('[portable-patch] ' + outcome.reason);
  }
}

module.exports = {
  patchPortableAgents,
  resolveCodebuddyCommand,
  validateAcpCli,
  waitForDatabase,
  runPortablePatch,
};
