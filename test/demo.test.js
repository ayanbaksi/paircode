import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as Y from 'yjs';
import { Awareness, applyAwarenessUpdate } from 'y-protocols/awareness';
import { emit, startServer, waitFor } from './helpers.js';
import { DEMO, startDemo } from '../server/demo/index.js';
import { buildFrames, fromBase64, TEXT_FIELD } from '../shared/replay.js';
import { useEngines } from './engines.js';

for (const engine of useEngines()) {
  describe(`demo (${engine.name})`, () => {
    test('DEMO seeds a finished session whose report replays to the final code', async () => {
      const srv = await startServer({ engine, demo: DEMO });
      const demo = await startDemo({ store: srv.store, hub: srv.hub, speed: 50, log: {} });
      try {
        const info = await srv.api('GET', '/api/demo');
        assert.equal(info.body.enabled, true);
        assert.equal(info.body.live.candidate, '/r/demo');
        const report = await srv.api('GET', `/api/rooms/${DEMO.finishedId}/report`, { key: DEMO.key });
        assert.equal(report.status, 200);
        assert.equal(report.body.room.status, 'ended');
        assert.equal(report.body.room.scorecard.recommendation, 'yes');
        assert.ok(report.body.notes.length >= 5);
        assert.ok(report.body.runs.some((r) => r.passed < r.total) && report.body.runs.at(-1).passed === report.body.runs.at(-1).total);
        const frames = buildFrames(report.body.updates.map((u) => ({ ts: u.ts, data: fromBase64(u.data) })));
        assert.equal(frames.at(-1).text, report.body.room.code);
        // Seeding twice is a no-op.
        const { seedFinished } = await import('../server/demo/seed.js');
        assert.equal(await seedFinished(srv.store), false);
      } finally {
        await demo.stop();
        await srv.stop();
      }
    });

    test('the demo bot types into the live room with a visible cursor and runs tests', async () => {
      const srv = await startServer({ engine, demo: DEMO });
      const demo = await startDemo({ store: srv.store, hub: srv.hub, speed: 40, log: {} });
      try {
        const socket = srv.client();
        const doc = new Y.Doc();
        const awareness = new Awareness(doc);
        socket.on('y:update', (u) => Y.applyUpdate(doc, new Uint8Array(u)));
        socket.on('y:awareness', (u) => applyAwarenessUpdate(awareness, new Uint8Array(u), 'server'));
        const joined = await emit(socket, 'room:join', { roomId: DEMO.liveId, name: 'Visitor', clientId: 'visitor-1' });
        Y.applyUpdate(doc, new Uint8Array(joined.doc));
        applyAwarenessUpdate(awareness, new Uint8Array(joined.awareness), 'server');
        assert.equal(joined.room.isDemo, true);
        const text = doc.getText(TEXT_FIELD);
        await waitFor(() => text.toString().includes('const result = []'), 10_000);
        await waitFor(() => [...awareness.getStates().values()].some((s) => s.user?.name === 'Leo (demo bot)' && s.cursor), 5_000);
        const run = await waitFor(async () => (await srv.store.listRuns(DEMO.liveId))[0], 15_000);
        assert.equal(run.author, 'Leo (demo bot)');
        assert.equal(run.passed, run.total, 'the brute force passes the samples');
        // Visitors can't end or re-point the live demo.
        const int = srv.client();
        await emit(int, 'room:join', { roomId: DEMO.liveId, key: DEMO.key, name: 'Visitor', clientId: 'visitor-2' });
        assert.match((await emit(int, 'session:end', {})).error, /keeps running/);
        assert.match((await emit(int, 'problem:set', { problemId: 'build-order', language: 'javascript' })).error, /demo room keeps its problem/);
        awareness.destroy();
      } finally {
        await demo.stop();
        await srv.stop();
      }
    });
  });
}
