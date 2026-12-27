// The live demo's candidate: a bot that types into the shared document on the server,
// moves a real Yjs cursor, chats and runs tests, so a visitor sees the room working.
import * as Y from 'yjs';
import { createTimer, remaining, isRunning } from '../../shared/timer.js';
import { runJsCases } from '../../shared/jsharness.js';
import { prng } from './script.js';
import { BOARD_FIELD } from '../../shared/board.js';
import { DEMO_PEOPLE } from './seed.js';

const BOT = { name: `${DEMO_PEOPLE.candidate} (demo bot)`, color: '#a497ff', colorLight: '#a497ff33', role: 'candidate' };
const HOST = `${DEMO_PEOPLE.interviewer} (demo)`;

const NAIVE = `  const result = [];
  for (let i = 0; i < heights.length; i++) {
    let distance = 0;
    for (let j = i + 1; j < heights.length; j++) {
      if (heights[j] > heights[i]) {
        distance = j - i;
        break;
      }
    }
    result.push(distance);
  }
  return result;`;

const STACK = `  const result = new Array(heights.length).fill(0);
  const waiting = []; // towers still looking for a taller one
  for (let i = 0; i < heights.length; i++) {
    while (waiting.length && heights[waiting[waiting.length - 1]] < heights[i]) {
      const j = waiting.pop();
      result[j] = i - j;
    }
    waiting.push(i);
  }
  return result;`;

/**
 * The bot's script for one cycle. Steps:
 *   chat / host  post a chat message as the bot or the demo interviewer
 *   find         move the cursor to just after a piece of text (or select it with select: true)
 *   type         type text at the cursor, one character at a time
 *   typo         type a wrong word, pause, then backspace over it
 *   draw         add shapes to the whiteboard, one at a time
 *   erase        delete the current selection
 *   run / submit run the code that is in the editor right now
 *   pause        wait
 */
// Four towers and the question the problem asks, for the whiteboard.
const TOWERS = [4, 2, 3, 6].map((h, i) => [`bot-t${i}`, { type: 'box', x: 180 + i * 220, y: 560 - h * 68, w: 120, h: h * 68, text: String(h) }]);
const SKETCH = [
  ...TOWERS,
  ['bot-a1', { type: 'arrow', x1: 0, y1: 0, x2: 0, y2: 0, from: 'bot-t1', to: 'bot-t2' }],
  ['bot-a2', { type: 'arrow', x1: 0, y1: 0, x2: 0, y2: 0, from: 'bot-t2', to: 'bot-t3' }],
  ['bot-note', { type: 'text', x: 180, y: 590, w: 560, h: 40, text: '4 waits for 6, so its answer is 3 towers away' }],
];

export const SCRIPT = [
  { pause: 2500 },
  { chat: "Hi! I'm the demo candidate. I'll talk through Signal Towers while I type." },
  { pause: 2000 },
  { draw: SKETCH },
  { find: '  // Your code here', select: true },
  { erase: true },
  { chat: "First a brute force: for each tower, scan east until something's taller." },
  { type: NAIVE },
  { pause: 1500 },
  { run: 'run' },
  { pause: 4000 },
  { host: 'Samples pass. What is the complexity, and will it hold up for 100,000 towers?' },
  { pause: 3500 },
  { chat: "O(n²) in the worst case, like a descending line. I'll switch to a stack of towers still waiting for a taller one." },
  { pause: 2000 },
  { find: NAIVE, select: true },
  { erase: true },
  { type: STACK.slice(0, 120) },
  { typo: 'heigths' },
  { type: STACK.slice(120) },
  { pause: 1500 },
  { run: 'run' },
  { pause: 3000 },
  { run: 'submit' },
  { pause: 3000 },
  { chat: 'All hidden tests pass. Every index is pushed and popped at most once, so it is O(n) time and O(n) space.' },
  { pause: 2500 },
  { host: 'Nice work. Starting the next round in a few seconds.' },
  { pause: 14000 },
];

