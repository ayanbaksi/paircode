// PostgreSQL-specific behaviour: SSL options, engine selection, migrations, concurrency and
// exact parity with the SQLite store. Tests that need a server run only when PG_TEST_URL is set.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createPostgresStore, migrate, MIGRATIONS, poolConfig } from '../server/store/postgres.js';
import { createSqliteStore } from '../server/store/sqlite.js';
import { openStore } from '../server/store/index.js';
import { hashKey, keyMatches, newKey } from '../server/keys.js';
import { createTestDatabase, PG_TEST_URL } from './engines.js';

const room = (id, extra = {}) => ({
  id,
  keyHash: hashKey('k'),
  mode: 'interview',
  interviewerName: 'Maya',
  language: 'javascript',
  problem: { id: 'p', title: 'P', samples: [{ args: [1, [2, 3]], expected: { ok: true } }], hidden: [] },
  timer: { durationMs: 60_000, elapsedMs: 0, startedAt: null },
  ...extra,
});

const silent = { info() {}, error() {} };

describe('postgres connection options', () => {
  test('no sslmode means plain TCP', () => {
    assert.deepEqual(poolConfig('postgres://u:p@localhost:5432/db', {}), { connectionString: 'postgres://u:p@localhost:5432/db', ssl: false });
    assert.equal(poolConfig('postgres://u:p@h/db?sslmode=disable', {}).ssl, false);
  });

  test('sslmode=require in the URL turns on TLS without chain checks and is removed from the URL', () => {
    const c = poolConfig('postgres://u:p%40ss@db.example.com/app?sslmode=require&application_name=x', {});
    assert.deepEqual(c.ssl, { rejectUnauthorized: false });
    assert.equal(c.connectionString, 'postgres://u:p%40ss@db.example.com/app?application_name=x');
    assert.deepEqual(poolConfig('postgres://u:p@h/db?ssl=true', {}).ssl, { rejectUnauthorized: false });
  });

  test('PGSSLMODE applies when the URL has no sslmode, and verify-full checks certificates', () => {
    assert.deepEqual(poolConfig('postgres://u:p@h/db', { PGSSLMODE: 'require' }).ssl, { rejectUnauthorized: false });
    assert.deepEqual(poolConfig('postgres://u:p@h/db', { PGSSLMODE: 'verify-full' }).ssl, { rejectUnauthorized: true });
    assert.equal(poolConfig('postgres://u:p@h/db?sslmode=disable', { PGSSLMODE: 'require' }).ssl, false, 'the URL wins');
  });

  test('without DATABASE_URL the app uses SQLite and says so', async () => {
    const lines = [];
    const store = await openStore({ DATABASE_FILE: ':memory:' }, { info: (m) => lines.push(m) });
    assert.equal(store.kind, 'sqlite');
    assert.deepEqual(lines, ['Storage: SQLite']);
    await store.close();
  });
});

