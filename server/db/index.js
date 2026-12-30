'use strict';

const Database = require('better-sqlite3');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS students (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  phone       TEXT NOT NULL,
  link_token  TEXT NOT NULL UNIQUE,
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS teacher_sessions (
  token_hash  TEXT PRIMARY KEY,
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS availability (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  weekday       INTEGER NOT NULL,
  start_minute  INTEGER NOT NULL,
  end_minute    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS lessons (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id  INTEGER NOT NULL REFERENCES students (id),
  starts_at   TEXT NOT NULL,
  ends_at     TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'booked'
);

CREATE INDEX IF NOT EXISTS lessons_starts_at ON lessons (starts_at);

CREATE TABLE IF NOT EXISTS settings (
  key    TEXT PRIMARY KEY,
  value  TEXT NOT NULL
);
`;

// מסד שנוצר לפני שנוספה העמודה: CREATE TABLE IF NOT EXISTS לא יוסיף אותה
function migrate(db) {
  const columns = db.pragma('table_info(lessons)').map((c) => c.name);
  if (!columns.includes('status')) {
    db.exec("ALTER TABLE lessons ADD COLUMN status TEXT NOT NULL DEFAULT 'booked'");
  }
}

/**
 * פותח (או יוצר) מסד SQLite ומריץ את הסכמה.
 * @param {string} file נתיב לקובץ, או ':memory:' לבדיקות.
 */
function openDb(file) {
  const db = new Database(file);
  if (file !== ':memory:') db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  migrate(db);
  return db;
}

module.exports = { openDb };
