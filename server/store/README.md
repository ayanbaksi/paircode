# Storage interface

All persistence in PairCode goes through one object, the **store**. The server never
touches SQL directly, so a different backend (Postgres is the next one planned) only has
to implement the methods below and be passed to `createApp({ store })`.

Rules for any implementation:

- Every method is `async` and every caller `await`s it.
- Methods take and return **plain objects** (no driver row types, no class instances).
  Binary Yjs updates go in and come out as `Uint8Array`.
- Timestamps are milliseconds since the epoch (`Date.now()`).
- `getDocUpdates` must return updates in the order they were appended. Replays depend on it.
- JSON fields (`problem`, `timer`, `scorecard`, run `results`) are stored however the
  backend likes, but come back as parsed objects.

The reference implementation is [`sqlite.js`](./sqlite.js), built on Node's built-in
`node:sqlite` (`DatabaseSync`), so there are no native modules to compile.

## Shapes

```ts
type Room = {
  id: string;                 // short public id used in links
  keyHash: string;            // SHA-256 of the interviewer key (the key itself is never stored)
  mode: 'interview' | 'practice';
  status: 'waiting' | 'live' | 'ended';
  interviewerName: string;
  candidateName: string | null;
  language: 'javascript' | 'python';
  problem: Problem;           // a full copy, so custom problems and later bank edits are safe
  timer: { durationMs: number; elapsedMs: number; startedAt: number | null };
  scorecard: Scorecard | null;
  code: string;               // latest plain-text snapshot of the editor (for lists and reports)
  isDemo: boolean;
  createdAt: number; startedAt: number | null; endedAt: number | null; updatedAt: number;
};

type DocUpdate = { seq: number; ts: number; author: string | null; data: Uint8Array };
type Message   = { id: number; ts: number; kind: 'chat' | 'system'; author: string | null; role: string | null; text: string };
type Note      = { id: number; ts: number; author: string | null; text: string };
type Run       = { id: string; ts: number; kind: 'run' | 'submit'; author: string | null; role: string | null;
                   language: string; code: string; passed: number; total: number; error: string | null;
                   durationMs: number | null; results: RunResult[] };
```

## Methods

| Method | Returns | Notes |
| --- | --- | --- |
| `createRoom(room)` | `Room` | `status` defaults to `waiting` |
| `getRoom(id)` | `Room \| null` | |
| `updateRoom(id, patch)` | `Room` | `patch` uses `Room` field names; unknown fields throw |
| `listRooms(ids)` | `Room[]` | rooms that exist among `ids`, any order |
| `deleteRoom(id)` | `boolean` | cascades to everything below |
| `appendDocUpdate(roomId, { ts, author, data })` | `number` (seq) | one Yjs update |
| `getDocUpdates(roomId)` | `DocUpdate[]` | in append order |
| `countDocUpdates(roomId)` | `number` | |
| `replaceDocUpdates(roomId, updates)` | `void` | atomic; used to compact the long-running demo room |
| `addMessage(roomId, message)` | `Message` | |
| `listMessages(roomId, { limit })` | `Message[]` | the newest `limit`, oldest first |
| `addRun(roomId, run)` | `Run` | |
| `listRuns(roomId)` | `Run[]` | oldest first |
| `addNote(roomId, { ts, author, text })` | `Note` | |
| `listNotes(roomId)` | `Note[]` | by time |
| `deleteNote(roomId, id)` | `boolean` | |
| `clearActivity(roomId)` | `void` | removes updates, messages, runs and notes; keeps the room |
| `close()` | `void` | |
