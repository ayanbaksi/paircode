// PostgreSQL storage on node-postgres (`pg`). Same async interface and row shapes as
// ./sqlite.js (documented in ./README.md), so callers can't tell the two apart.
//
// - Schema changes are numbered migrations recorded in `schema_migrations`. They run on
//   startup inside one transaction holding an advisory lock, so two instances booting
//   at once (a rolling deploy, say) apply each migration exactly once.
// - Ids and sequence numbers come from identity columns, so concurrent writers never
//   share one, and `doc_updates.seq` gives the stable append order Yjs replays need.
// - Timestamps are BIGINT milliseconds, as in SQLite. BIGINTs come back as numbers.
import pg from 'pg';

/** Advisory-lock key held while migrating ("PairCode" in ASCII, as a number). */
const MIGRATION_LOCK = 0x50616972436f6465n;

/**
 * Numbered schema migrations. Never edit one that has shipped: add a new entry.
 * Each statement is idempotent as well, so a half-applied history still converges.
 */
export const MIGRATIONS = [
  {
    version: 1,
    name: 'initial schema',
    sql: `
CREATE TABLE IF NOT EXISTS rooms (
  id TEXT PRIMARY KEY,
  key_hash TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('interview', 'practice')),
  status TEXT NOT NULL CHECK (status IN ('waiting', 'live', 'ended')),
  interviewer_name TEXT NOT NULL,
  candidate_name TEXT,
  language TEXT NOT NULL,
  problem JSONB NOT NULL,
  timer JSONB NOT NULL,
  scorecard JSONB,
  code TEXT NOT NULL DEFAULT '',
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at BIGINT NOT NULL,
  started_at BIGINT,
  ended_at BIGINT,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS doc_updates (
  seq BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  ts BIGINT NOT NULL,
  author TEXT,
  data BYTEA NOT NULL
);
CREATE INDEX IF NOT EXISTS doc_updates_room ON doc_updates (room_id, seq);

CREATE TABLE IF NOT EXISTS messages (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  ts BIGINT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('chat', 'system')),
  author TEXT,
  role TEXT,
  text TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS messages_room ON messages (room_id, id);

CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  pos BIGINT GENERATED ALWAYS AS IDENTITY,
  room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  ts BIGINT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('run', 'submit')),
  author TEXT,
  role TEXT,
  language TEXT NOT NULL,
  code TEXT NOT NULL,
  passed INTEGER NOT NULL,
  total INTEGER NOT NULL,
  error TEXT,
  duration_ms INTEGER,
  results JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS runs_room ON runs (room_id, ts, pos);

CREATE TABLE IF NOT EXISTS notes (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  ts BIGINT NOT NULL,
  author TEXT,
  text TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS notes_room ON notes (room_id, ts, id);
`,
  },
];

/** Apply any migrations not yet recorded. Safe to call any number of times, concurrently. */
export async function migrate(pool) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [MIGRATION_LOCK.toString()]);
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
    const { rows } = await client.query('SELECT version FROM schema_migrations');
    const done = new Set(rows.map((r) => r.version));
    const applied = [];
    for (const m of MIGRATIONS) {
      if (done.has(m.version)) continue;
      await client.query(m.sql);
      await client.query('INSERT INTO schema_migrations (version, name) VALUES ($1, $2)', [m.version, m.name]);
      applied.push(m.version);
    }
    await client.query('COMMIT');
    return applied;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

const SSL_OFF = new Set(['disable', 'allow', 'prefer']);
const SSL_VERIFY = new Set(['verify-ca', 'verify-full']);

/**
 * Turn a connection string (plus PGSSLMODE) into pg Pool options.
 * - no sslmode, or disable/allow/prefer: plain TCP (local Postgres, CI)
 * - require / no-verify (or ?ssl=true): TLS without checking the certificate chain, which is
 *   what hosted Postgres (Neon, Supabase, Render) needs from a Node app with no CA bundle
 * - verify-ca / verify-full: TLS checked against Node's trusted CAs
 * The sslmode in the URL wins over PGSSLMODE. The URL itself is never logged.
 */
export function poolConfig(connectionString, env = process.env) {
  if (!connectionString) throw new Error('A PostgreSQL connection string is required');
  let url = connectionString;
  let mode = env.PGSSLMODE?.toLowerCase() || null;
  let parsed = null;
  try {
    parsed = new URL(connectionString);
  } catch {
    // Not a URL (e.g. a "host=... dbname=..." string): hand it to pg as is.
  }
  if (parsed) {
    const fromUrl = parsed.searchParams.get('sslmode') ?? (parsed.searchParams.get('ssl') === 'true' ? 'require' : null);
    if (fromUrl) mode = fromUrl.toLowerCase();
    if (parsed.searchParams.has('sslmode') || parsed.searchParams.has('ssl')) {
      // pg would otherwise re-read these and override the ssl option set below.
      parsed.searchParams.delete('sslmode');
      parsed.searchParams.delete('ssl');
      url = parsed.toString();
    }
  }
  let ssl = false;
  if (mode && !SSL_OFF.has(mode)) ssl = SSL_VERIFY.has(mode) ? { rejectUnauthorized: true } : { rejectUnauthorized: false };
  return { connectionString: url, ssl };
}

