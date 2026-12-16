import { io as connect } from 'socket.io-client';
import { createSqliteStore } from '../server/store/sqlite.js';
import { createApp } from '../server/app.js';

const generous = { windowMs: 60_000, max: 10_000 };

/** Start a real server on a random port, on an in-memory SQLite store or the given engine's own database. */
export async function startServer({ limits = {}, demo = null, engine = null } = {}) {
  const store = engine ? await engine.open({ own: true }) : createSqliteStore(':memory:');
  const created = createApp({
    store,
    demo,
    idleUnloadMs: 50,
    limits: { create: generous, chat: generous, runs: generous, notes: generous, joins: generous, ...limits },
  });
  await new Promise((resolve) => created.httpServer.listen(0, resolve));
  const base = `http://localhost:${created.httpServer.address().port}`;
  const api = async (method, path, { body, key } = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', ...(key ? { 'x-room-key': key } : {}) },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const text = await res.text();
    let parsed = text;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {}
    return { status: res.status, body: parsed, headers: res.headers };
  };
  const sockets = [];
  const client = () => {
    const s = connect(base, { transports: ['websocket'], forceNew: true, reconnection: false });
    sockets.push(s);
    return s;
  };
  const stop = async () => {
    for (const s of sockets) s.close();
    await created.close();
    await store.close();
  };
  return { ...created, store, base, api, client, stop };
}

export const emit = (socket, event, payload) => new Promise((resolve) => socket.emit(event, payload, resolve));

export const once = (socket, event, filter = () => true, timeoutMs = 3000) =>
  new Promise((resolve, reject) => {
    const t = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`timed out waiting for ${event}`));
    }, timeoutMs);
    const handler = (payload) => {
      if (!filter(payload)) return;
      clearTimeout(t);
      socket.off(event, handler);
      resolve(payload);
    };
    socket.on(event, handler);
  });

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Poll until `check()` is truthy. */
export async function waitFor(check, timeoutMs = 3000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const v = await check();
    if (v) return v;
    await sleep(15);
  }
  throw new Error('waitFor timed out');
}

export async function createRoom(api, overrides = {}) {
  const res = await api('POST', '/api/rooms', { body: { interviewerName: 'Maya', problemId: 'quiet-streak', language: 'javascript', durationMinutes: 30, ...overrides } });
  if (res.status !== 201) throw new Error(`createRoom failed: ${JSON.stringify(res.body)}`);
  return res.body;
}
