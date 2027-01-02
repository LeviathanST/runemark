import { Database } from "bun:sqlite";
import { defaultProjectName } from "./project-name.ts";

export type Migration = {
  version: number;
  up: (db: Database) => void;
};

const SCHEMA_V1 = `
CREATE TABLE machines (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  revoked_at TEXT
);

CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  canonical_remote TEXT NOT NULL UNIQUE,
  root_commit TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE project_aliases (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  remote_url TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (project_id, remote_url)
);

CREATE TABLE briefs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft', 'ready', 'dropped')),
  task TEXT NOT NULL,
  why TEXT NOT NULL,
  context TEXT NOT NULL DEFAULT '',
  out TEXT NOT NULL DEFAULT '',
  open TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  ready_at TEXT,
  UNIQUE (project_id, slug)
);

CREATE TABLE runs (
  id TEXT PRIMARY KEY,
  brief_id TEXT NOT NULL REFERENCES briefs(id) ON DELETE CASCADE,
  attempt INTEGER NOT NULL,
  brief_snapshot TEXT NOT NULL,
  verify_states TEXT,
  started_at TEXT NOT NULL,
  wrapped_at TEXT,
  outcome TEXT CHECK (outcome IN ('wrapped', 'abandoned', 'stalled')),
  cwd TEXT NOT NULL DEFAULT '',
  branch TEXT NOT NULL DEFAULT '',
  host TEXT NOT NULL DEFAULT '',
  machine_id TEXT REFERENCES machines(id),
  UNIQUE (brief_id, attempt)
);

CREATE TABLE run_sessions (
  run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  opencode_session_id TEXT NOT NULL,
  host_ref TEXT NOT NULL DEFAULT '',
  attached_at TEXT NOT NULL,
  PRIMARY KEY (run_id, opencode_session_id)
);

CREATE TABLE journal (
  id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
  brief_id TEXT REFERENCES briefs(id) ON DELETE CASCADE,
  run_id TEXT REFERENCES runs(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN (
    'decision', 'correction', 'constraint', 'dead_end',
    'run_started', 'session_attached', 'session_resumed',
    'gate_approved', 'brief_changed', 'verify_changed',
    'wrap_rejected', 'wrap_declared_empty', 'run_wrapped',
    'run_abandoned', 'alias_suggestion', 'alias_confirmed', 'tool_failed'
  )),
  origin TEXT NOT NULL CHECK (origin IN ('human', 'agent')),
  refs TEXT NOT NULL DEFAULT '[]',
  decision TEXT NOT NULL DEFAULT '',
  why TEXT NOT NULL DEFAULT '',
  rejected TEXT NOT NULL DEFAULT '',
  evidence TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  CHECK ((project_id IS NOT NULL) + (brief_id IS NOT NULL) = 1)
);

CREATE TABLE verify_items (
  id TEXT PRIMARY KEY,
  brief_id TEXT NOT NULL REFERENCES briefs(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  group_name TEXT NOT NULL CHECK (group_name IN ('agent', 'human')),
  text TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('chưa-làm', 'đạt', 'chưa-đạt', 'chưa-kiểm', 'chờ-human')),
  evidence TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  UNIQUE (brief_id, code)
);

CREATE INDEX idx_briefs_project ON briefs(project_id);
CREATE INDEX idx_runs_brief ON runs(brief_id);
CREATE INDEX idx_journal_brief ON journal(brief_id);
CREATE INDEX idx_journal_project ON journal(project_id);
CREATE INDEX idx_journal_run ON journal(run_id);
CREATE INDEX idx_verify_brief ON verify_items(brief_id);
`;

