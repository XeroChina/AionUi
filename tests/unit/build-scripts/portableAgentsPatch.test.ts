import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const {
  patchPortableAgents,
  resolveCodebuddyCommand,
  validateAcpCli,
  waitForDatabase,
  runPortablePatch,
} = require('../../../launcher/patch-portable-agents.js');

const CREATE_TABLE = `
CREATE TABLE agent_metadata (
  id TEXT PRIMARY KEY NOT NULL,
  agent_id TEXT NOT NULL,
  name TEXT NOT NULL,
  backend TEXT,
  agent_type TEXT NOT NULL,
  agent_source TEXT NOT NULL,
  agent_source_info TEXT,
  command TEXT,
  args TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  command_override TEXT,
  updated_at INTEGER NOT NULL
);`;

function makeDb(root) {
  const dbPath = path.join(root, 'Data', 'aionui', 'aionui-backend.db');
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(CREATE_TABLE);
  db.prepare(`INSERT INTO agent_metadata
    (id, agent_id, name, backend, agent_type, agent_source, agent_source_info, command, args, enabled, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    '8b20fd41',
    '8b20fd41',
    'CodeBuddy',
    'codebuddy',
    'acp',
    'builtin',
    '{"binary_name":"codebuddy","bridge_binary":"npx"}',
    'npx',
    '["-y","--package","@tencent-ai/codebuddy-code","codebuddy","--acp"]',
    1,
    1
  );
  db.prepare(`INSERT INTO agent_metadata
    (id, agent_id, name, backend, agent_type, agent_source, agent_source_info, command, args, enabled, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    '2d23ff1c',
    '2d23ff1c',
    'Claude Code',
    'claude',
    'acp',
    'builtin',
    '{"binary_name":"claude"}',
    'claude',
    '["--acp"]',
    1,
    1
  );
  db.close();
  return dbPath;
}

function readRow(dbPath, backend) {
  const db = new DatabaseSync(dbPath);
  const row = db.prepare('SELECT * FROM agent_metadata WHERE backend = ?').get(backend);
  db.close();
  return row;
}

describe('patchPortableAgents', () => {
  let root;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'aionui-patch-'));
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it('repoints the npx-bridged CodeBuddy row at a local CLI', () => {
    const dbPath = makeDb(root);
    const local = path.join(root, 'bin', 'codebuddy.cmd');
    const result = patchPortableAgents({ root, codebuddyPath: local });

    expect(result.changed).toBe(true);
    const cb = readRow(dbPath, 'codebuddy');
    expect(cb.command).toBe(local);
    expect(JSON.parse(cb.args)).toEqual(['--acp']);
    expect(JSON.parse(cb.agent_source_info)).toEqual({ binary_name: 'codebuddy' });
    // Other agents are untouched.
    expect(readRow(dbPath, 'claude').command).toBe('claude');
  });

  it('is idempotent when already repointed', () => {
    const dbPath = makeDb(root);
    const local = path.join(root, 'bin', 'codebuddy.cmd');
    expect(patchPortableAgents({ root, codebuddyPath: local }).changed).toBe(true);
    const second = patchPortableAgents({ root, codebuddyPath: local });
    expect(second.changed).toBe(false);
    expect(readRow(dbPath, 'codebuddy').command).toBe(local);
  });

  it('does nothing when no local CLI is available', () => {
    const dbPath = makeDb(root);
    const result = patchPortableAgents({ root, codebuddyPath: null });
    expect(result.changed).toBe(false);
    expect(readRow(dbPath, 'codebuddy').command).toBe('npx');
  });

  it('skips gracefully when the database does not exist yet (first run)', () => {
    expect(() => patchPortableAgents({ root, codebuddyPath: 'x.cmd' })).not.toThrow();
    expect(patchPortableAgents({ root, codebuddyPath: 'x.cmd' }).changed).toBe(false);
  });

  it('skips gracefully when the table is not there', () => {
    const dbPath = path.join(root, 'Data', 'aionui', 'aionui-backend.db');
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    const db = new DatabaseSync(dbPath);
    db.exec('CREATE TABLE unrelated (a INTEGER)');
    db.close();
    expect(patchPortableAgents({ root, codebuddyPath: 'x.cmd' }).changed).toBe(false);
  });
});

