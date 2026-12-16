// Socket.IO protocol. Every handler checks the caller's role on the server; the client
// hiding a button is only a convenience.
import * as Y from 'yjs';
import { keyMatches, ROOM_ID_PATTERN } from './keys.js';
import { createLimiter } from './ratelimit.js';
import { roomView, runView } from './hub.js';
import { cleanCode, cleanLanguage, cleanName, cleanScorecard, cleanText, resolveProblem, ValidationError } from './validate.js';

const MAX_UPDATE_BYTES = 256 * 1024;

const toBytes = (data) => {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  return null;
};

export function attachSockets({ io, hub, store, now = Date.now, limits = {} }) {
  const chatLimit = createLimiter(limits.chat ?? { windowMs: 10_000, max: 8 });
  const runLimit = createLimiter(limits.runs ?? { windowMs: 60_000, max: 12 });
  const noteLimit = createLimiter(limits.notes ?? { windowMs: 60_000, max: 40 });
  const joinLimit = createLimiter(limits.joins ?? { windowMs: 60_000, max: 60 });

  io.on('connection', (socket) => {
    const ip = socket.handshake.headers['x-forwarded-for']?.split(',')[0].trim() || socket.handshake.address;

    /** Wrap a handler: validates the room, checks the role, turns errors into { error }. */
    const on = (event, { role, live = true } = {}, handler) => {
      socket.on(event, async (payload, ack) => {
        const reply = typeof ack === 'function' ? ack : () => {};
        try {
          let lr = null;
          if (live) {
            lr = socket.data.roomId ? hub.get(socket.data.roomId) : null;
            if (!lr) return reply({ error: 'Join a room first' });
            if (role === 'interviewer' && socket.data.role !== 'interviewer') return reply({ error: 'Only the interviewer can do that' });
          }
          const result = await handler(payload ?? {}, lr);
          reply(result ?? { ok: true });
        } catch (err) {
          if (!(err instanceof ValidationError)) console.error(`socket ${event} failed:`, err);
          reply({ error: err instanceof ValidationError || err.expose ? err.message : err.message || 'Something went wrong' });
        }
      });
    };

    on('room:join', { live: false }, async ({ roomId, key, name, clientId }) => {
      if (!joinLimit.take(ip)) return { error: 'Too many joins from this network. Wait a minute and try again.' };
      if (typeof roomId !== 'string' || !ROOM_ID_PATTERN.test(roomId)) return { error: 'not_found' };
      if (socket.data.roomId) return { error: 'This connection is already in a room' };
      const lr = await hub.open(roomId);
      if (!lr) return { error: 'not_found' };
      const role = keyMatches(key, lr.room.keyHash) ? 'interviewer' : 'candidate';
      const cleanId = typeof clientId === 'string' && /^[\w-]{6,64}$/.test(clientId) ? clientId : socket.id;
      socket.data = { roomId, role, name: cleanName(name ?? (role === 'interviewer' ? lr.room.interviewerName : ''), 'Your name'), clientId: cleanId, awarenessIds: new Set() };
      socket.join(roomId);
      if (role === 'interviewer') socket.join(`${roomId}:int`);
      await hub.addSocket(lr, socket);
      const [messages, runs, notes] = await Promise.all([
        store.listMessages(roomId, { limit: 300 }),
        store.listRuns(roomId),
        role === 'interviewer' ? store.listNotes(roomId) : Promise.resolve([]),
      ]);
      return {
        role,
        name: socket.data.name,
        room: roomView(lr.room, role),
        doc: Y.encodeStateAsUpdate(lr.doc),
        stateVector: Y.encodeStateVector(lr.doc),
        awareness: hub.awarenessSnapshot(lr),
        messages,
        runs: runs.slice(-30).map((r) => runView(r, role)),
        notes,
        scorecard: role === 'interviewer' ? lr.room.scorecard : null,
        serverNow: now(),
      };
    });

    socket.on('y:update', (data) => {
      const lr = socket.data.roomId && hub.get(socket.data.roomId);
      const bytes = toBytes(data);
      if (!lr || !bytes || bytes.length > MAX_UPDATE_BYTES) return;
      if (lr.room.status === 'ended') return socket.emit('notice', { text: 'The session has ended, so the code is read-only.' });
      try {
        hub.applyUpdate(lr, bytes, socket);
      } catch (err) {
        console.error('bad Yjs update', err.message);
      }
    });

    socket.on('y:awareness', (data) => {
      const lr = socket.data.roomId && hub.get(socket.data.roomId);
      const bytes = toBytes(data);
      if (!lr || !bytes || bytes.length > 16 * 1024) return;
      try {
        hub.applyAwareness(lr, bytes, socket);
      } catch (err) {
        console.error('bad awareness update', err.message);
      }
    });

    on('chat:send', {}, async ({ text }, lr) => {
      if (!chatLimit.take(socket.id)) return { error: 'Slow down a little: too many messages at once.' };
      const clean = cleanText(text, { field: 'Message', min: 1, max: 1000, multiline: true });
      await hub.chat(lr, { author: socket.data.name, role: socket.data.role, text: clean });
    });

    on('run:start', {}, async ({ kind, code, language }, lr) => {
      if (lr.room.status === 'ended') return { error: 'The session has ended.' };
      if (kind !== 'run' && kind !== 'submit') return { error: 'Unknown run kind' };
      if (!runLimit.take(socket.id)) return { error: 'Too many runs in a minute. Wait a moment and try again.' };
      const lang = cleanLanguage(language ?? lr.room.language);
      if (lang !== lr.room.language) return { error: 'The room switched language. Run again.' };
      return hub.startRun(lr, { kind, code: cleanCode(code), language: lang, author: socket.data.name, role: socket.data.role, socketId: socket.id });
    });

    on('run:result', {}, async ({ runId, results, error }, lr) => {
      if (typeof runId !== 'string') return { error: 'Missing run id' };
      const run = await hub.finishRun(lr, runId, { results, error }, socket.id);
      return { ok: true, passed: run.passed, total: run.total };
    });

    on('timer:control', { role: 'interviewer' }, async ({ action, minutes }, lr) => {
      if (lr.room.status === 'ended') return { error: 'The session has ended.' };
      if (!['start', 'pause', 'extend', 'reset'].includes(action)) return { error: 'Unknown timer action' };
      const m = Number(minutes ?? 5);
      if (action === 'extend' && (!Number.isInteger(m) || m < 1 || m > 60)) return { error: 'Extend by 1 to 60 minutes' };
      const timer = await hub.controlTimer(lr, action, { minutes: m, by: socket.data.name });
      return { timer, serverNow: now() };
    });

    on('problem:set', { role: 'interviewer' }, async ({ problemId, customProblem, language }, lr) => {
      if (lr.room.status === 'ended') return { error: 'The session has ended.' };
      if (lr.room.isDemo) return { error: 'The demo room keeps its problem. Start your own room to try this.' };
      const problem = resolveProblem({ problemId, customProblem });
      await hub.setProblem(lr, problem, cleanLanguage(language ?? lr.room.language), socket.data.name);
    });

    on('note:add', { role: 'interviewer' }, async ({ text }, lr) => {
      if (!noteLimit.take(socket.id)) return { error: 'Too many notes at once.' };
      const note = await hub.addNote(lr, { text: cleanText(text, { field: 'Note', min: 1, max: 2000, multiline: true }), author: socket.data.name });
      return { note };
    });

    on('note:delete', { role: 'interviewer' }, async ({ id }, lr) => {
      if (!Number.isInteger(id)) return { error: 'Missing note id' };
      return { ok: await hub.deleteNote(lr, id) };
    });

    on('scorecard:save', { role: 'interviewer' }, async (input, lr) => {
      const scorecard = await hub.saveScorecard(lr, cleanScorecard(input), socket.data.name);
      return { scorecard };
    });

    on('session:end', { role: 'interviewer' }, async (_payload, lr) => {
      if (lr.room.isDemo && lr.room.status !== 'ended') return { error: 'The live demo room keeps running. The finished demo shows a report.' };
      const room = await hub.endSession(lr, socket.data.name);
      return { endedAt: room.endedAt };
    });

    socket.on('disconnect', () => {
      const lr = socket.data.roomId && hub.get(socket.data.roomId);
      if (lr) hub.removeSocket(lr, socket);
    });
  });
}
