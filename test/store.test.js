import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createSqliteStore } from '../server/store/sqlite.js';
import { useEngines } from './engines.js';

const room = (id, extra = {}) => ({
  id,
  keyHash: 'abc',
  mode: 'interview',
  interviewerName: 'Maya',
  language: 'javascript',
  problem: { id: 'p', title: 'P', samples: [], hidden: [] },
  timer: { durationMs: 60_000, elapsedMs: 0, startedAt: null },
  ...extra,
});

for (const engine of useEngines()) {
  describe(`store (${engine.name})`, () => {
    test('creates a room and reads it back as a plain object', async () => {
      const store = await engine.open();
      const created = await store.createRoom(room('r1'));
      assert.equal(created.status, 'waiting');
      assert.equal(created.isDemo, false);
      assert.deepEqual(created.problem, { id: 'p', title: 'P', samples: [], hidden: [] });
      assert.deepEqual(await store.getRoom('r1'), created);
      assert.equal(await store.getRoom('missing'), null);
      await store.close();
    });

    test('updateRoom patches fields, keeps the rest, rejects unknown fields', async () => {
      const store = await engine.open();
      await store.createRoom(room('r1'));
      const updated = await store.updateRoom('r1', { status: 'live', scorecard: { testing: 3 }, candidateName: 'Leo', isDemo: true });
      assert.equal(updated.status, 'live');
      assert.deepEqual(updated.scorecard, { testing: 3 });
      assert.equal(updated.candidateName, 'Leo');
      assert.equal(updated.isDemo, true);
      assert.equal(updated.interviewerName, 'Maya');
      await assert.rejects(store.updateRoom('r1', { keyHashh: 'x' }), /Unknown room field/);
      await store.close();
    });

    test('doc updates keep their order and come back as Uint8Array', async () => {
      const store = await engine.open();
      await store.createRoom(room('r1'));
      for (let i = 0; i < 5; i++) await store.appendDocUpdate('r1', { ts: 1000 - i, author: `a${i}`, data: new Uint8Array([i, i + 1]) });
      const updates = await store.getDocUpdates('r1');
      assert.equal(updates.length, 5);
      assert.deepEqual(updates.map((u) => u.author), ['a0', 'a1', 'a2', 'a3', 'a4'], 'append order, not timestamp order');
      assert.ok(updates[2].data instanceof Uint8Array);
      assert.deepEqual([...updates[2].data], [2, 3]);
      assert.equal(await store.countDocUpdates('r1'), 5);
      await store.replaceDocUpdates('r1', [{ ts: 1, author: null, data: new Uint8Array([9]) }]);
      assert.equal(await store.countDocUpdates('r1'), 1);
      await store.close();
    });

    test('messages list the newest N, oldest first', async () => {
      const store = await engine.open();
      await store.createRoom(room('r1'));
      for (let i = 1; i <= 6; i++) await store.addMessage('r1', { ts: i, kind: i % 2 ? 'chat' : 'system', author: 'Leo', role: 'candidate', text: `m${i}` });
      const last3 = await store.listMessages('r1', { limit: 3 });
      assert.deepEqual(last3.map((m) => m.text), ['m4', 'm5', 'm6']);
      assert.equal(last3[0].kind, 'system');
      await store.close();
    });

    test('runs keep their judged results', async () => {
      const store = await engine.open();
      await store.createRoom(room('r1'));
      const results = [{ id: 's1', passed: true, output: [1, 2] }];
      await store.addRun('r1', { id: 'run-1', ts: 5, kind: 'submit', author: 'Leo', role: 'candidate', language: 'python', code: 'x', passed: 1, total: 1, durationMs: 12, results });
      const [run] = await store.listRuns('r1');
      assert.equal(run.kind, 'submit');
      assert.equal(run.language, 'python');
      assert.deepEqual(run.results, results);
      assert.equal(run.error, null);
      await store.close();
    });

    test('notes can be added, listed by time and deleted', async () => {
      const store = await engine.open();
      await store.createRoom(room('r1'));
      const late = await store.addNote('r1', { ts: 20, author: 'Maya', text: 'later' });
      await store.addNote('r1', { ts: 10, author: 'Maya', text: 'earlier' });
      assert.deepEqual((await store.listNotes('r1')).map((n) => n.text), ['earlier', 'later']);
      assert.equal(await store.deleteNote('r1', late.id), true);
      assert.equal(await store.deleteNote('r1', late.id), false);
      assert.equal((await store.listNotes('r1')).length, 1);
      await store.close();
    });

    test('listRooms, clearActivity and deleteRoom', async () => {
      const store = await engine.open();
      await store.createRoom(room('a'));
      await store.createRoom(room('b'));
      assert.deepEqual((await store.listRooms(['a', 'b', 'zzz'])).map((r) => r.id).sort(), ['a', 'b']);
      assert.deepEqual(await store.listRooms([]), []);
      await store.addMessage('a', { ts: 1, kind: 'chat', text: 'hi' });
      await store.addNote('a', { ts: 1, text: 'n' });
      await store.appendDocUpdate('a', { ts: 1, data: new Uint8Array([1]) });
      await store.clearActivity('a');
      assert.equal((await store.listMessages('a')).length, 0);
      assert.equal((await store.listNotes('a')).length, 0);
      assert.equal(await store.countDocUpdates('a'), 0);
      assert.ok(await store.getRoom('a'));
      await store.addMessage('b', { ts: 1, kind: 'chat', text: 'hi' });
      assert.equal(await store.deleteRoom('b'), true);
      assert.equal(await store.getRoom('b'), null);
      await store.close();
    });
  });
}

test('a file-backed SQLite store keeps data across reopen', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const path = await import('node:path');
  const dir = mkdtempSync(path.join(tmpdir(), 'paircode-'));
  const file = path.join(dir, 'nested', 'test.db');
  let store = createSqliteStore(file);
  await store.createRoom(room('keep'));
  await store.close();
  store = createSqliteStore(file);
  assert.equal((await store.getRoom('keep')).interviewerName, 'Maya');
  await store.close();
  rmSync(dir, { recursive: true, force: true });
});