describe('postgres store', { skip: !PG_TEST_URL && 'set PG_TEST_URL to run' }, () => {
  let db;
  let store;
  before(async () => {
    db = await createTestDatabase();
    store = await createPostgresStore(db.url, { pool: { max: 10 }, log: silent });
  });
  after(async () => {
    await store?.close();
    await db?.drop();
  });

  test('DATABASE_URL selects PostgreSQL and the log never shows the URL', async () => {
    const lines = [];
    const s = await openStore({ DATABASE_URL: db.url }, { info: (m) => lines.push(m), error: (m) => lines.push(m) });
    assert.equal(s.kind, 'postgres');
    assert.deepEqual(lines, ['Storage: PostgreSQL']);
    assert.ok(!lines.join(' ').includes('postgres:postgres'));
    await s.close();
  });

  test('migrations run once, even when run twice or by several instances at once', async () => {
    assert.deepEqual(await migrate(store.pool), [], 'already applied at startup');
    const fresh = await createTestDatabase();
    try {
      const stores = await Promise.all(Array.from({ length: 5 }, () => createPostgresStore(fresh.url, { pool: { max: 2 }, log: silent })));
      const { rows } = await stores[0].pool.query('SELECT version, COUNT(*)::int AS n FROM schema_migrations GROUP BY version ORDER BY version');
      assert.deepEqual(rows, MIGRATIONS.map((m) => ({ version: m.version, n: 1 })));
      assert.deepEqual(await migrate(stores[0].pool), []);
      await stores[0].createRoom(room('after-migrate'));
      assert.ok(await stores[4].getRoom('after-migrate'));
      await Promise.all(stores.map((s) => s.close()));
    } finally {
      await fresh.drop();
    }
  });

  test('data survives closing and reopening the pool', async () => {
    await store.createRoom(room('keep'));
    const again = await createPostgresStore(db.url, { pool: { max: 2 }, log: silent });
    assert.equal((await again.getRoom('keep')).interviewerName, 'Maya');
    await again.close();
  });

  test('rows have exactly the SQLite store shapes and types', async () => {
    const lite = createSqliteStore(':memory:');
    const run = { id: 'run-1', ts: 1_734_000_000_123, kind: 'submit', author: 'Leo', role: 'candidate', language: 'python', code: 'x', passed: 2, total: 3, error: null, durationMs: 40, results: [{ id: 's1', passed: true, output: [1, null, 'é'] }] };
    const out = {};
    for (const [name, s] of [['sqlite', lite], ['postgres', store]]) {
      const id = `shape-${name}`;
      const created = await s.createRoom(room(id, { createdAt: 1_734_000_000_000, isDemo: true, scorecard: { testing: 3 } }));
      const updated = await s.updateRoom(id, { status: 'live', startedAt: 1_734_000_000_500, candidateName: 'Leo', scorecard: null });
      const msg = await s.addMessage(id, { ts: 1_734_000_000_600, kind: 'chat', author: 'Leo', role: 'candidate', text: 'hi' });
      const note = await s.addNote(id, { ts: 1_734_000_000_700, author: 'Maya', text: 'n' });
      await s.addRun(id, run);
      const seq = await s.appendDocUpdate(id, { ts: 1_734_000_000_800, author: 'Leo', data: new Uint8Array([0, 255, 1]) });
      const strip = ({ id: _id, updatedAt, ...r }) => (assert.equal(typeof updatedAt, 'number'), r);
      out[name] = {
        created: strip(created),
        updated: strip(updated),
        listed: (await s.listRooms([id])).map(strip),
        types: [typeof msg.id, typeof note.id, typeof seq],
        messages: (await s.listMessages(id)).map(({ id: _i, ...m }) => m),
        notes: (await s.listNotes(id)).map(({ id: _i, ...n }) => n),
        runs: await s.listRuns(id),
        updates: (await s.getDocUpdates(id)).map(({ seq: q, data, ...u }) => ({ ...u, seqType: typeof q, isPlainUint8Array: data.constructor === Uint8Array, bytes: [...data] })),
        count: await s.countDocUpdates(id),
      };
    }
    await lite.close();
    assert.deepEqual(out.postgres, out.sqlite);
    assert.deepEqual(out.postgres.types, ['number', 'number', 'number']);
  });

  test('binary Yjs updates round-trip byte for byte', async () => {
    await store.createRoom(room('bin'));
    const blobs = [randomBytes(70_000), new Uint8Array(0), new Uint8Array([0, 0, 0]), Uint8Array.from({ length: 256 }, (_, i) => i)];
    // A view into a bigger buffer must store only its own bytes.
    const big = new Uint8Array([9, 9, 1, 2, 3, 9]);
    blobs.push(big.subarray(2, 5));
    for (const data of blobs) await store.appendDocUpdate('bin', { ts: 1, data });
    const back = await store.getDocUpdates('bin');
    assert.deepEqual(back.map((u) => Buffer.from(u.data).toString('hex')), blobs.map((b) => Buffer.from(b).toString('hex')));
  });

  test('interviewer key hashes are stored, not keys, and still verify', async () => {
    const key = newKey();
    await store.createRoom(room('keyed', { keyHash: hashKey(key) }));
    const stored = await store.getRoom('keyed');
    assert.equal(stored.keyHash, hashKey(key));
    assert.notEqual(stored.keyHash, key);
    assert.ok(keyMatches(key, stored.keyHash));
    assert.equal(keyMatches('wrong', stored.keyHash), false);
  });

  test('20 parallel appends get 20 distinct seqs and replay in append order', async () => {
    await store.createRoom(room('par-updates'));
    const seqs = await Promise.all(Array.from({ length: 20 }, (_, i) => store.appendDocUpdate('par-updates', { ts: 100 - i, author: `a${i}`, data: new Uint8Array([i]) })));
    assert.equal(new Set(seqs).size, 20);
    const updates = await store.getDocUpdates('par-updates');
    assert.equal(updates.length, 20);
    const order = updates.map((u) => u.seq);
    assert.deepEqual(order, [...order].sort((a, b) => a - b), 'ordered by seq');
    for (const u of updates) assert.equal(seqs[u.data[0]], u.seq, 'each update kept the seq it was given');
  });

  test('20 parallel messages, notes and runs never share an id', async () => {
    await store.createRoom(room('par-rows'));
    const msgs = await Promise.all(Array.from({ length: 20 }, (_, i) => store.addMessage('par-rows', { ts: i, kind: 'chat', text: `m${i}` })));
    const notes = await Promise.all(Array.from({ length: 20 }, (_, i) => store.addNote('par-rows', { ts: 5, text: `n${i}` })));
    await Promise.all(Array.from({ length: 20 }, (_, i) => store.addRun('par-rows', { id: `r${i}`, ts: 5, kind: 'run', language: 'javascript', code: '', passed: 0, total: 1, results: [] })));
    assert.equal(new Set(msgs.map((m) => m.id)).size, 20);
    assert.equal(new Set(notes.map((n) => n.id)).size, 20);
    assert.deepEqual((await store.listMessages('par-rows')).map((m) => m.id), msgs.map((m) => m.id).sort((a, b) => a - b));
    assert.equal((await store.listNotes('par-rows')).length, 20);
    assert.equal((await store.listRuns('par-rows')).length, 20);
  });

  test('20 parallel creates of one room id: exactly one wins', async () => {
    const results = await Promise.allSettled(Array.from({ length: 20 }, (_, i) => store.createRoom(room('contested', { interviewerName: `I${i}` }))));
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    assert.ok(results.filter((r) => r.status === 'rejected').every((r) => r.reason.code === '23505'), 'unique violation');
  });

  test('20 parallel room patches to different fields all land', async () => {
    await store.createRoom(room('patched'));
    await Promise.all([
      ...Array.from({ length: 10 }, (_, i) => store.updateRoom('patched', { code: `code ${i}` })),
      ...Array.from({ length: 10 }, (_, i) => store.updateRoom('patched', { scorecard: { testing: i } })),
      store.updateRoom('patched', { status: 'live' }),
    ]);
    const r = await store.getRoom('patched');
    assert.equal(r.status, 'live');
    assert.match(r.code, /^code \d$/);
    assert.equal(typeof r.scorecard.testing, 'number');
  });

  test('20 parallel compactions leave exactly one complete set, never a mix', async () => {
    await store.createRoom(room('compact'));
    for (let i = 0; i < 5; i++) await store.appendDocUpdate('compact', { ts: i, data: new Uint8Array([200 + i]) });
    await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        store.replaceDocUpdates('compact', [0, 1, 2].map((j) => ({ ts: j, author: `set${i}`, data: new Uint8Array([i, j]) }))),
      ),
    );
    const updates = await store.getDocUpdates('compact');
    assert.equal(updates.length, 3);
    assert.equal(new Set(updates.map((u) => u.author)).size, 1);
    assert.deepEqual(updates.map((u) => u.data[1]), [0, 1, 2]);
  });

  test('appends racing a compaction are never lost or reordered before it', async () => {
    await store.createRoom(room('race'));
    await store.appendDocUpdate('race', { ts: 0, data: new Uint8Array([1]) });
    const replace = store.replaceDocUpdates('race', [{ ts: 0, author: 'merged', data: new Uint8Array([1]) }]);
    const appends = Array.from({ length: 20 }, (_, i) => store.appendDocUpdate('race', { ts: i + 1, author: `late${i}`, data: new Uint8Array([2, i]) }));
    await Promise.all([replace, ...appends]);
    const updates = await store.getDocUpdates('race');
    // Each append either landed before the compaction (and was folded away) or after it.
    const merged = updates.findIndex((u) => u.author === 'merged');
    assert.ok(merged >= 0);
    assert.equal(updates.slice(0, merged).length, 0, 'nothing survives in front of the compacted state');
    assert.ok(updates.slice(merged + 1).every((u) => u.author.startsWith('late')));
  });

  test('clearActivity and deleteRoom remove all of a room and nothing else', async () => {
    await store.createRoom(room('wipe'));
    await store.createRoom(room('other'));
    for (const id of ['wipe', 'other']) {
      await store.addMessage(id, { ts: 1, kind: 'chat', text: 'x' });
      await store.addNote(id, { ts: 1, text: 'x' });
      await store.appendDocUpdate(id, { ts: 1, data: new Uint8Array([1]) });
      await store.addRun(id, { id: `run-${id}`, ts: 1, kind: 'run', language: 'python', code: '', passed: 0, total: 0, results: [] });
    }
    await store.clearActivity('wipe');
    assert.equal(await store.countDocUpdates('wipe'), 0);
    assert.equal((await store.listRuns('wipe')).length, 0);
    assert.equal((await store.listMessages('other')).length, 1);
    assert.equal(await store.deleteRoom('other'), true);
    const { rows } = await store.pool.query("SELECT (SELECT COUNT(*) FROM doc_updates WHERE room_id = 'other')::int + (SELECT COUNT(*) FROM runs WHERE room_id = 'other')::int AS n");
    assert.equal(rows[0].n, 0, 'cascaded');
    assert.equal(await store.deleteNote('wipe', 2 ** 60), false, 'an id out of range is just not found');
  });
});