export const migrations: Migration[] = [
  {
    version: 1,
    up: (db) => db.exec(SCHEMA_V1),
  },
  {
    version: 2,
    up: (db) =>
      db.exec(`
CREATE TABLE journal_anchors (
  journal_id TEXT NOT NULL REFERENCES journal(id) ON DELETE CASCADE,
  ref TEXT NOT NULL,
  path TEXT NOT NULL,
  hash TEXT,
  exists_at_write INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (journal_id, ref)
);

CREATE INDEX idx_journal_anchors_journal ON journal_anchors(journal_id);
`),
  },
  {
    version: 3,
    up: (db) =>
      db.exec(
        "ALTER TABLE machines ADD COLUMN role TEXT NOT NULL DEFAULT 'agent' CHECK (role IN ('human', 'agent'));",
      ),
  },
  {
    version: 4,
    up: (db) => {
      db.exec("ALTER TABLE verify_items ADD COLUMN locked_at TEXT;");
      db.exec(`
CREATE TABLE journal_v4 (
  id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
  brief_id TEXT REFERENCES briefs(id) ON DELETE CASCADE,
  run_id TEXT REFERENCES runs(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN (
    'decision', 'correction', 'constraint', 'dead_end',
    'run_started', 'session_attached', 'session_resumed',
    'gate_approved', 'brief_changed', 'verify_changed', 'verify_unlocked',
    'wrap_rejected', 'wrap_declared_empty', 'run_wrapped',
    'run_abandoned', 'alias_suggestion', 'alias_confirmed', 'tool_failed'
  )),
  origin TEXT NOT NULL CHECK (origin IN ('human', 'agent')),
  refs TEXT NOT NULL DEFAULT '[]',
  decision TEXT NOT NULL DEFAULT '',
  why TEXT NOT NULL DEFAULT '',
  rejected TEXT NOT NULL DEFAULT '',
  evidence TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  CHECK ((project_id IS NOT NULL) + (brief_id IS NOT NULL) = 1)
);

INSERT INTO journal_v4
  (id, project_id, brief_id, run_id, type, origin, refs, decision, why, rejected, evidence, created_at)
SELECT id, project_id, brief_id, run_id, type, origin, refs, decision, why, rejected, evidence, created_at
FROM journal;

CREATE TABLE journal_anchors_tmp (
  journal_id TEXT NOT NULL,
  ref TEXT NOT NULL,
  path TEXT NOT NULL,
  hash TEXT,
  exists_at_write INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (journal_id, ref)
);

INSERT INTO journal_anchors_tmp (journal_id, ref, path, hash, exists_at_write, created_at)
SELECT journal_id, ref, path, hash, exists_at_write, created_at
FROM journal_anchors;

DROP TABLE journal_anchors;
DROP TABLE journal;
ALTER TABLE journal_v4 RENAME TO journal;

CREATE INDEX idx_journal_brief ON journal(brief_id);
CREATE INDEX idx_journal_project ON journal(project_id);
CREATE INDEX idx_journal_run ON journal(run_id);

CREATE TABLE journal_anchors (
  journal_id TEXT NOT NULL REFERENCES journal(id) ON DELETE CASCADE,
  ref TEXT NOT NULL,
  path TEXT NOT NULL,
  hash TEXT,
  exists_at_write INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (journal_id, ref)
);

INSERT INTO journal_anchors (journal_id, ref, path, hash, exists_at_write, created_at)
SELECT journal_id, ref, path, hash, exists_at_write, created_at
FROM journal_anchors_tmp;

DROP TABLE journal_anchors_tmp;
CREATE INDEX idx_journal_anchors_journal ON journal_anchors(journal_id);
`);
    },
  },
  {
    version: 5,
    up: (db) => {
      db.exec("ALTER TABLE projects ADD COLUMN name TEXT NOT NULL DEFAULT '';");
      const rows = db
        .query("SELECT id, canonical_remote FROM projects")
        .all() as { id: string; canonical_remote: string }[];
      for (const row of rows) {
        db.query("UPDATE projects SET name = ? WHERE id = ?").run(defaultProjectName(row.canonical_remote), row.id);
      }
    },
  },
  {
    version: 6,
    up: (db) => {
      db.exec(`
CREATE TABLE briefs_v6 (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft', 'ready', 'dropped', 'done')),
  task TEXT NOT NULL,
  why TEXT NOT NULL,
  context TEXT NOT NULL DEFAULT '',
  out TEXT NOT NULL DEFAULT '',
  open TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  ready_at TEXT,
  UNIQUE (project_id, slug)
);

INSERT INTO briefs_v6
  (id, project_id, slug, status, task, why, context, out, open, created_at, updated_at, ready_at)
SELECT id, project_id, slug, status, task, why, context, out, open, created_at, updated_at, ready_at
FROM briefs;

DROP TABLE briefs;
ALTER TABLE briefs_v6 RENAME TO briefs;
CREATE INDEX idx_briefs_project ON briefs(project_id);
`);
    },
  },
  {
    version: 7,
    up: (db) => {
      db.exec("ALTER TABLE journal_anchors ADD COLUMN excerpt TEXT;");
      db.exec("ALTER TABLE journal_anchors ADD COLUMN excerpt_line INTEGER;");
    },
  },
  {
    version: 8,
    up: (db) => {
      db.exec(`
CREATE TABLE comment_sessions (
  id TEXT PRIMARY KEY,
  brief_id TEXT NOT NULL REFERENCES briefs(id) ON DELETE CASCADE,
  field TEXT CHECK (field IN ('task', 'why', 'context', 'out', 'open')),
  verify_item_id TEXT REFERENCES verify_items(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK ((field IS NOT NULL) + (verify_item_id IS NOT NULL) = 1)
);

CREATE INDEX idx_comment_sessions_brief ON comment_sessions(brief_id);
CREATE INDEX idx_comment_sessions_verify ON comment_sessions(verify_item_id);

CREATE TABLE brief_comments (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES comment_sessions(id) ON DELETE CASCADE,
  quote TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  origin TEXT NOT NULL CHECK (origin IN ('human', 'agent')),
  created_at TEXT NOT NULL
);

CREATE INDEX idx_brief_comments_session ON brief_comments(session_id);

CREATE TABLE comment_mentions (
  id TEXT PRIMARY KEY,
  comment_id TEXT NOT NULL REFERENCES brief_comments(id) ON DELETE CASCADE,
  target_comment_id TEXT REFERENCES brief_comments(id) ON DELETE CASCADE,
  target_session_id TEXT REFERENCES comment_sessions(id) ON DELETE CASCADE,
  CHECK ((target_comment_id IS NOT NULL) + (target_session_id IS NOT NULL) = 1)
);

CREATE INDEX idx_comment_mentions_comment ON comment_mentions(comment_id);

CREATE TABLE comment_session_events (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES comment_sessions(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('created', 'closed', 'reopened')),
  origin TEXT NOT NULL CHECK (origin IN ('human', 'agent')),
  detail TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE INDEX idx_comment_session_events_session ON comment_session_events(session_id);
`);
    },
  },
  {
    version: 9,
    up: (db) => {
      const briefColumns = db.query("PRAGMA table_info(briefs)").all() as { name: string }[];
      if (!briefColumns.some((column) => column.name === "submitted_at")) {
        db.exec("ALTER TABLE briefs ADD COLUMN submitted_at TEXT;");
      }
      db.exec(`
CREATE TABLE IF NOT EXISTS agent_sessions (
  session_key TEXT PRIMARY KEY,
  session_id TEXT,
  host_ref TEXT NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  brief_id TEXT REFERENCES briefs(id) ON DELETE CASCADE,
  attached_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  UNIQUE (host_ref, session_id)
);

CREATE INDEX IF NOT EXISTS idx_agent_sessions_brief ON agent_sessions(brief_id);
CREATE INDEX IF NOT EXISTS idx_agent_sessions_last_seen ON agent_sessions(last_seen_at);
`);
    },
  },
  {
    version: 10,
    up: (db) => {
      const table = db.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'brief_comments'").get();
      if (!table) return;
      const commentColumns = db.query("PRAGMA table_info(brief_comments)").all() as { name: string }[];
      if (!commentColumns.some((column) => column.name === "quote_source")) {
        db.exec("ALTER TABLE brief_comments ADD COLUMN quote_source TEXT NOT NULL DEFAULT '';");
      }
    },
  },
];

export function migrate(db: Database, list: Migration[] = migrations): void {
  const row = db.query("PRAGMA user_version").get() as { user_version: number };
  let current = row.user_version;
  const foreignKeys = (db.query("PRAGMA foreign_keys").get() as { foreign_keys: number }).foreign_keys === 1;
  if (foreignKeys) db.exec("PRAGMA foreign_keys = OFF");

  try {
    for (const migration of [...list].sort((a, b) => a.version - b.version)) {
      if (migration.version <= current) continue;
      const apply = db.transaction(() => {
        migration.up(db);
        db.exec(`PRAGMA user_version = ${migration.version}`);
      });
      apply();
      current = migration.version;
    }
  } finally {
    if (foreignKeys) db.exec("PRAGMA foreign_keys = ON");
  }
}

export function openStore(path = ":memory:"): Database {
  const db = new Database(path, { create: true });
  db.exec("PRAGMA foreign_keys = ON");
  if (path !== ":memory:") db.exec("PRAGMA journal_mode = WAL");
  migrate(db);
  return db;
}
