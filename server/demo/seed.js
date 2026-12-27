// DEMO=1 content: a finished interview with a full replay, and a live room where a bot
// candidate types. Both use the public demo key so visitors can open every view.
import { hashKey } from '../keys.js';
import { getProblem } from '../problems/index.js';
import { createTimer } from '../../shared/timer.js';
import { runJsCases } from '../../shared/jsharness.js';
import { casesFor, judgeResults } from '../judging.js';
import { BOARD_FIELD } from '../../shared/board.js';
import { createRecorder } from './script.js';

export const DEMO = { liveId: 'demo', finishedId: 'demo-report', key: 'demo' };
export const DEMO_PEOPLE = { interviewer: 'Maya', candidate: 'Leo' };

const MIN = 60_000;

/** Run code at a point in the script and return a stored run record. */
function scriptedRun(rec, problem, kind, author, id) {
  const cases = casesFor(problem, kind);
  const { results, compileError } = runJsCases(rec.code, problem.functionName.javascript, cases);
  const judged = judgeResults(problem, cases, results, compileError);
  return {
    id,
    ts: rec.ts,
    kind,
    author,
    role: 'candidate',
    language: 'javascript',
    code: rec.code,
    passed: judged.filter((r) => r.passed).length,
    total: judged.length,
    error: compileError,
    durationMs: 140 + Math.round(judged.length * 9),
    results: judged,
  };
}

/** Build the finished session's timeline without touching the store. */
export function buildFinishedSession(t0) {
  const { interviewer: I, candidate: C } = DEMO_PEOPLE;
  const problem = getProblem('studio-bookings');
  const rec = createRecorder(t0, { seed: 11 });
  const messages = [];
  const notes = [];
  const runs = [];
  const say = (offset, author, role, text) => messages.push({ ts: t0 + offset, kind: 'chat', author, role, text });
  const sys = (offset, text) => messages.push({ ts: t0 + offset, kind: 'system', author: null, role: null, text });
  const note = (offset, text) => notes.push({ ts: t0 + offset, author: I, text });
  const run = (kind) => {
    const r = scriptedRun(rec, problem, kind, C, `demo-run-${runs.length + 1}`);
    runs.push(r);
    const hidden = r.results.filter((x) => x.hidden);
    const extra = kind === 'submit' ? ` (hidden: ${hidden.filter((x) => x.passed).length} of ${hidden.length})` : '';
    messages.push({ ts: r.ts + 300, kind: 'system', author: null, role: null, text: `${C} ${kind === 'submit' ? 'submitted' : 'ran the samples'}: ${r.passed} of ${r.total} passed${extra}.` });
    rec.wait(4000);
    return r;
  };

  rec.as('PairCode').insert(0, problem.starter.javascript);
  sys(20_000, `${I} joined as interviewer.`);
  sys(45_000, `${C} joined as candidate.`);
  sys(60_000, `${I} started the timer.`);
  say(90_000, I, 'interviewer', `Hi ${C}! Take a minute to read Studio Bookings, then talk me through your first idea.`);
  say(3 * MIN + 10_000, C, 'candidate', 'Can bookings arrive unsorted? And do back-to-back bookings count as one block?');
  note(3 * MIN + 15_000, 'Asked about unsorted input and touching bookings before writing any code. Good instinct.');
  say(3 * MIN + 40_000, I, 'interviewer', 'Yes to both: the input is unsorted, and touching bookings merge.');
  say(4 * MIN + 30_000, C, 'candidate', "Then I'll sort by start time and sweep once, extending the last block when the next one overlaps. O(n log n) for the sort.");
  note(4 * MIN + 40_000, 'Clear plan up front: sort, then a single sweep. Gave the complexity without being asked.');

  // A quick sketch of the plan: bookings on a time line, and the blocks they merge into.
  rec.as(C).at(4 * MIN + 34_000);
  const board = rec.doc.getMap(BOARD_FIELD);
  const slot = (id, from, to, y, text) => [id, { type: 'box', x: 120 + (from - 9) * 190, y, w: (to - from) * 190 - 8, h: 66, text }];
  const sketch = [
    ['s-in', { type: 'text', x: 120, y: 60, w: 260, h: 40, text: 'Bookings, sorted by start' }],
    slot('s-a', 9, 11, 120, '9 to 11'),
    slot('s-b', 10, 12, 210, '10 to 12'),
    slot('s-c', 13, 14, 120, '13 to 14'),
    ['s-out', { type: 'text', x: 120, y: 400, w: 220, h: 40, text: 'Merged blocks' }],
    slot('s-m', 9, 12, 460, '9 to 12'),
    slot('s-n', 13, 14, 460, '13 to 14'),
    ['s-x', { type: 'arrow', x1: 0, y1: 0, x2: 0, y2: 0, from: 's-b', to: 's-m' }],
    ['s-y', { type: 'arrow', x1: 0, y1: 0, x2: 0, y2: 0, from: 's-c', to: 's-n' }],
  ];
  for (const [id, shape] of sketch) {
    board.set(id, { ...shape, seat: 'candidate', at: rec.ts });
    rec.wait(2600);
  }

  // First version, with a bug on touching bookings and no empty-input guard.
  rec.as(C).at(5 * MIN);
  rec.replace('  // Your code here', `  const sorted = bookings.sort((a, b) => a[0] - b[0]);
  const merged = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    const last = merged[merged.length - 1];
    if (sorted[i][0] < last[1]) {
      last[1] = Math.max(last[1], sorted[i][1]);
    } else {
      merged.push(sorted[i]);
    }
  }
  return merged;`, 1.4);
  rec.at(12 * MIN);
  run('run');
  say(rec.ts - t0 + 3000, C, 'candidate', 'Sample 2 fails. [10, 20] and [20, 30] touch, and I used < so they stay apart.');
  rec.wait(25_000);
  rec.replace('sorted[i][0] < last[1]', 'sorted[i][0] <= last[1]', 3);
  note(rec.ts - t0 + 5_000, 'Sample 2 failed on touching bookings. Read the failing case and fixed < to <= within a minute.');
  rec.wait(20_000);
  run('run');

  rec.at(17 * MIN);
  run('submit');
  say(rec.ts - t0 + 15_000, C, 'candidate', 'One hidden test fails. My guess is empty input: merged starts as [undefined].');
  rec.wait(70_000);
  rec.insertAfter('function mergeBookings(bookings) {\n', '  if (bookings.length === 0) return [];\n', 3);
  rec.wait(15_000);
  run('submit');
  note(rec.ts - t0, 'Did not think about empty input until a hidden test caught it. Diagnosed it quickly afterwards.');

  rec.at(25 * MIN);
  say(25 * MIN, I, 'interviewer', "Nice. One thing: your function changes the caller's arrays. Could you avoid that?");
  say(25 * MIN + 50_000, C, 'candidate', 'Good catch. sort() works in place and last[1] writes into the input. I will copy each booking first.');
  rec.at(26 * MIN + 10_000);
  rec.replace('bookings.sort(', 'bookings.map(([s, e]) => [s, e]).sort(', 2.5);
  rec.wait(30_000);
  run('run');
  rec.wait(20_000);
  run('submit');
  note(rec.ts - t0 + 10_000, "Refactored to stop mutating the caller's data as soon as it was pointed out.");

  rec.at(32 * MIN);
  rec.insertAfter('  const merged = [sorted[0]];\n', '  // One sweep: grow the last block or start a new one.\n', 4);
  say(33 * MIN, I, 'interviewer', 'Can you dry-run [[1, 100], [10, 20]] for me?');
  say(34 * MIN, C, 'candidate', 'Sorted it stays the same. [10, 20] starts at 10, which is <= 100, so the end becomes max(100, 20) = 100. One block: [[1, 100]].');
  note(34 * MIN + 20_000, 'Dry run was confident and correct, including the max() on the end.');
  say(36 * MIN, I, 'interviewer', "That's all from me. Thanks Leo, this was a good session!");
  const endedAt = t0 + 38 * MIN;
  sys(38 * MIN, `${I} ended the session.`);

  const scorecard = {
    problemSolving: 3,
    codeQuality: 3,
    communication: 4,
    testing: 2,
    recommendation: 'yes',
    summary:
      'Clarified the problem well and reached a correct O(n log n) sort-and-sweep. Fixed bugs quickly from failing tests and took feedback on mutation well. Relied on hidden tests to find the empty-input case; I would like to see more edge cases considered up front.',
    updatedAt: endedAt,
    by: I,
  };

  return { problem, updates: rec.updates, messages, notes, runs, scorecard, code: rec.code, endedAt };
}

