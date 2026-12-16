// The room hub keeps one live object per open room: its Yjs document, the awareness
// states (cursors, presence), the timer, and runs that are in flight. Every change is
// written to the store and broadcast to the room's Socket.IO channels:
//   `${id}`      everyone in the room
//   `${id}:int`  interviewers only (notes, scorecard, hidden-test details)
import * as Y from 'yjs';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness';
import { randomUUID } from 'node:crypto';
import { problemView } from './problems/index.js';
import { LIMITS } from '../shared/judge.js';
import { casesFor, judgeResults } from './judging.js';
import * as timerFns from '../shared/timer.js';
import { TEXT_FIELD } from '../shared/replay.js';

const SYSTEM = { kind: 'system', name: 'PairCode' };

const isSocket = (origin) => origin && typeof origin === 'object' && typeof origin.emit === 'function' && typeof origin.id === 'string';

/** The room as a role may see it. Never includes the key hash. */
export function roomView(room, role) {
  return {
    id: room.id,
    mode: room.mode,
    status: room.status,
    interviewerName: room.interviewerName,
    candidateName: room.candidateName,
    language: room.language,
    problem: problemView(room.problem, role),
    timer: room.timer,
    isDemo: room.isDemo,
    createdAt: room.createdAt,
    startedAt: room.startedAt,
    endedAt: room.endedAt,
  };
}

/** Strip what a candidate must not see from a run: hidden inputs, expected values and outputs. */
export function runView(run, role) {
  if (role === 'interviewer' || !run) return run;
  return {
    ...run,
    results: run.results.map((r) => (r.hidden ? { id: r.id, hidden: true, passed: r.passed, status: r.status, ms: r.ms } : r)),
  };
}

