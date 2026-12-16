// SQLite storage on Node's built-in node:sqlite. Every method is async and returns
// plain objects so another store (Postgres, say) can replace this file without any
// caller changing. The interface is documented in ./README.md.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS rooms (
  id TEXT PRIMARY KEY,
  key_hash TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('interview', 'practice')),
  status TEXT NOT NULL CHECK (status IN ('waiting', 'live', 'ended')),
  interviewer_name TEXT NOT NULL,
  candidate_name TEXT,
  language TEXT NOT NULL,
  problem_json TEXT NOT NULL,
  timer_json TEXT NOT NULL,
  scorecard_json TEXT,
  code TEXT NOT NULL DEFAULT '',
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  started_at INTEGER,
  ended_at INTEGER,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS doc_updates (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  ts INTEGER NOT NULL,
  author TEXT,
  data BLOB NOT NULL
);
CREATE INDEX IF NOT EXISTS doc_updates_room ON doc_updates (room_id, seq);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  ts INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('chat', 'system')),
  author TEXT,
  role TEXT,
  text TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS messages_room ON messages (room_id, id);

CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  ts INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('run', 'submit')),
  author TEXT,
  role TEXT,
  language TEXT NOT NULL,
  code TEXT NOT NULL,
  passed INTEGER NOT NULL,
  total INTEGER NOT NULL,
  error TEXT,
  duration_ms INTEGER,
  results_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS runs_room ON runs (room_id, ts);

CREATE TABLE IF NOT EXISTS notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  ts INTEGER NOT NULL,
  author TEXT,
  text TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS notes_room ON notes (room_id, ts);
