import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as Y from 'yjs';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate } from 'y-protocols/awareness';
import { createRoom, emit, once, sleep, startServer, waitFor } from './helpers.js';
import { TEXT_FIELD } from '../shared/replay.js';
import { runJsCases } from '../shared/jsharness.js';
import { getProblem } from '../server/problems/index.js';
import { useEngines } from './engines.js';

for (const engine of useEngines()) {
  describe(`sockets (${engine.name})`, () => {
    let srv;
    before(async () => {
      srv = await startServer({ engine });
    });
    after(() => srv.stop());

    /** A minimal collaborative client: a Y.Doc kept in sync through the socket, like the browser's. */
    async function joinDoc(room, { key, name, clientId = `c-${name}-${Math.random().toString(36).slice(2, 8)}` } = {}) {
      const socket = srv.client();
      const doc = new Y.Doc();
      socket.on('y:update', (u) => Y.applyUpdate(doc, new Uint8Array(u), 'server'));
      doc.on('update', (u, origin) => origin !== 'server' && socket.emit('y:update', u));
      const joined = await emit(socket, 'room:join', { roomId: room.id, key, name, clientId });
      assert.equal(joined.error, undefined, joined.error);
      Y.applyUpdate(doc, new Uint8Array(joined.doc), 'server');
      return { socket, doc, text: doc.getText(TEXT_FIELD), joined };
    }

    test('the key decides the role, and only interviewers get hidden tests and notes', async () => {
      const room = await createRoom(srv.api);
      const int = await joinDoc(room, { key: room.key, name: 'Maya' });
      const cand = await joinDoc(room, { name: 'Leo' });
      const forged = await joinDoc(room, { key: 'guess', name: 'Eve' });
      assert.equal(int.joined.role, 'interviewer');
      assert.equal(cand.joined.role, 'candidate');
      assert.equal(forged.joined.role, 'candidate');
      assert.ok(Array.isArray(int.joined.room.problem.hidden));
      assert.equal(cand.joined.room.problem.hidden, undefined);
      assert.equal(cand.joined.room.problem.solution, undefined);
      assert.equal(cand.joined.scorecard, null);
      assert.match(int.joined.doc ? new TextDecoder().decode(new Uint8Array(int.joined.doc)) : '', /longestQuietStreak/);
      assert.equal((await srv.store.getRoom(room.id)).candidateName, 'Leo', 'first candidate name is recorded');
      const missing = await emit(srv.client(), 'room:join', { roomId: 'zzz-zzzz-zzz', name: 'Leo' });
      assert.equal(missing.error, 'not_found');
    });

    test('candidates cannot use interviewer actions', async () => {
      const room = await createRoom(srv.api);
      const cand = await joinDoc(room, { name: 'Leo' });
      for (const [event, payload] of [
        ['note:add', { text: 'sneaky' }],
        ['scorecard:save', { problemSolving: 4 }],
        ['timer:control', { action: 'start' }],
        ['problem:set', { problemId: 'build-order', language: 'javascript' }],
        ['session:end', {}],
      ]) {
        const res = await emit(cand.socket, event, payload);
        assert.equal(res.error, 'Only the interviewer can do that', event);
      }
      assert.equal((await srv.store.listNotes(room.id)).length, 0);
      assert.equal((await srv.store.getRoom(room.id)).status, 'waiting');
    });

    test('two clients typing at the same time converge, and a late joiner gets the whole document', async () => {
      const room = await createRoom(srv.api);
      const a = await joinDoc(room, { key: room.key, name: 'Maya' });
      const b = await joinDoc(room, { name: 'Leo' });
      const start = a.text.toString();
      // Concurrent edits at both ends of the document, many small updates each.
      for (let i = 0; i < 20; i++) {
        a.text.insert(0, `a${i % 10}`);
        b.text.insert(b.text.length, `b${i % 10}`);
      }
      await waitFor(() => a.text.toString() === b.text.toString() && a.text.length === start.length + 80);
      const final = a.text.toString();
      assert.ok(final.includes('b9') && final.startsWith('a9'));
      const late = await joinDoc(room, { name: 'Observer' });
      assert.equal(late.text.toString(), final);
      await srv.hub.flush();
      const updates = await srv.store.getDocUpdates(room.id);
      const rebuilt = new Y.Doc();
      for (const u of updates) Y.applyUpdate(rebuilt, u.data);
      assert.equal(rebuilt.getText(TEXT_FIELD).toString(), final, 'the stored updates rebuild the same document');
      assert.equal((await srv.store.getRoom(room.id)).code, final);
    });

    test('a client that edited while offline sends only what the server is missing on rejoin', async () => {
      const room = await createRoom(srv.api);
      const a = await joinDoc(room, { key: room.key, name: 'Maya' });
      const b = await joinDoc(room, { name: 'Leo' });
      a.socket.disconnect();
      a.text.insert(0, '// offline edit\n'); // not sent: the socket is down
      b.text.insert(b.text.length, '// online edit\n');
      await sleep(50);
      // Rejoin like the browser: apply the server state, then send the diff against its state vector.
      const s2 = srv.client();
      s2.on('y:update', (u) => Y.applyUpdate(a.doc, new Uint8Array(u), 'server'));
      const joined = await emit(s2, 'room:join', { roomId: room.id, key: room.key, name: 'Maya', clientId: 'maya-again' });
      Y.applyUpdate(a.doc, new Uint8Array(joined.doc), 'server');
      s2.emit('y:update', Y.encodeStateAsUpdate(a.doc, new Uint8Array(joined.stateVector)));
      await waitFor(() => b.text.toString().includes('// offline edit'));
      assert.equal(a.text.toString(), b.text.toString());
      assert.ok(a.text.toString().includes('// online edit'));
    });

    test('awareness (cursors and presence) is relayed and cleared on disconnect', async () => {
      const room = await createRoom(srv.api);
      const a = await joinDoc(room, { key: room.key, name: 'Maya' });
      const b = await joinDoc(room, { name: 'Leo' });
      const awA = new Awareness(a.doc);
      const awB = new Awareness(b.doc);
      b.socket.on('y:awareness', (u) => applyAwarenessUpdate(awB, new Uint8Array(u), 'server'));
      awA.setLocalState({ user: { name: 'Maya', color: '#f2b33d' }, status: 'online' });
      a.socket.emit('y:awareness', encodeAwarenessUpdate(awA, [a.doc.clientID]));
      await waitFor(() => awB.getStates().get(a.doc.clientID)?.user?.name === 'Maya');
      // A late joiner gets the current states in the join reply.
      const c = await joinDoc(room, { name: 'Late' });
      const awC = new Awareness(c.doc);
      applyAwarenessUpdate(awC, new Uint8Array(c.joined.awareness), 'server');
      assert.equal(awC.getStates().get(a.doc.clientID)?.user?.name, 'Maya');
      a.socket.disconnect();
      await waitFor(() => !awB.getStates().has(a.doc.clientID));
      awA.destroy();
      awB.destroy();
      awC.destroy();
    });

    test('the timer is controlled by the interviewer and synced with server time', async () => {
      const room = await createRoom(srv.api, { durationMinutes: 30 });
      const int = await joinDoc(room, { key: room.key, name: 'Maya' });
      const cand = await joinDoc(room, { name: 'Leo' });
      const seen = once(cand.socket, 'timer');
      const started = await emit(int.socket, 'timer:control', { action: 'start' });
      assert.ok(started.timer.startedAt);
      const tick = await seen;
      assert.equal(tick.timer.startedAt, started.timer.startedAt);
      assert.ok(Math.abs(tick.serverNow - Date.now()) < 1000, 'serverNow lets the client compute its clock offset');
      const room1 = await srv.store.getRoom(room.id);
      assert.equal(room1.status, 'live');
      await sleep(30);
      const paused = await emit(int.socket, 'timer:control', { action: 'pause' });
      assert.equal(paused.timer.startedAt, null);
      assert.ok(paused.timer.elapsedMs >= 20);
      const extended = await emit(int.socket, 'timer:control', { action: 'extend', minutes: 10 });
      assert.equal(extended.timer.durationMs, 40 * 60_000);
      assert.match((await emit(int.socket, 'timer:control', { action: 'extend', minutes: 0 })).error, /1 to 60/);
      const msgs = await srv.store.listMessages(room.id);
      assert.ok(msgs.some((m) => m.kind === 'system' && m.text === 'Maya added 10 minutes.'));
    });

    test('chat is broadcast with timestamps, validated and rate limited', async () => {
      const limited = await startServer({ engine, limits: { chat: { windowMs: 60_000, max: 3 } } });
      try {
        const room = await createRoom(limited.api);
        const a = limited.client();
        const b = limited.client();
        await emit(a, 'room:join', { roomId: room.id, key: room.key, name: 'Maya', clientId: 'maya-1' });
        await emit(b, 'room:join', { roomId: room.id, name: 'Leo', clientId: 'leo-1' });
        const got = once(b, 'chat', (m) => m.kind === 'chat');
        assert.deepEqual(await emit(a, 'chat:send', { text: '  Hello <b>Leo</b>  ' }), { ok: true });
        const msg = await got;
        assert.equal(msg.text, 'Hello <b>Leo</b>', 'stored as text; the client never renders it as HTML');
        assert.equal(msg.author, 'Maya');
        assert.equal(msg.role, 'interviewer');
        assert.ok(Math.abs(msg.ts - Date.now()) < 2000);
        assert.match((await emit(a, 'chat:send', { text: '   ' })).error, /Message is required/);
        assert.match((await emit(a, 'chat:send', { text: 'x'.repeat(1001) })).error, /at most 1000/);
        await emit(a, 'chat:send', { text: 'two' });
        await emit(a, 'chat:send', { text: 'three' });
        assert.match((await emit(a, 'chat:send', { text: 'four' })).error, /Slow down/);
      } finally {
        await limited.stop();
      }
    });

    test('runs are judged on the server, hidden details stay with the interviewer', async () => {
      const room = await createRoom(srv.api, { problemId: 'studio-bookings' });
      const int = await joinDoc(room, { key: room.key, name: 'Maya' });
      const cand = await joinDoc(room, { name: 'Leo' });
      const problem = getProblem('studio-bookings');
      // Empty input slips through this version, so one hidden test fails.
      const code = problem.solution.javascript.replace('const sorted', 'if (!bookings.length) return [[0, 0]];\n  const sorted');

      const startedSeen = once(int.socket, 'run:started');
      const ticket = await emit(cand.socket, 'run:start', { kind: 'submit', code, language: 'javascript' });
      assert.equal((await startedSeen).author, 'Leo');
      assert.equal(ticket.functionName, 'mergeBookings');
      const hiddenCases = ticket.cases.filter((c) => c.hidden);
      assert.equal(hiddenCases.length, problem.hidden.length);
      assert.ok(hiddenCases.every((c) => !('expected' in c)), 'hidden expected values never leave the server');
      assert.ok(ticket.cases.filter((c) => !c.hidden).every((c) => 'expected' in c));

      const forIntP = once(int.socket, 'run:done');
      const forCandP = once(cand.socket, 'run:done');
      const { results } = runJsCases(code, ticket.functionName, ticket.cases);
      const done = await emit(cand.socket, 'run:result', { runId: ticket.runId, results });
      assert.equal(done.total, problem.samples.length + problem.hidden.length);
      assert.equal(done.passed, done.total - 1);
      const [forInt, forCand] = await Promise.all([forIntP, forCandP]);
      const failedInt = forInt.results.find((r) => !r.passed);
      assert.equal(failedInt.status, 'wrong');
      assert.deepEqual(failedInt.args, [[]]);
      assert.deepEqual(failedInt.expected, []);
      const failedCand = forCand.results.find((r) => !r.passed);
      assert.equal(failedCand.hidden, true);
      assert.equal(failedCand.args, undefined);
      assert.equal(failedCand.expected, undefined);
      assert.equal(failedCand.output, undefined);
      assert.equal(forCand.results.find((r) => !r.hidden).expected !== undefined, true, 'sample details are shared');

      // A result can only be reported once, by the socket that started the run.
      const again = await emit(cand.socket, 'run:result', { runId: ticket.runId, results });
      assert.match(again.error, /no longer open/);
      const other = await emit(cand.socket, 'run:start', { kind: 'run', code, language: 'javascript' });
      assert.match((await emit(int.socket, 'run:result', { runId: other.runId, results: [] })).error, /belongs to someone else/);

      const runs = await srv.store.listRuns(room.id);
      assert.equal(runs[0].kind, 'submit');
      assert.equal(runs[0].code, code);
      const sys = await srv.store.listMessages(room.id);
      assert.ok(sys.some((m) => m.text === `Leo submitted: ${done.passed} of ${done.total} passed (hidden: ${problem.hidden.length - 1} of ${problem.hidden.length}).`));
    });

    test('a runner that cannot start reports an error for every case', async () => {
      const room = await createRoom(srv.api, { language: 'python' });
      const cand = await joinDoc(room, { name: 'Leo' });
      const ticket = await emit(cand.socket, 'run:start', { kind: 'run', code: 'def f(): pass', language: 'python' });
      const done = once(cand.socket, 'run:done');
      await emit(cand.socket, 'run:result', { runId: ticket.runId, error: "Python runtime couldn't load", results: [] });
      const run = await done;
      assert.equal(run.passed, 0);
      assert.equal(run.error, "Python runtime couldn't load");
      assert.ok(run.results.every((r) => r.status === 'error'));
      assert.match((await emit(cand.socket, 'run:start', { kind: 'run', code: 'x', language: 'javascript' })).error, /switched language/);
    });

    test('changing the problem resets the shared code for everyone', async () => {
      const room = await createRoom(srv.api);
      const int = await joinDoc(room, { key: room.key, name: 'Maya' });
      const cand = await joinDoc(room, { name: 'Leo' });
      const roomEvent = once(cand.socket, 'room');
      const res = await emit(int.socket, 'problem:set', { problemId: 'build-order', language: 'python' });
      assert.deepEqual(res, { ok: true });
      const view = await roomEvent;
      assert.equal(view.problem.id, 'build-order');
      assert.equal(view.language, 'python');
      assert.equal(view.problem.hidden, undefined);
      await waitFor(() => cand.text.toString().startsWith('def build_order'));
      assert.equal(int.text.toString(), cand.text.toString());
    });

    test('notes and scorecard reach interviewers only', async () => {
      const room = await createRoom(srv.api);
      const int = await joinDoc(room, { key: room.key, name: 'Maya' });
      const cand = await joinDoc(room, { name: 'Leo' });
      let leaked = false;
      cand.socket.on('note:added', () => (leaked = true));
      cand.socket.on('scorecard', () => (leaked = true));
      const { note } = await emit(int.socket, 'note:add', { text: 'Asked good questions' });
      assert.ok(note.ts);
      const bad = await emit(int.socket, 'scorecard:save', { problemSolving: 5 });
      assert.match(bad.error, /1 to 4/);
      const { scorecard } = await emit(int.socket, 'scorecard:save', { problemSolving: 3, codeQuality: 2, communication: null, testing: 4, recommendation: 'yes', summary: 'ok' });
      assert.equal(scorecard.recommendation, 'yes');
      assert.equal((await emit(int.socket, 'note:delete', { id: note.id })).ok, true);
      await sleep(80);
      assert.equal(leaked, false);
      assert.equal((await srv.store.getRoom(room.id)).scorecard.testing, 4);
    });

    test('ending the session makes the code read-only and announces it', async () => {
      const room = await createRoom(srv.api);
      const int = await joinDoc(room, { key: room.key, name: 'Maya' });
      const cand = await joinDoc(room, { name: 'Leo' });
      const ended = once(cand.socket, 'session:ended');
      const res = await emit(int.socket, 'session:end', {});
      assert.ok(res.endedAt);
      await ended;
      const before = (await srv.store.getRoom(room.id)).code;
      const notice = once(cand.socket, 'notice');
      cand.text.insert(0, 'too late');
      assert.match((await notice).text, /read-only/);
      await srv.hub.flush();
      assert.equal((await srv.store.getRoom(room.id)).code, before);
      assert.equal((await srv.store.getRoom(room.id)).status, 'ended');
      assert.match((await emit(cand.socket, 'run:start', { kind: 'run', code: 'x', language: 'javascript' })).error, /ended/);
    });

    test('join and leave are posted once per person, not per refresh', async () => {
      const room = await createRoom(srv.api);
      await joinDoc(room, { key: room.key, name: 'Maya', clientId: 'maya-tab' });
      const first = await joinDoc(room, { name: 'Leo', clientId: 'leo-tab' });
      first.socket.disconnect();
      await sleep(30);
      await joinDoc(room, { name: 'Leo', clientId: 'leo-tab' });
      await sleep(30);
      const joins = (await srv.store.listMessages(room.id)).filter((m) => m.text.startsWith('Leo joined'));
      assert.equal(joins.length, 1);
      assert.equal((await srv.store.listMessages(room.id)).some((m) => m.text === 'Leo left.'), false);
    });
  });
}