// BIGINT (int8, oid 20) and BIGINT[] come back as strings by default. Every BIGINT here is a
// millisecond timestamp or an identity id, both far below 2^53, so numbers are exact.
const typeParsers = {
  getTypeParser(oid, format) {
    if (oid === 20 && format !== 'binary') return (v) => (v === null ? null : Number(v));
    return pg.types.getTypeParser(oid, format);
  },
};

const json = (v) => (v == null ? null : JSON.stringify(v));
const toBytes = (data) => (Buffer.isBuffer(data) ? data : Buffer.from(data.buffer, data.byteOffset, data.byteLength));

const ROOM_COLUMNS = {
  keyHash: 'key_hash',
  mode: 'mode',
  status: 'status',
  interviewerName: 'interviewer_name',
  candidateName: 'candidate_name',
  language: 'language',
  problem: 'problem',
  timer: 'timer',
  scorecard: 'scorecard',
  code: 'code',
  isDemo: 'is_demo',
  createdAt: 'created_at',
  startedAt: 'started_at',
  endedAt: 'ended_at',
};
const JSON_FIELDS = new Set(['problem', 'timer', 'scorecard']);

const toColumn = (field, value) => {
  if (JSON_FIELDS.has(field)) return json(value);
  if (field === 'isDemo') return Boolean(value);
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
    problem: row.problem,
    timer: row.timer,
    scorecard: row.scorecard,
    code: row.code,
    isDemo: row.is_demo,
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
  results: r.results,
});

const ROOM_SELECT = 'SELECT * FROM rooms';

/**
 * Connect to PostgreSQL, run migrations and return a store.
 * @param {string} connectionString e.g. postgres://user:pass@host:5432/db?sslmode=require
 * @param {object} [options]
 * @param {object} [options.pool]    extra pg.Pool options (max, idleTimeoutMillis, ...)
 * @param {object} [options.env]     where PGSSLMODE is read from (default process.env)
 * @param {object} [options.log]     logger for pool errors (default console)
 */