`;

const json = (v) => (v == null ? null : JSON.stringify(v));
const parse = (v) => (v == null ? null : JSON.parse(v));

const ROOM_COLUMNS = {
  keyHash: 'key_hash',
  mode: 'mode',
  status: 'status',
  interviewerName: 'interviewer_name',
  candidateName: 'candidate_name',
  language: 'language',
  problem: 'problem_json',
  timer: 'timer_json',
  scorecard: 'scorecard_json',
  code: 'code',
  isDemo: 'is_demo',
  createdAt: 'created_at',
  startedAt: 'started_at',
  endedAt: 'ended_at',
};
const JSON_FIELDS = new Set(['problem', 'timer', 'scorecard']);

const toColumn = (field, value) => {
  if (JSON_FIELDS.has(field)) return json(value);
  if (field === 'isDemo') return value ? 1 : 0;
  return value ?? null;
};

function roomFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    keyHash: row.key_hash,
    mode: row.mode,
    status: row.status,
    interviewerName: row.interviewer_name,
    candidateName: row.candidate_name,
    language: row.language,
    problem: parse(row.problem_json),
    timer: parse(row.timer_json),
    scorecard: parse(row.scorecard_json),
    code: row.code,
    isDemo: Boolean(row.is_demo),
    createdAt: row.created_at,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    updatedAt: row.updated_at,
  };
}

const messageFromRow = (r) => ({ id: r.id, ts: r.ts, kind: r.kind, author: r.author, role: r.role, text: r.text });
const noteFromRow = (r) => ({ id: r.id, ts: r.ts, author: r.author, text: r.text });
const runFromRow = (r) => ({
  id: r.id,
  ts: r.ts,
  kind: r.kind,
  author: r.author,
  role: r.role,
  language: r.language,
  code: r.code,
  passed: r.passed,
  total: r.total,
  error: r.error,
  durationMs: r.duration_ms,
  results: parse(r.results_json),
});

/**
 * Open (or create) a SQLite store.
 * @param {string} file A path, or ':memory:' for a throwaway store.
 * @returns {import('./README.md').Store}
 */
export function createSqliteStore(file = ':memory:') {
  if (file !== ':memory:') mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);

  const q = {
    insertRoom: db.prepare(`INSERT INTO rooms (id, key_hash, mode, status, interviewer_name, candidate_name, language, problem_json, timer_json, scorecard_json, code, is_demo, created_at, started_at, ended_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    getRoom: db.prepare('SELECT * FROM rooms WHERE id = ?'),
    deleteRoom: db.prepare('DELETE FROM rooms WHERE id = ?'),
    insertUpdate: db.prepare('INSERT INTO doc_updates (room_id, ts, author, data) VALUES (?, ?, ?, ?)'),
    listUpdates: db.prepare('SELECT seq, ts, author, data FROM doc_updates WHERE room_id = ? ORDER BY seq'),
    countUpdates: db.prepare('SELECT COUNT(*) AS n FROM doc_updates WHERE room_id = ?'),
    clearUpdates: db.prepare('DELETE FROM doc_updates WHERE room_id = ?'),
    insertMessage: db.prepare('INSERT INTO messages (room_id, ts, kind, author, role, text) VALUES (?, ?, ?, ?, ?, ?)'),
    listMessages: db.prepare('SELECT * FROM (SELECT * FROM messages WHERE room_id = ? ORDER BY id DESC LIMIT ?) ORDER BY id'),
    clearMessages: db.prepare('DELETE FROM messages WHERE room_id = ?'),
    insertRun: db.prepare(`INSERT INTO runs (id, room_id, ts, kind, author, role, language, code, passed, total, error, duration_ms, results_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    listRuns: db.prepare('SELECT * FROM runs WHERE room_id = ? ORDER BY ts, rowid'),
    clearRuns: db.prepare('DELETE FROM runs WHERE room_id = ?'),
    insertNote: db.prepare('INSERT INTO notes (room_id, ts, author, text) VALUES (?, ?, ?, ?)'),
    listNotes: db.prepare('SELECT * FROM notes WHERE room_id = ? ORDER BY ts, id'),
    deleteNote: db.prepare('DELETE FROM notes WHERE room_id = ? AND id = ?'),
    clearNotes: db.prepare('DELETE FROM notes WHERE room_id = ?'),
  };

  const tx = (fn) => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const out = fn();
      db.exec('COMMIT');
      return out;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  };

  return {
    kind: 'sqlite',

    async createRoom(room) {
      const now = Date.now();
      q.insertRoom.run(
        room.id,
        room.keyHash,
        room.mode,
        room.status ?? 'waiting',
        room.interviewerName,
        room.candidateName ?? null,
        room.language,
        json(room.problem),
        json(room.timer),
        json(room.scorecard ?? null),
        room.code ?? '',
        room.isDemo ? 1 : 0,
        room.createdAt ?? now,
        room.startedAt ?? null,
        room.endedAt ?? null,
        now,
      );
      return roomFromRow(q.getRoom.get(room.id));
    },

    async getRoom(id) {
      return roomFromRow(q.getRoom.get(id));
    },

    async updateRoom(id, patch) {
      const sets = [];
      const values = [];
      for (const [field, value] of Object.entries(patch)) {
        const column = ROOM_COLUMNS[field];
        if (!column) throw new Error(`Unknown room field ${field}`);
        sets.push(`${column} = ?`);
        values.push(toColumn(field, value));
      }
      if (sets.length) {
        sets.push('updated_at = ?');
        values.push(Date.now(), id);
        db.prepare(`UPDATE rooms SET ${sets.join(', ')} WHERE id = ?`).run(...values);
      }
      return roomFromRow(q.getRoom.get(id));
    },

    async listRooms(ids) {
      if (!ids.length) return [];
      const rows = db.prepare(`SELECT * FROM rooms WHERE id IN (${ids.map(() => '?').join(', ')})`).all(...ids);
      return rows.map(roomFromRow);
    },

    async deleteRoom(id) {
      return q.deleteRoom.run(id).changes > 0;
    },

    async appendDocUpdate(roomId, { ts, author = null, data }) {
      const { lastInsertRowid } = q.insertUpdate.run(roomId, ts, author, data);
      return Number(lastInsertRowid);
    },

    async getDocUpdates(roomId) {
      return q.listUpdates.all(roomId).map((r) => ({ seq: r.seq, ts: r.ts, author: r.author, data: new Uint8Array(r.data) }));
    },

    async countDocUpdates(roomId) {
      return q.countUpdates.get(roomId).n;
    },

    async replaceDocUpdates(roomId, updates) {
      tx(() => {
        q.clearUpdates.run(roomId);
        for (const u of updates) q.insertUpdate.run(roomId, u.ts, u.author ?? null, u.data);
      });
    },

    async addMessage(roomId, { ts, kind, author = null, role = null, text }) {
      const { lastInsertRowid } = q.insertMessage.run(roomId, ts, kind, author, role, text);
      return { id: Number(lastInsertRowid), ts, kind, author, role, text };
    },

    async listMessages(roomId, { limit = 500 } = {}) {
      return q.listMessages.all(roomId, limit).map(messageFromRow);
    },

    async addRun(roomId, run) {
      q.insertRun.run(run.id, roomId, run.ts, run.kind, run.author ?? null, run.role ?? null, run.language, run.code, run.passed, run.total, run.error ?? null, run.durationMs ?? null, json(run.results));
      return { ...run };
    },

    async listRuns(roomId) {
      return q.listRuns.all(roomId).map(runFromRow);
    },

    async addNote(roomId, { ts, author = null, text }) {
      const { lastInsertRowid } = q.insertNote.run(roomId, ts, author, text);
      return { id: Number(lastInsertRowid), ts, author, text };
    },

    async listNotes(roomId) {
      return q.listNotes.all(roomId).map(noteFromRow);
    },

    async deleteNote(roomId, id) {
      return q.deleteNote.run(roomId, id).changes > 0;
    },

    async clearActivity(roomId) {
      tx(() => {
        q.clearUpdates.run(roomId);
        q.clearMessages.run(roomId);
        q.clearRuns.run(roomId);
        q.clearNotes.run(roomId);
      });
    },

    async close() {
      db.close();
    },
  };
}
