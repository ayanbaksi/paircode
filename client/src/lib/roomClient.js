// The browser side of a room: one Socket.IO connection, the shared Yjs document and
// awareness (cursors, presence), plus all room state as an immutable snapshot that React
// reads with useSyncExternalStore.
import { io } from 'socket.io-client';
import * as Y from 'yjs';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness';
import { TEXT_FIELD } from '../../../shared/replay.js';
import { runCode } from '../runner/index.js';

const SEAT = {
  interviewer: ['#ff9147', '#ffb35c', '#ff7a6b'],
  candidate: ['#a394ff', '#6fb8ff', '#d68bff'],
};

function colorFor(role, seed) {
  const list = SEAT[role] ?? SEAT.candidate;
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return list[h % list.length];
}

const toBytes = (data) => (data instanceof Uint8Array ? data : new Uint8Array(data));

export class RoomClient {
  constructor({ roomId, key, name, clientId }) {
    this.roomId = roomId;
    this.key = key;
    this.name = name;
    this.clientId = clientId;
    this.doc = new Y.Doc();
    this.text = this.doc.getText(TEXT_FIELD);
    this.awareness = new Awareness(this.doc);
    this.awareness.setLocalState(null);
    this.joined = false;
    this.everJoined = false;
    this.listeners = new Set();
    this.typingTimer = null;
    this.state = {
      connection: 'connecting', // connecting | live | reconnecting | error
      error: null,
      role: null,
      name,
      room: null,
      synced: false,
      messages: [],
      runs: [],
      notes: [],
      scorecard: null,
      clockOffset: 0,
      remoteRun: null, // { runId, author, kind } while someone else's run is in flight
      localRun: null, // { kind, status } while this browser runs tests
      presence: [],
      notice: null,
    };

    this.socket = io({ autoConnect: false, transports: ['websocket', 'polling'], tryAllTransports: true, reconnectionDelayMax: 4000 });
    this.bind();
  }

  // ---- store protocol ---------------------------------------------------------
  subscribe = (fn) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getState = () => this.state;
  set(patch) {
    this.state = { ...this.state, ...(typeof patch === 'function' ? patch(this.state) : patch) };
    for (const fn of this.listeners) fn();
  }

  now() {
    return Date.now() + this.state.clockOffset;
  }

  // ---- wiring -----------------------------------------------------------------
  bind() {
    const s = this.socket;
    s.on('connect', () => this.join());
    s.on('disconnect', () => {
      this.joined = false;
      const others = [...this.awareness.getStates().keys()].filter((id) => id !== this.doc.clientID);
      removeAwarenessStates(this.awareness, others, 'disconnect');
      if (this.state.connection !== 'error') this.set({ connection: this.everJoined ? 'reconnecting' : 'connecting' });
    });
    s.on('connect_error', () => {
      if (this.state.connection !== 'error') this.set({ connection: this.everJoined ? 'reconnecting' : 'connecting' });
    });

    s.on('y:update', (u) => Y.applyUpdate(this.doc, toBytes(u), 'server'));
    s.on('y:awareness', (u) => applyAwarenessUpdate(this.awareness, toBytes(u), 'server'));
    s.on('room', (room) => this.set({ room }));
    s.on('timer', ({ timer, serverNow }) => this.set((st) => ({ room: st.room && { ...st.room, timer }, clockOffset: serverNow - Date.now() })));
    s.on('chat', (msg) => this.set((st) => ({ messages: [...st.messages, msg].slice(-500) })));
    s.on('run:started', (r) => r.author !== this.state.name || !this.state.localRun ? this.set({ remoteRun: r }) : null);
    s.on('run:done', (run) =>
      this.set((st) => ({ runs: [...st.runs, run].slice(-50), remoteRun: st.remoteRun?.runId === run.id ? null : st.remoteRun })),
    );
    s.on('run:failed', ({ runId, reason }) =>
      this.set((st) => ({ remoteRun: st.remoteRun?.runId === runId ? null : st.remoteRun, notice: { text: `Test run stopped: ${reason}`, at: Date.now() } })),
    );
    s.on('note:added', (note) => this.set((st) => ({ notes: [...st.notes.filter((n) => n.id !== note.id), note].sort((a, b) => a.ts - b.ts) })));
    s.on('note:deleted', ({ id }) => this.set((st) => ({ notes: st.notes.filter((n) => n.id !== id) })));
    s.on('scorecard', (scorecard) => this.set({ scorecard }));
    s.on('session:ended', () => this.set((st) => ({ room: st.room && { ...st.room, status: 'ended' } })));
    s.on('notice', ({ text }) => this.set({ notice: { text, at: Date.now() } }));

    this.doc.on('update', (update, origin) => {
      if (origin === 'server') return;
      if (this.joined) this.socket.emit('y:update', update);
      this.markTyping();
    });

    this.awareness.on('update', ({ added, updated, removed }, origin) => {
      if (origin === 'local' && this.joined) this.socket.emit('y:awareness', encodeAwarenessUpdate(this.awareness, [...added, ...updated, ...removed]));
      this.refreshPresence();
    });

    this.onVisibility = () => this.setLocal({ status: document.hidden ? 'away' : 'online' });
    document.addEventListener('visibilitychange', this.onVisibility);
    this.onUnload = () => this.awareness.setLocalState(null);
    window.addEventListener('pagehide', this.onUnload);
  }

