/**
 * Portable startup patch: repoint the builtin CodeBuddy agent at a locally
 * installed CLI instead of the npx-bridged npm package.
 *
 * AionCore seeds CodeBuddy as `npx -y --package @tencent-ai/codebuddy-code
 * codebuddy --acp`. That JS bundle cold-starts slowly and can miss the ACP
 * initialize timeout, so AionUi reports `acp_init_failed`. A locally installed
 * CodeBuddy CLI (same version, shared ~/.codebuddy login) starts instantly.
 *
 * The launcher runs this before Program\AionUi.exe. Everything is best-effort:
 * a missing DB (first run), missing table, or missing local CLI is a no-op, and
 * no error ever blocks startup. Re-running is idempotent, so if a backend
 * migration restores the npx command the next launch repairs it again.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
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

if (require.main === module) {
  const root = process.argv[2] || process.env.AIONUI_PORTABLE_ROOT;
  if (root) {
    const pathDirs = (process.env.PATH || '').split(path.delimiter);
    const codebuddyPath = resolveCodebuddyCommand(pathDirs);
    const outcome = patchPortableAgents({ root, codebuddyPath });
    console.log('[portable-patch] ' + outcome.reason);
  }
}

module.exports = { patchPortableAgents, resolveCodebuddyCommand };
