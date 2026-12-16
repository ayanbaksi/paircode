import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRoom, emit, startServer } from './helpers.js';
import { useEngines } from './engines.js';

for (const engine of useEngines()) {
  describe(`api (${engine.name})`, () => {
    let srv;
    before(async () => {
      srv = await startServer({ engine });
    });
    after(() => srv.stop());

    test('health check reports the store', async () => {
      const res = await srv.api('GET', '/api/health');
      assert.equal(res.status, 200);
      assert.equal(res.body.ok, true);
      assert.equal(res.body.store, engine.name);
    });

    test('problem list and detail never expose hidden tests or solutions', async () => {
      const list = await srv.api('GET', '/api/problems');
      assert.equal(list.body.problems.length, 10);
      assert.ok(list.body.problems.every((p) => typeof p.hidden === 'number'));
      const one = await srv.api('GET', '/api/problems/build-order');
      assert.equal(one.status, 200);
      assert.equal(one.body.problem.hidden, undefined);
      assert.equal(one.body.problem.solution, undefined);
      assert.ok(one.body.problem.hiddenCount > 0);
      assert.equal((await srv.api('GET', '/api/problems/nope')).status, 404);
    });

    test('creating a room validates input', async () => {
      const cases = [
        [{ interviewerName: '', problemId: 'quiet-streak' }, /Interviewer name is required/],
        [{ interviewerName: 'Maya', problemId: 'nope' }, /Pick a problem/],
        [{ interviewerName: 'Maya', problemId: 'quiet-streak', language: 'ruby' }, /Language/],
        [{ interviewerName: 'Maya', problemId: 'quiet-streak', durationMinutes: 2 }, /Duration/],
        [{ interviewerName: 'x'.repeat(41), problemId: 'quiet-streak' }, /at most 40/],
      ];
      for (const [body, pattern] of cases) {
        const res = await srv.api('POST', '/api/rooms', { body });
        assert.equal(res.status, 400, JSON.stringify(body));
        assert.match(res.body.error, pattern);
      }
      const bad = await srv.api('POST', '/api/rooms', { body: '{not json' });
      assert.equal(bad.status, 400);
    });

    test('a new room returns an interviewer key once and stores only its hash', async () => {
      const created = await createRoom(srv.api, { language: 'python', durationMinutes: 45 });
      assert.match(created.id, /^[a-z0-9]{3}-[a-z0-9]{4}-[a-z0-9]{3}$/);
      assert.ok(created.key.length >= 24);
      assert.equal(created.links.candidate, `/r/${created.id}`);
      assert.equal(created.links.interviewer, `/r/${created.id}#key=${created.key}`);
      const stored = await srv.store.getRoom(created.id);
      assert.notEqual(stored.keyHash, created.key);
      assert.equal(stored.timer.durationMs, 45 * 60_000);
      const pub = await srv.api('GET', `/api/rooms/${created.id}`);
      assert.equal(pub.body.role, 'candidate');
      assert.equal(pub.body.room.problemTitle, 'Quiet Streak');
      assert.equal(pub.body.room.language, 'python');
      assert.equal(JSON.stringify(pub.body).includes('keyHash'), false);
      const asInt = await srv.api('GET', `/api/rooms/${created.id}`, { key: created.key });
      assert.equal(asInt.body.role, 'interviewer');
    });

    test('unknown rooms and API paths are 404s', async () => {
      assert.equal((await srv.api('GET', '/api/rooms/zzz-zzzz-zzz')).status, 404);
      assert.equal((await srv.api('GET', '/api/rooms/BAD!id')).status, 404);
      assert.equal((await srv.api('GET', '/api/nothing-here')).status, 404);
    });

    test('a custom problem is validated and gets starters for both languages', async () => {
      const customProblem = {
        title: 'Sum Pairs',
        statement: 'Return the sum of the two numbers you are given.',
        functionName: 'sumPair',
        params: 'firstValue, second',
        difficulty: 'easy',
        samples: [{ args: [1, 2], expected: 3 }],
        hidden: [{ args: [-1, 1], expected: 0 }],
      };
      const bad = await srv.api('POST', '/api/rooms', { body: { interviewerName: 'Maya', customProblem: { ...customProblem, samples: [{ args: [1], expected: 1 }] } } });
      assert.equal(bad.status, 400);
      assert.match(bad.body.error, /needs 2 arguments/);
      const badName = await srv.api('POST', '/api/rooms', { body: { interviewerName: 'Maya', customProblem: { ...customProblem, functionName: 'sum-pair' } } });
      assert.match(badName.body.error, /valid identifier/);
      const ok = await createRoom(srv.api, { problemId: undefined, customProblem });
      const room = await srv.store.getRoom(ok.id);
      assert.equal(room.problem.custom, true);
      assert.equal(room.problem.functionName.python, 'sum_pair');
      assert.match(room.problem.starter.python, /def sum_pair\(first_value, second\):/);
      assert.match(room.problem.starter.javascript, /function sumPair\(firstValue, second\)/);
    });

    test('reports need the interviewer key and export Markdown', async () => {
      const created = await createRoom(srv.api);
      assert.equal((await srv.api('GET', `/api/rooms/${created.id}/report`)).status, 403);
      assert.equal((await srv.api('GET', `/api/rooms/${created.id}/report`, { key: 'wrong' })).status, 403);
      const s = srv.client();
      await emit(s, 'room:join', { roomId: created.id, key: created.key, name: 'Maya', clientId: 'client-maya' });
      await emit(s, 'note:add', { text: 'Strong start' });
      await emit(s, 'scorecard:save', { problemSolving: 4, codeQuality: 3, communication: 4, testing: 3, recommendation: 'strong_yes', summary: 'Great' });
      const report = await srv.api('GET', `/api/rooms/${created.id}/report`, { key: created.key });
      assert.equal(report.status, 200);
      assert.equal(report.body.room.keyHash, undefined);
      assert.equal(report.body.notes[0].text, 'Strong start');
      assert.equal(report.body.score, 3.5);
      assert.ok(report.body.updates.length >= 1, 'starter code is the first update');
      const md = await srv.api('GET', `/api/rooms/${created.id}/report.md`, { key: created.key });
      assert.equal(md.status, 200);
      assert.match(md.headers.get('content-type'), /text\/markdown/);
      assert.match(md.headers.get('content-disposition'), /attachment; filename="paircode-quiet-streak-/);
      assert.match(md.body, /# Quiet Streak: interview report/);
      assert.match(md.body, /Recommendation: \*\*Strong hire\*\*/);
      assert.match(md.body, /Strong start/);
      s.close();
    });

    test('dashboard summary only answers for rooms whose key matches', async () => {
      const a = await createRoom(srv.api);
      const b = await createRoom(srv.api, { mode: 'practice', name: 'Ana', interviewerName: undefined });
      const res = await srv.api('POST', '/api/rooms/summary', {
        body: { rooms: [{ id: a.id, key: a.key }, { id: b.id, key: 'wrong' }, { id: 'zzz-zzzz-zzz', key: 'x' }] },
      });
      assert.equal(res.status, 200);
      const [first, second, third] = res.body.rooms;
      assert.equal(first.title, 'Quiet Streak');
      assert.equal(first.status, 'waiting');
      assert.equal(first.score, null);
      assert.equal(second.error, 'forbidden');
      assert.equal(second.title, undefined);
      assert.equal(third.error, 'not_found');
      assert.equal((await srv.api('POST', '/api/rooms/summary', { body: {} })).status, 400);
    });

    test('room creation is rate limited per network', async () => {
      const limited = await startServer({ engine, limits: { create: { windowMs: 60_000, max: 2 } } });
      try {
        await createRoom(limited.api);
        await createRoom(limited.api);
        const third = await limited.api('POST', '/api/rooms', { body: { interviewerName: 'Maya', problemId: 'quiet-streak' } });
        assert.equal(third.status, 429);
      } finally {
        await limited.stop();
      }
    });

    test('demo info is off unless the demo is running', async () => {
      const res = await srv.api('GET', '/api/demo');
      assert.deepEqual(res.body, { enabled: false });
    });
  });
}
