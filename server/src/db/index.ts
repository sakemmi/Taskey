import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type Db = DatabaseSync;

export interface Migration {
  version: number;
  name: string;
  sql: string;
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'initial_schema',
    sql: `
      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL UNIQUE,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX idx_sessions_user ON sessions(user_id);
      CREATE INDEX idx_sessions_expires ON sessions(expires_at);

      CREATE TABLE password_reset_tokens (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL UNIQUE,
        expires_at TEXT NOT NULL,
        used_at TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX idx_reset_user ON password_reset_tokens(user_id);

      CREATE TABLE todo_lists (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        parent_key_hash TEXT NOT NULL UNIQUE,
        share_key_hash TEXT NOT NULL UNIQUE,
        parent_key_enc TEXT NOT NULL,
        share_key_enc TEXT NOT NULL,
        parent_key_version INTEGER NOT NULL DEFAULT 1,
        share_key_version INTEGER NOT NULL DEFAULT 1,
        position INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX idx_lists_owner_position ON todo_lists(owner_id, position);

      CREATE TABLE tasks (
        id TEXT PRIMARY KEY,
        todo_list_id TEXT NOT NULL REFERENCES todo_lists(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        description TEXT,
        status TEXT NOT NULL DEFAULT 'TODO' CHECK (status IN ('TODO', 'DONE')),
        due_date TEXT,
        completed_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX idx_tasks_list ON tasks(todo_list_id);
      CREATE INDEX idx_tasks_list_status ON tasks(todo_list_id, status);
      CREATE INDEX idx_tasks_list_due ON tasks(todo_list_id, due_date);

      CREATE TABLE list_access (
        id TEXT PRIMARY KEY,
        todo_list_id TEXT NOT NULL REFERENCES todo_lists(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role TEXT NOT NULL CHECK (role IN ('editor', 'viewer')),
        source TEXT NOT NULL CHECK (source IN ('parent', 'share')),
        key_version INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (todo_list_id, user_id)
      );
      CREATE INDEX idx_access_user ON list_access(user_id);
    `,
  },
  {
    version: 2,
    name: 'list_access_revocation',
    sql: `
      ALTER TABLE list_access ADD COLUMN revoked_at TEXT;
      CREATE INDEX idx_access_list_revoked ON list_access(todo_list_id, revoked_at);
    `,
  },
  {
    version: 3,
    name: 'task_manual_order',
    sql: `
      ALTER TABLE tasks ADD COLUMN position INTEGER NOT NULL DEFAULT 0;

      UPDATE tasks
      SET position = (
        SELECT COUNT(*) - 1
        FROM tasks AS earlier
        WHERE earlier.todo_list_id = tasks.todo_list_id
          AND (
            earlier.created_at < tasks.created_at
            OR (earlier.created_at = tasks.created_at AND earlier.id <= tasks.id)
          )
      );

      CREATE INDEX idx_tasks_list_position ON tasks(todo_list_id, position);
    `,
  },
  {
    version: 4,
    name: 'invite_links_and_parent_members',
    sql: `
      CREATE TABLE invite_links (
        id TEXT PRIMARY KEY,
        todo_list_id TEXT NOT NULL REFERENCES todo_lists(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK (kind IN ('guest', 'parent')),
        token_hash TEXT NOT NULL UNIQUE,
        token_enc TEXT NOT NULL,
        created_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        revoked_at TEXT
      );
      CREATE INDEX idx_invites_list ON invite_links(todo_list_id, revoked_at);
      CREATE INDEX idx_invites_creator ON invite_links(created_by_user_id);

      CREATE TABLE list_members (
        id TEXT PRIMARY KEY,
        todo_list_id TEXT NOT NULL REFERENCES todo_lists(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role TEXT NOT NULL DEFAULT 'parent' CHECK (role IN ('parent')),
        source_link_id TEXT REFERENCES invite_links(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        revoked_at TEXT,
        UNIQUE (todo_list_id, user_id)
      );
      CREATE INDEX idx_members_user ON list_members(user_id);
      CREATE INDEX idx_members_list ON list_members(todo_list_id, revoked_at);

      INSERT INTO list_members (
        id, todo_list_id, user_id, role, source_link_id, created_at, updated_at, revoked_at
      )
      SELECT
        lower(hex(randomblob(16))), todo_list_id, user_id, 'parent', NULL, created_at, updated_at, revoked_at
      FROM list_access
      WHERE role = 'editor';

      DROP TABLE list_access;
    `,
  },
];

export function createDatabase(dbPath: string): Db {
  if (dbPath !== ':memory:') {
    mkdirSync(dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA synchronous = NORMAL;');
  }
  runMigrations(db);
  return db;
}

function runMigrations(db: Db): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);
  const applied = new Set(
    (db.prepare('SELECT version FROM schema_migrations').all() as Array<{ version: number }>).map(
      (row) => row.version,
    ),
  );
  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue;
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.exec(migration.sql);
      db.prepare(
        'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)',
      ).run(migration.version, migration.name, new Date().toISOString());
      db.exec('COMMIT;');
    } catch (error) {
      db.exec('ROLLBACK;');
      throw error;
    }
  }
}

export function withTransaction<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn();
    db.exec('COMMIT;');
    return result;
  } catch (error) {
    db.exec('ROLLBACK;');
    throw error;
  }
}
