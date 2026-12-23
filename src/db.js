import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DATA } from './paths.js';

const db = new DatabaseSync(path.join(DATA, 'qa.sqlite'));
db.exec(`
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE,
  base_url TEXT NOT NULL, login_path TEXT NOT NULL DEFAULT '',
  public_pages TEXT NOT NULL DEFAULT '/', private_pages TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS logins (
  id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  role TEXT NOT NULL, username TEXT NOT NULL, password_enc TEXT NOT NULL,
  UNIQUE (project_id, role)
);
CREATE TABLE IF NOT EXISTS cases (
  id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  code TEXT NOT NULL, title TEXT NOT NULL, steps TEXT NOT NULL DEFAULT '', expected TEXT NOT NULL DEFAULT '',
  priority TEXT NOT NULL DEFAULT 'Medium', status TEXT NOT NULL DEFAULT 'not run', checked_at TEXT,
  UNIQUE (project_id, code)
);
CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'queued', created_at TEXT NOT NULL, finished_at TEXT,
  passed INTEGER NOT NULL DEFAULT 0, failed INTEGER NOT NULL DEFAULT 0, skipped INTEGER NOT NULL DEFAULT 0,
  message TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS results (
  id INTEGER PRIMARY KEY, run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  title TEXT NOT NULL, status TEXT NOT NULL, duration INTEGER NOT NULL DEFAULT 0,
  detail TEXT NOT NULL DEFAULT '', screenshot TEXT
);
CREATE TABLE IF NOT EXISTS bugs (
  id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL, severity TEXT NOT NULL DEFAULT 'Medium', status TEXT NOT NULL DEFAULT 'Open',
  steps TEXT NOT NULL DEFAULT '', expected TEXT NOT NULL DEFAULT '', actual TEXT NOT NULL DEFAULT '',
  screenshot TEXT, created_at TEXT NOT NULL
);
`);

// Test cases remember the run that last checked them.
if (!db.prepare(`SELECT 1 FROM pragma_table_info('cases') WHERE name='run_id'`).get()) db.exec('ALTER TABLE cases ADD COLUMN run_id INTEGER');
// A run of chosen test cases keeps their IDs here, separated by commas. Empty means a run of the whole project.
if (!db.prepare(`SELECT 1 FROM pragma_table_info('runs') WHERE name='case_code'`).get()) db.exec(`ALTER TABLE runs ADD COLUMN case_code TEXT NOT NULL DEFAULT ''`);

export const all = (sql, ...a) => db.prepare(sql).all(...a);
export const one = (sql, ...a) => db.prepare(sql).get(...a);
export const run = (sql, ...a) => db.prepare(sql).run(...a);
export const now = () => new Date().toISOString();
/** Runs fn inside one transaction: all of its changes are saved, or none. */
export function tx(fn) {
  db.exec('BEGIN');
  try { const out = fn(); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; }
}