describe('resolveCodebuddyCommand', () => {
  it('finds codebuddy.cmd on PATH', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aionui-path-'));
    try {
      fs.writeFileSync(path.join(dir, 'codebuddy.cmd'), '');
      const found = resolveCodebuddyCommand([dir]);
      expect(found).toBe(path.join(dir, 'codebuddy.cmd'));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('returns null when absent', () => {
    expect(resolveCodebuddyCommand([path.join(os.tmpdir(), 'definitely-not-here-aionui')])).toBeNull();
  });
});

describe('runPortablePatch / wait / validate', () => {
  let patchRoot;
  beforeEach(() => {
    patchRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aionui-patch2-'));
  });
  afterEach(() => fs.rmSync(patchRoot, { recursive: true, force: true }));

  describe('validateAcpCli', () => {
    it('accepts a CLI that responds to an ACP probe', () => {
      expect(validateAcpCli('codebuddy.cmd', { probe: () => true })).toBe(true);
    });
    it('rejects a CLI that does not respond (slow npx bundle)', () => {
      expect(validateAcpCli('codebuddy.cmd', { probe: () => false })).toBe(false);
    });
  });

  describe('waitForDatabase', () => {
    it('returns true immediately when the database already exists', () => {
      const p = path.join(patchRoot, 'db.sqlite');
      fs.writeFileSync(p, '');
      expect(waitForDatabase(p, { timeoutMs: 0, intervalMs: 0 })).toBe(true);
    });
    it('returns false when it never appears', () => {
      expect(waitForDatabase(path.join(patchRoot, 'missing.sqlite'), { timeoutMs: 0, intervalMs: 0 })).toBe(false);
    });
  });

  describe('runPortablePatch', () => {
    it('skips patching when the CLI fails the ACP probe', () => {
      const dbPath = makeDb(patchRoot);
      const result = runPortablePatch({
        root: patchRoot,
        pathDirs: [],
        waitMs: 0,
        resolveCli: () => path.join(patchRoot, 'bin', 'codebuddy.cmd'),
        probe: () => false,
      });
      expect(result.changed).toBe(false);
      expect(readRow(dbPath, 'codebuddy').command).toBe('npx');
    });

    it('patches when the CLI passes the probe and writes a log line', () => {
      const dbPath = makeDb(patchRoot);
      const local = path.join(patchRoot, 'bin', 'codebuddy.cmd');
      const result = runPortablePatch({
        root: patchRoot,
        pathDirs: [],
        waitMs: 0,
        resolveCli: () => local,
        probe: () => true,
      });
      expect(result.changed).toBe(true);
      expect(readRow(dbPath, 'codebuddy').command).toBe(local);
      const log = fs.readFileSync(path.join(patchRoot, 'Data', 'logs', 'portable-patch.log'), 'utf8');
      expect(log).toContain('repointed');
    });

    it('uses the cached validation and does not re-probe for an unchanged CLI', () => {
      makeDb(patchRoot);
      const local = path.join(patchRoot, 'bin', 'codebuddy.cmd');
      let probes = 0;
      const opts = {
        root: patchRoot,
        pathDirs: [],
        waitMs: 0,
        resolveCli: () => local,
        probe: () => {
          probes++;
          return true;
        },
      };
      runPortablePatch(opts);
      // Repair is idempotent; a second run must not probe again.
      runPortablePatch(opts);
      expect(probes).toBe(1);
    });

    it('retries while the backend has not seeded the table yet', () => {
      makeDb(patchRoot);
      const local = path.join(patchRoot, 'bin', 'codebuddy.cmd');
      let calls = 0;
      const result = runPortablePatch({
        root: patchRoot,
        pathDirs: [],
        waitMs: 1,
        intervalMs: 0,
        resolveCli: () => local,
        probe: () => true,
        patch: () => {
          calls++;
          return calls < 2 ? { changed: false, reason: 'no-table' } : { changed: true, reason: 'repointed' };
        },
      });
      expect(calls).toBe(2);
      expect(result.changed).toBe(true);
    });

    it('waits for a database that does not exist yet (first launch)', () => {
      const result = runPortablePatch({
        root: patchRoot,
        pathDirs: [],
        waitMs: 0,
        resolveCli: () => 'x.cmd',
        probe: () => true,
      });
      expect(result.changed).toBe(false);
      expect(result.reason).toMatch(/no-database|no-local-cli/);
    });
  });
});
