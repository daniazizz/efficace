-- Efficace : schéma D1 (SQLite)
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT 'violet',
  position INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  project_id TEXT,
  status TEXT NOT NULL DEFAULT 'todo',
  estimate_min INTEGER,
  due_date TEXT,
  start_at TEXT,
  end_at TEXT,
  priority INTEGER NOT NULL DEFAULT 0,
  done_at TEXT,
  position REAL NOT NULL DEFAULT 0,
  carried_over INTEGER NOT NULL DEFAULT 0,
  carried_over_at TEXT,
  actual_min INTEGER,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tasks_start ON tasks(start_at);
CREATE INDEX IF NOT EXISTS idx_tasks_status_start ON tasks(status, start_at);
CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(project_id);

CREATE TABLE IF NOT EXISTS busy_rules (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  weekdays TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  valid_from TEXT,
  valid_until TEXT
);

CREATE TABLE IF NOT EXISTS busy_exceptions (
  id TEXT PRIMARY KEY,
  rule_id TEXT NOT NULL,
  date TEXT NOT NULL,
  kind TEXT NOT NULL,
  start_time TEXT,
  end_time TEXT,
  UNIQUE(rule_id, date)
);

CREATE TABLE IF NOT EXISTS login_attempts (
  ip TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  first_at INTEGER NOT NULL
);

INSERT OR IGNORE INTO projects (id, name, color, position, created_at, updated_at) VALUES
  ('p-cawo', 'CAWO', 'orange', 1, datetime('now'), datetime('now')),
  ('p-easypermits', 'EasyPermits', 'blue', 2, datetime('now'), datetime('now')),
  ('p-perso', 'Perso', 'green', 3, datetime('now'), datetime('now'));

INSERT OR IGNORE INTO busy_rules (id, label, weekdays, start_time, end_time) VALUES
  ('r-travail', 'Travail', '1,2,3,4,5', '09:00', '17:00');

INSERT OR IGNORE INTO settings (key, value) VALUES
  ('grid_start', '5'), ('grid_end', '24'), ('session_version', '1');

-- Migration 2 (si la table existait déjà) : ALTER TABLE tasks ADD COLUMN actual_min INTEGER;
CREATE INDEX IF NOT EXISTS idx_tasks_done ON tasks(status, done_at);

-- Migration 3 : corbeille + MCP (OAuth)
-- ALTER TABLE tasks ADD COLUMN deleted_at TEXT;
CREATE TABLE IF NOT EXISTS oauth_clients (client_id TEXT PRIMARY KEY, name TEXT, redirect_uris TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS oauth_codes (code TEXT PRIMARY KEY, client_id TEXT NOT NULL, redirect_uri TEXT NOT NULL, challenge TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS oauth_tokens (hash TEXT PRIMARY KEY, kind TEXT NOT NULL, client_id TEXT NOT NULL, expires INTEGER NOT NULL, created_at TEXT NOT NULL);