export function createHub({ store, io, now = Date.now, log = console, idleUnloadMs = 60_000 }) {
  const rooms = new Map();
  const loading = new Map();

  const emitRoom = (lr) => {
    io.to(`${lr.id}:int`).emit('room', roomView(lr.room, 'interviewer'));
    io.to(lr.id).except(`${lr.id}:int`).emit('room', roomView(lr.room, 'candidate'));
  };

  async function patchRoom(lr, patch) {
    lr.room = { ...lr.room, ...patch };
    await store.updateRoom(lr.id, patch);
    return lr.room;
  }

  async function system(lr, text) {
    const msg = await store.addMessage(lr.id, { ts: now(), kind: 'system', text });
    io.to(lr.id).emit('chat', msg);
    return msg;
  }

  async function chat(lr, { author, role, text }) {
    const msg = await store.addMessage(lr.id, { ts: now(), kind: 'chat', author, role, text });
    io.to(lr.id).emit('chat', msg);
    return msg;
  }

  function persist(lr, update, author) {
    const ts = now();
    lr.lastEditAt = ts;
    lr.persist = lr.persist.then(() => store.appendDocUpdate(lr.id, { ts, author, data: update })).catch((err) => log.error?.('persist failed', err));
    clearTimeout(lr.codeTimer);
    lr.codeTimer = setTimeout(() => saveCode(lr), 2000);
  }

  async function saveCode(lr) {
    clearTimeout(lr.codeTimer);
    const code = lr.text.toString();
    if (code !== lr.room.code) await patchRoom(lr, { code }).catch((err) => log.error?.('code snapshot failed', err));
  }

  function attachDoc(lr) {
    lr.doc.on('update', (update, origin) => {
      if (origin === 'load') return;
      const author = isSocket(origin) ? origin.data?.name ?? null : origin?.name ?? 'PairCode';
      persist(lr, update, author);
      if (isSocket(origin)) origin.to(lr.id).emit('y:update', update);
      else io.to(lr.id).emit('y:update', update);
    });
    lr.awareness.on('update', ({ added, updated, removed }, origin) => {
      const changed = added.concat(updated, removed);
      if (isSocket(origin)) {
        const ids = origin.data.awarenessIds ?? (origin.data.awarenessIds = new Set());
        for (const id of added) ids.add(id);
        for (const id of removed) ids.delete(id);
      }
      const payload = encodeAwarenessUpdate(lr.awareness, changed);
      if (isSocket(origin)) origin.to(lr.id).emit('y:awareness', payload);
      else io.to(lr.id).emit('y:awareness', payload);
    });
  }

  function scheduleTimer(lr) {
    clearTimeout(lr.timers.warn);
    clearTimeout(lr.timers.end);
    const t = lr.room.timer;
    if (!timerFns.isRunning(t)) return;
    const left = timerFns.remaining(t, now());
    if (left > timerFns.WARNING_MS) {
      lr.timers.warn = setTimeout(() => system(lr, 'Five minutes left on the clock.').catch(() => {}), left - timerFns.WARNING_MS);
    }
    lr.timers.end = setTimeout(async () => {
      const timer = timerFns.pause(lr.room.timer, now());
      await patchRoom(lr, { timer: { ...timer, elapsedMs: timer.durationMs } });
      emitTimer(lr);
      await system(lr, 'Time is up.');
    }, left);
  }

  const emitTimer = (lr) => io.to(lr.id).emit('timer', { timer: lr.room.timer, serverNow: now() });

  async function open(id) {
    if (rooms.has(id)) return rooms.get(id);
    if (loading.has(id)) return loading.get(id);
    const promise = (async () => {
      const room = await store.getRoom(id);
      if (!room) return null;
      const doc = new Y.Doc();
      const updates = await store.getDocUpdates(id);
      if (updates.length) Y.applyUpdate(doc, Y.mergeUpdates(updates.map((u) => u.data)), 'load');
      const awareness = new Awareness(doc);
      awareness.setLocalState(null);
      const lr = {
        id,
        room,
        doc,
        text: doc.getText(TEXT_FIELD),
        awareness,
        persist: Promise.resolve(),
        sockets: new Set(),
        clients: new Map(),
        pendingRuns: new Map(),
        timers: {},
        codeTimer: null,
        unloadTimer: null,
        lastEditAt: null,
      };
      attachDoc(lr);
      if (!updates.length) {
        const starter = room.problem.starter?.[room.language] ?? '';
        doc.transact(() => lr.text.insert(0, starter), SYSTEM);
      }
      scheduleTimer(lr);
      rooms.set(id, lr);
      return lr;
    })();
    loading.set(id, promise);
    try {
      return await promise;
    } finally {
      loading.delete(id);
    }
  }

  async function unload(lr) {
    if (lr.sockets.size || lr.room.isDemo) return;
    clearTimeout(lr.timers.warn);
    clearTimeout(lr.timers.end);
    for (const p of lr.pendingRuns.values()) clearTimeout(p.expiry);
    await saveCode(lr);
    await lr.persist;
    lr.awareness.destroy();
    lr.doc.destroy();
    rooms.delete(lr.id);
  }

  // ---- presence -------------------------------------------------------------

  async function addSocket(lr, socket) {
    clearTimeout(lr.unloadTimer);
    lr.sockets.add(socket);
    const { clientId, name, role } = socket.data;
    const client = lr.clients.get(clientId);
    if (client) {
      client.sockets += 1;
      clearTimeout(client.leaveTimer);
      if (client.name !== name) client.name = name;
      return;
    }
    lr.clients.set(clientId, { name, role, sockets: 1, leaveTimer: null });
    if (role === 'candidate' && !lr.room.candidateName && lr.room.mode === 'interview') await patchRoom(lr, { candidateName: name });
    await system(lr, `${name} joined as ${role === 'interviewer' ? (lr.room.mode === 'practice' ? 'the host' : 'interviewer') : 'candidate'}.`);
  }

  function removeSocket(lr, socket) {
    lr.sockets.delete(socket);
    const ids = socket.data.awarenessIds;
    if (ids?.size) removeAwarenessStates(lr.awareness, [...ids], null);
    const client = lr.clients.get(socket.data.clientId);
    if (client) {
      client.sockets -= 1;
      if (client.sockets <= 0) {
        // Wait a little so a page refresh doesn't post "left" and "joined".
        client.leaveTimer = setTimeout(() => {
          lr.clients.delete(socket.data.clientId);
          if (lr.room.status !== 'ended') system(lr, `${client.name} left.`).catch(() => {});
        }, 8_000);
      }
    }
    for (const [runId, p] of lr.pendingRuns) {
      if (p.socketId === socket.id) failRun(lr, runId, 'The person running the tests disconnected.');
    }
    if (!lr.sockets.size) {
      clearTimeout(lr.unloadTimer);
      lr.unloadTimer = setTimeout(() => unload(lr).catch((err) => log.error?.('unload failed', err)), idleUnloadMs);
    }
  }

  function applyUpdate(lr, update, origin) {
    Y.applyUpdate(lr.doc, update, origin);
  }

  function applyAwareness(lr, update, origin) {
    applyAwarenessUpdate(lr.awareness, update, origin);
  }

  const awarenessSnapshot = (lr) => encodeAwarenessUpdate(lr.awareness, [...lr.awareness.getStates().keys()]);

  // ---- timer ------------------------------------------------------------------

  async function controlTimer(lr, action, { minutes = 5, by } = {}) {
    const t = now();
    let timer = lr.room.timer;
    const patch = {};
    if (action === 'start') {
      timer = timerFns.start(timer, t);
      if (lr.room.status === 'waiting') {
        patch.status = 'live';
        patch.startedAt = t;
      }
    } else if (action === 'pause') timer = timerFns.pause(timer, t);
    else if (action === 'extend') timer = timerFns.extend(timer, minutes * 60_000);
    else if (action === 'reset') timer = timerFns.createTimer(timer.durationMs);
    else throw new Error('Unknown timer action');
    await patchRoom(lr, { ...patch, timer });
    scheduleTimer(lr);
    emitTimer(lr);
    if (patch.status) emitRoom(lr);
    const words = { start: 'started the timer', pause: 'paused the timer', extend: `added ${minutes} minutes`, reset: 'reset the timer' };
    if (by) await system(lr, `${by} ${words[action]}.`);
    return timer;
  }

  // ---- problem ----------------------------------------------------------------

  async function setProblem(lr, problem, language, by) {
    await patchRoom(lr, { problem, language });
    const starter = problem.starter?.[language] ?? '';
    lr.doc.transact(() => {
      lr.text.delete(0, lr.text.length);
      lr.text.insert(0, starter);
    }, SYSTEM);
    emitRoom(lr);
    await system(lr, `${by ? `${by} switched` : 'Switched'} to ${problem.title} in ${language === 'python' ? 'Python' : 'JavaScript'}.`);
  }

  // ---- runs -------------------------------------------------------------------

  function startRun(lr, { kind, code, language, author, role, socketId = null }) {
    const p = lr.room.problem;
    const cases = casesFor(p, kind);
    const runId = randomUUID();
    const startedAt = now();
    const pending = { runId, kind, code, language, author, role, socketId, startedAt, cases, problem: p };
    pending.expiry = setTimeout(() => failRun(lr, runId, 'No results came back in time.'), LIMITS.runReportTimeoutMs);
    lr.pendingRuns.set(runId, pending);
    io.to(lr.id).emit('run:started', { runId, kind, author, role, ts: startedAt });
    return { runId, kind, language, functionName: p.functionName[language], cases, compare: p.compare ?? 'exact' };
  }

  function failRun(lr, runId, reason) {
    const pending = lr.pendingRuns.get(runId);
    if (!pending) return;
    clearTimeout(pending.expiry);
    lr.pendingRuns.delete(runId);
    io.to(lr.id).emit('run:failed', { runId, reason });
  }

  /** Judge reported results against the stored expectations, save and broadcast. */
  async function finishRun(lr, runId, payload, socketId = null) {
    const pending = lr.pendingRuns.get(runId);
    if (!pending) throw new Error('That run is no longer open');
    if (pending.socketId !== socketId) throw new Error('That run belongs to someone else');
    clearTimeout(pending.expiry);
    lr.pendingRuns.delete(runId);

    const setupError = typeof payload?.error === 'string' ? payload.error.slice(0, 2000) : null;
    const results = judgeResults(pending.problem, pending.cases, payload?.results, setupError);

    const run = {
      id: runId,
      ts: now(),
      kind: pending.kind,
      author: pending.author,
      role: pending.role,
      language: pending.language,
      code: pending.code,
      passed: results.filter((r) => r.passed).length,
      total: results.length,
      error: setupError,
      durationMs: now() - pending.startedAt,
      results,
    };
    await store.addRun(lr.id, run);
    io.to(`${lr.id}:int`).emit('run:done', runView(run, 'interviewer'));
    io.to(lr.id).except(`${lr.id}:int`).emit('run:done', runView(run, 'candidate'));
    const what = run.kind === 'submit' ? 'submitted' : 'ran the samples';
    const hiddenTotal = results.filter((r) => r.hidden).length;
    const hiddenPassed = results.filter((r) => r.hidden && r.passed).length;
    const detail = run.kind === 'submit' ? ` (hidden: ${hiddenPassed} of ${hiddenTotal})` : '';
    await system(lr, `${run.author} ${what}: ${run.passed} of ${run.total} passed${detail}.`);
    return run;
  }

  // ---- notes and scorecard ---------------------------------------------------------

  async function addNote(lr, { text, author }) {
    const note = await store.addNote(lr.id, { ts: now(), author, text });
    io.to(`${lr.id}:int`).emit('note:added', note);
    return note;
  }

  async function deleteNote(lr, id) {
    const ok = await store.deleteNote(lr.id, id);
    if (ok) io.to(`${lr.id}:int`).emit('note:deleted', { id });
    return ok;
  }

  async function saveScorecard(lr, scorecard, by) {
    const card = { ...scorecard, updatedAt: now(), by };
    await patchRoom(lr, { scorecard: card });
    io.to(`${lr.id}:int`).emit('scorecard', card);
    return card;
  }

  // ---- end -----------------------------------------------------------------------

  async function endSession(lr, by) {
    if (lr.room.status === 'ended') return lr.room;
    const t = now();
    for (const runId of lr.pendingRuns.keys()) failRun(lr, runId, 'The session ended.');
    await saveCode(lr);
    await lr.persist;
    await patchRoom(lr, { status: 'ended', endedAt: t, startedAt: lr.room.startedAt ?? t, timer: timerFns.pause(lr.room.timer, t) });
    clearTimeout(lr.timers.warn);
    clearTimeout(lr.timers.end);
    emitTimer(lr);
    emitRoom(lr);
    await system(lr, `${by} ended the session.`);
    io.to(lr.id).emit('session:ended', { endedAt: t });
    return lr.room;
  }

  /** Wait for queued writes (tests and shutdown). */
  async function flush() {
    for (const lr of rooms.values()) {
      await lr.persist;
      await saveCode(lr);
    }
  }

  async function close() {
    for (const lr of rooms.values()) {
      clearTimeout(lr.timers.warn);
      clearTimeout(lr.timers.end);
      clearTimeout(lr.unloadTimer);
      for (const p of lr.pendingRuns.values()) clearTimeout(p.expiry);
      for (const c of lr.clients.values()) clearTimeout(c.leaveTimer);
      await saveCode(lr).catch(() => {});
      await lr.persist;
      lr.awareness.destroy();
      lr.doc.destroy();
    }
    rooms.clear();
  }

  return {
    open,
    get: (id) => rooms.get(id) ?? null,
    patchRoom,
    system,
    chat,
    emitRoom,
    emitTimer,
    addSocket,
    removeSocket,
    applyUpdate,
    applyAwareness,
    awarenessSnapshot,
    controlTimer,
    setProblem,
    startRun,
    finishRun,
    failRun,
    addNote,
    deleteNote,
    saveScorecard,
    endSession,
    saveCode,
    flush,
    close,
    SYSTEM,
  };
}