export async function createPostgresStore(connectionString, { pool: poolOptions = {}, env = process.env, log = console } = {}) {
  const pool = new pg.Pool({ ...poolConfig(connectionString, env), max: 10, idleTimeoutMillis: 30_000, ...poolOptions, types: typeParsers });
  // An idle client losing its connection must not crash the process; the pool replaces it.
  pool.on('error', (err) => log.error?.('PostgreSQL pool error:', err.message));
  try {
    await migrate(pool);
  } catch (err) {
    await pool.end().catch(() => {});
    throw err;
  }

  const query = (text, values) => pool.query(text, values);

  /** Run fn(client) inside BEGIN ... COMMIT on one connection. */
  const tx = async (fn) => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const out = await fn(client);
      await client.query('COMMIT');
      return out;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  };

  const getRoom = async (id) => roomFromRow((await query(`${ROOM_SELECT} WHERE id = $1`, [id])).rows[0]);

  /** Delete everything a room has accumulated, while holding the room row's lock. */
  const clearUpdates = (client, roomId) => client.query('DELETE FROM doc_updates WHERE room_id = $1', [roomId]);
  // Locking the room row blocks concurrent inserts into its child tables (their foreign-key
  // check takes a KEY SHARE lock on it) until we commit, like SQLite's single writer.
  const lockRoom = (client, roomId) => client.query('SELECT id FROM rooms WHERE id = $1 FOR UPDATE', [roomId]);

  return {
    kind: 'postgres',
    pool,

    async createRoom(room) {
      const now = Date.now();
      const { rows } = await query(
        `INSERT INTO rooms (id, key_hash, mode, status, interviewer_name, candidate_name, language, problem, timer, scorecard, code, is_demo, created_at, started_at, ended_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10::jsonb, $11, $12, $13, $14, $15, $16)
         RETURNING *`,
        [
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
          Boolean(room.isDemo),
          room.createdAt ?? now,
          room.startedAt ?? null,
          room.endedAt ?? null,
          now,
        ],
      );
      return roomFromRow(rows[0]);
    },

    getRoom,

    async updateRoom(id, patch) {
      const sets = [];
      const values = [];
      for (const [field, value] of Object.entries(patch)) {
        const column = ROOM_COLUMNS[field];
        if (!column) throw new Error(`Unknown room field ${field}`);
        values.push(toColumn(field, value));
        sets.push(`${column} = $${values.length}${JSON_FIELDS.has(field) ? '::jsonb' : ''}`);
      }
      if (!sets.length) return getRoom(id);
      values.push(Date.now());
      sets.push(`updated_at = $${values.length}`);
      values.push(id);
      // One atomic UPDATE ... RETURNING: concurrent patches to different fields both land.
      const { rows } = await query(`UPDATE rooms SET ${sets.join(', ')} WHERE id = $${values.length} RETURNING *`, values);
      return roomFromRow(rows[0]);
    },

    async listRooms(ids) {
      if (!ids.length) return [];
      const { rows } = await query(`${ROOM_SELECT} WHERE id = ANY($1::text[])`, [ids]);
      return rows.map(roomFromRow);
    },

    async deleteRoom(id) {
      return (await query('DELETE FROM rooms WHERE id = $1', [id])).rowCount > 0;
    },

    async appendDocUpdate(roomId, { ts, author = null, data }) {
      // Taking the room row's KEY SHARE lock before the identity value is drawn means an
      // append that waits on a compaction (replaceDocUpdates) gets a seq after the compacted
      // rows, so replay order always matches the order rows became visible.
      const { rows } = await query(
        'INSERT INTO doc_updates (room_id, ts, author, data) SELECT id, $2, $3, $4 FROM rooms WHERE id = $1 FOR KEY SHARE RETURNING seq',
        [roomId, ts, author, toBytes(data)],
      );
      if (!rows.length) throw new Error(`No room ${roomId}`);
      return rows[0].seq;
    },

    async getDocUpdates(roomId) {
      const { rows } = await query('SELECT seq, ts, author, data FROM doc_updates WHERE room_id = $1 ORDER BY seq', [roomId]);
      return rows.map((r) => ({ seq: r.seq, ts: r.ts, author: r.author, data: new Uint8Array(r.data) }));
    },

    async countDocUpdates(roomId) {
      const { rows } = await query('SELECT COUNT(*)::int AS n FROM doc_updates WHERE room_id = $1', [roomId]);
      return rows[0].n;
    },

    async replaceDocUpdates(roomId, updates) {
      await tx(async (client) => {
        await lockRoom(client, roomId);
        await clearUpdates(client, roomId);
        // One row at a time so each gets the next seq in array order.
        for (const u of updates) {
          await client.query('INSERT INTO doc_updates (room_id, ts, author, data) VALUES ($1, $2, $3, $4)', [roomId, u.ts, u.author ?? null, toBytes(u.data)]);
        }
      });
    },

    async addMessage(roomId, { ts, kind, author = null, role = null, text }) {
      const { rows } = await query('INSERT INTO messages (room_id, ts, kind, author, role, text) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id', [roomId, ts, kind, author, role, text]);
      return { id: rows[0].id, ts, kind, author, role, text };
    },

    async listMessages(roomId, { limit = 500 } = {}) {
      const { rows } = await query('SELECT * FROM (SELECT * FROM messages WHERE room_id = $1 ORDER BY id DESC LIMIT $2) newest ORDER BY id', [roomId, limit]);
      return rows.map(messageFromRow);
    },

    async addRun(roomId, run) {
      await query(
        `INSERT INTO runs (id, room_id, ts, kind, author, role, language, code, passed, total, error, duration_ms, results)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb)`,
        [run.id, roomId, run.ts, run.kind, run.author ?? null, run.role ?? null, run.language, run.code, run.passed, run.total, run.error ?? null, run.durationMs ?? null, json(run.results)],
      );
      return { ...run };
    },

    async listRuns(roomId) {
      const { rows } = await query('SELECT * FROM runs WHERE room_id = $1 ORDER BY ts, pos', [roomId]);
      return rows.map(runFromRow);
    },

    async addNote(roomId, { ts, author = null, text }) {
      const { rows } = await query('INSERT INTO notes (room_id, ts, author, text) VALUES ($1, $2, $3, $4) RETURNING id', [roomId, ts, author, text]);
      return { id: rows[0].id, ts, author, text };
    },

    async listNotes(roomId) {
      const { rows } = await query('SELECT * FROM notes WHERE room_id = $1 ORDER BY ts, id', [roomId]);
      return rows.map(noteFromRow);
    },

    async deleteNote(roomId, id) {
      // Note ids are numbers; anything else simply matches nothing, as in SQLite.
      if (!Number.isSafeInteger(Number(id))) return false;
      return (await query('DELETE FROM notes WHERE room_id = $1 AND id = $2', [roomId, Number(id)])).rowCount > 0;
    },

    async clearActivity(roomId) {
      await tx(async (client) => {
        await lockRoom(client, roomId);
        await clearUpdates(client, roomId);
        await client.query('DELETE FROM messages WHERE room_id = $1', [roomId]);
        await client.query('DELETE FROM runs WHERE room_id = $1', [roomId]);
        await client.query('DELETE FROM notes WHERE room_id = $1', [roomId]);
      });
    },

    async close() {
      await pool.end();
    },
  };
}