  connect() {
    this.socket.connect();
  }

  join() {
    this.socket.emit('room:join', { roomId: this.roomId, key: this.key ?? undefined, name: this.name || undefined, clientId: this.clientId }, (res) => {
      if (!res || res.error) {
        this.set({ connection: 'error', error: res?.error ?? 'Could not join the room' });
        this.socket.disconnect();
        return;
      }
      Y.applyUpdate(this.doc, toBytes(res.doc), 'server');
      // Send anything typed while offline: the server tells us what it already has.
      const missing = Y.encodeStateAsUpdate(this.doc, toBytes(res.stateVector));
      this.joined = true;
      if (missing.length > 2) this.socket.emit('y:update', missing);
      applyAwarenessUpdate(this.awareness, toBytes(res.awareness), 'server');
      const user = { name: res.name, role: res.role, color: colorFor(res.role, this.clientId) };
      user.colorLight = `${user.color}33`;
      const previous = this.awareness.getLocalState() ?? {};
      this.awareness.setLocalState({ ...previous, user, status: document.hidden ? 'away' : 'online', typing: false });
      this.everJoined = true;
      this.set({
        connection: 'live',
        error: null,
        role: res.role,
        name: res.name,
        room: res.room,
        synced: true,
        messages: res.messages,
        runs: res.runs,
        notes: res.notes,
        scorecard: res.scorecard,
        clockOffset: res.serverNow - Date.now(),
      });
    });
  }

  destroy() {
    document.removeEventListener('visibilitychange', this.onVisibility);
    window.removeEventListener('pagehide', this.onUnload);
    clearTimeout(this.typingTimer);
    this.awareness.setLocalState(null);
    this.socket.close();
    this.awareness.destroy();
    this.doc.destroy();
    this.listeners.clear();
  }

  // ---- presence ---------------------------------------------------------------
  setLocal(fields) {
    const current = this.awareness.getLocalState();
    if (current) this.awareness.setLocalState({ ...current, ...fields });
  }

  markTyping() {
    const st = this.awareness.getLocalState();
    if (!st) return;
    if (!st.typing) this.setLocal({ typing: true });
    clearTimeout(this.typingTimer);
    this.typingTimer = setTimeout(() => this.setLocal({ typing: false }), 1500);
  }

  refreshPresence() {
    const people = [];
    for (const [id, st] of this.awareness.getStates()) {
      if (!st?.user) continue;
      people.push({ id, self: id === this.doc.clientID, name: st.user.name, role: st.user.role, color: st.user.color, status: st.typing ? 'typing' : st.status ?? 'online' });
    }
    people.sort((a, b) => (a.role === b.role ? Number(b.self) - Number(a.self) : a.role === 'interviewer' ? -1 : 1));
    this.set({ presence: people });
  }

  // ---- actions ----------------------------------------------------------------
  call(event, payload = {}) {
    return new Promise((resolve, reject) => {
      if (!this.socket.connected) return reject(new Error('You are offline. Wait for the connection to come back.'));
      this.socket.timeout(15_000).emit(event, payload, (err, res) => {
        if (err) return reject(new Error('The server did not answer in time.'));
        if (res?.error) return reject(new Error(res.error));
        resolve(res);
      });
    });
  }

  clearNotice() {
    this.set({ notice: null });
  }

  sendChat(text) {
    return this.call('chat:send', { text });
  }

  async runTests(kind) {
    if (this.state.localRun || !this.state.room) return;
    const code = this.text.toString();
    this.set({ localRun: { kind, status: 'Starting…' } });
    try {
      const ticket = await this.call('run:start', { kind, code, language: this.state.room.language });
      this.set({ localRun: { kind, status: kind === 'submit' ? 'Running all tests…' : 'Running the samples…' } });
      const outcome = await runCode({
        language: ticket.language,
        code,
        functionName: ticket.functionName,
        cases: ticket.cases,
        onStatus: (text) => text && this.set({ localRun: { kind, status: text } }),
      });
      await this.call('run:result', { runId: ticket.runId, results: outcome.results, error: outcome.error });
    } catch (err) {
      this.set({ notice: { text: err.message, at: Date.now() } });
    } finally {
      this.set({ localRun: null });
    }
  }

  timer(action, minutes) {
    return this.call('timer:control', { action, minutes });
  }
  setProblem(payload) {
    return this.call('problem:set', payload);
  }
  addNote(text) {
    return this.call('note:add', { text });
  }
  deleteNote(id) {
    return this.call('note:delete', { id });
  }
  saveScorecard(card) {
    return this.call('scorecard:save', card);
  }
  endSession() {
    return this.call('session:end');
  }
}