export function startDemoBot({ hub, roomId, speed = 1, now = Date.now, log = console }) {
  const rand = prng(42);
  let stopped = false;
  let wake = null;
  const sleep = (ms) =>
    new Promise((resolve) => {
      const t = setTimeout(resolve, Math.max(5, ms / speed));
      wake = () => {
        clearTimeout(t);
        resolve();
      };
    });

  let lr = null;
  let cursor = null; // Y.RelativePosition
  let anchor = null;

  const index = () => {
    const abs = cursor && Y.createAbsolutePositionFromRelativePosition(cursor, lr.doc);
    return Math.min(abs ? abs.index : lr.text.length, lr.text.length);
  };
  const setCursor = (head, from = head) => {
    cursor = Y.createRelativePositionFromTypeIndex(lr.text, head);
    anchor = Y.createRelativePositionFromTypeIndex(lr.text, from);
    lr.awareness.setLocalStateField('cursor', { anchor: Y.relativePositionToJSON(anchor), head: Y.relativePositionToJSON(cursor) });
  };
  const setTyping = (typing) => lr.awareness.setLocalStateField('typing', typing);
  const origin = { kind: 'bot', name: BOT.name };

  async function typeText(text) {
    setTyping(true);
    for (const ch of text) {
      if (stopped) return;
      const at = index();
      lr.doc.transact(() => lr.text.insert(at, ch), origin);
      setCursor(at + 1);
      const base = ch === '\n' ? 260 : ch === ' ' ? 90 : 55;
      await sleep(base + rand() * 70);
    }
    setTyping(false);
  }

  async function backspace(n) {
    setTyping(true);
    for (let k = 0; k < n && !stopped; k++) {
      const at = index();
      if (at === 0) break;
      lr.doc.transact(() => lr.text.delete(at - 1, 1), origin);
      setCursor(at - 1);
      await sleep(70);
    }
    setTyping(false);
  }

  async function runTests(kind) {
    const started = hub.startRun(lr, { kind, code: lr.text.toString(), language: 'javascript', author: BOT.name, role: 'candidate', socketId: null });
    await sleep(600);
    const { results, compileError } = runJsCases(lr.text.toString(), started.functionName, started.cases);
    await hub.finishRun(lr, started.runId, { results, error: compileError }, null);
  }

  async function resetRoom() {
    const starter = lr.room.problem.starter.javascript;
    if (lr.room.language !== 'javascript' || lr.room.problem.id !== 'signal-towers') return false;
    if (lr.text.toString() !== starter) {
      lr.doc.transact(() => {
        lr.text.delete(0, lr.text.length);
        lr.text.insert(0, starter);
      }, hub.SYSTEM);
    }
    const board = lr.doc.getMap(BOARD_FIELD);
    if (board.size) lr.doc.transact(() => [...board.keys()].forEach((k) => board.delete(k)), hub.SYSTEM);
    const t = lr.room.timer;
    if (!isRunning(t) || remaining(t, now()) < 12 * 60_000) {
      await hub.patchRoom(lr, { timer: { ...createTimer(45 * 60_000), startedAt: now() }, status: 'live' });
      hub.emitTimer(lr);
    }
    return true;
  }

  async function step(s) {
    if (s.pause) return sleep(s.pause);
    if (s.chat) return hub.chat(lr, { author: BOT.name, role: 'candidate', text: s.chat });
    if (s.host) return hub.chat(lr, { author: HOST, role: 'interviewer', text: s.host });
    if (s.find) {
      const code = lr.text.toString();
      const at = code.indexOf(s.find);
      if (at < 0) throw new Error(`bot could not find ${JSON.stringify(s.find.slice(0, 30))}`);
      setCursor(at + s.find.length, s.select ? at : at + s.find.length);
      return sleep(700);
    }
    if (s.draw) {
      const board = lr.doc.getMap(BOARD_FIELD);
      for (const [id, shape] of s.draw) {
        if (stopped) return;
        lr.doc.transact(() => board.set(id, { ...shape, seat: 'candidate', at: now() }), origin);
        await sleep(650);
      }
      return;
    }
    if (s.erase) {
      const head = index();
      const from = Math.min(head, Y.createAbsolutePositionFromRelativePosition(anchor, lr.doc)?.index ?? head);
      const to = Math.max(head, Y.createAbsolutePositionFromRelativePosition(anchor, lr.doc)?.index ?? head);
      lr.doc.transact(() => lr.text.delete(from, to - from), origin);
      setCursor(from);
      return sleep(500);
    }
    if (s.type) return typeText(s.type);
    if (s.typo) {
      await typeText(s.typo);
      await sleep(600);
      return backspace(s.typo.length);
    }
    if (s.run) return runTests(s.run);
  }

  async function loop() {
    lr = await hub.open(roomId);
    if (!lr) throw new Error(`demo room ${roomId} is missing`);
    lr.awareness.setLocalState({ user: BOT, status: 'online', typing: false, cursor: null });
    while (!stopped) {
      try {
        if (!(await resetRoom())) {
          await sleep(30_000);
          continue;
        }
        for (const s of SCRIPT) {
          if (stopped) break;
          await step(s);
        }
      } catch (err) {
        // A visitor may have edited the text the bot was looking for; start a fresh round.
        log.warn?.('demo bot round restarted:', err.message);
        await sleep(3000);
      }
    }
  }

  const done = loop().catch((err) => log.error?.('demo bot stopped:', err));
  return {
    done,
    async stop() {
      stopped = true;
      wake?.();
      await done;
      if (lr) lr.awareness.setLocalState(null);
    },
  };
}