/** Create the finished demo session if it isn't there yet. */
export async function seedFinished(store, { now = Date.now() } = {}) {
  if (await store.getRoom(DEMO.finishedId)) return false;
  const t0 = now - 26 * 60 * MIN;
  const s = buildFinishedSession(t0);
  await store.createRoom({
    id: DEMO.finishedId,
    keyHash: hashKey(DEMO.key),
    mode: 'interview',
    status: 'ended',
    interviewerName: DEMO_PEOPLE.interviewer,
    candidateName: DEMO_PEOPLE.candidate,
    language: 'javascript',
    problem: s.problem,
    timer: { durationMs: 45 * MIN, elapsedMs: 37 * MIN, startedAt: null },
    scorecard: s.scorecard,
    code: s.code,
    isDemo: true,
    createdAt: t0,
    startedAt: t0 + MIN,
    endedAt: s.endedAt,
  });
  for (const u of s.updates) await store.appendDocUpdate(DEMO.finishedId, u);
  for (const m of [...s.messages].sort((a, b) => a.ts - b.ts)) await store.addMessage(DEMO.finishedId, m);
  for (const n of s.notes) await store.addNote(DEMO.finishedId, n);
  for (const r of s.runs) await store.addRun(DEMO.finishedId, r);
  return true;
}

/** Create the live demo room if it isn't there yet. */
export async function ensureLiveRoom(store, { now = Date.now() } = {}) {
  const existing = await store.getRoom(DEMO.liveId);
  if (existing) return existing;
  return store.createRoom({
    id: DEMO.liveId,
    keyHash: hashKey(DEMO.key),
    mode: 'interview',
    status: 'live',
    interviewerName: `${DEMO_PEOPLE.interviewer} (demo)`,
    candidateName: `${DEMO_PEOPLE.candidate} (demo bot)`,
    language: 'javascript',
    problem: getProblem('signal-towers'),
    timer: { ...createTimer(45 * MIN), startedAt: now },
    isDemo: true,
    createdAt: now,
    startedAt: now,
  });
}
