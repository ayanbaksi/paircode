# PairCode

**Live mock-interview and pair-programming rooms.** The interviewer and the candidate edit one file with both cursors on screen, run the tests in the browser, talk in the side chat and watch the same clock. Only the interviewer sees the hidden tests, the reference solution, private notes and the scorecard. When the session ends there is a report that replays how the code was written, keystroke by keystroke, next to every test run and note.

Built for practising coding interviews with a friend, running real ones without a paid platform, and pairing on a small problem.

_Live demo link goes here after deploy._

On the demo server a bot candidate called Leo is always solving a problem in `/r/demo`, and a finished interview waits at `/r/demo-report/report`. The interviewer key for both is `demo`.

| Interviewer, mid-session | Candidate, same moment |
| --- | --- |
| ![Interviewer view with the candidate's cursor, hidden test results and chat](docs/screenshots/interviewer-room.png) | ![Candidate view: samples, hidden tests as pass or fail only](docs/screenshots/candidate-view.png) |

![Report with the replay slider, test runs and notes on one timeline](docs/screenshots/report-replay.png)

## What it does

**In the room**
- **One shared editor.** CodeMirror 6 kept in sync with Yjs, a CRDT, so both people can type at once without locks or lost edits. The other person's cursor and selection show with their name and seat colour (amber for the interviewer, violet for the candidate), and presence shows who is online, away or typing.
- **Tests that run where the code is.** JavaScript runs in a Web Worker with a hard time limit per test, so an infinite loop is killed instead of freezing the tab. `console.log` output is captured per test. Python runs on Pyodide in a worker, loaded only when a room uses Python. **Run** checks the sample tests; **Submit** also runs the hidden ones. Results appear live for both people.
- **Roles enforced by the server.** The interviewer link carries a secret key. Only that key can see hidden test inputs and expected answers, the reference solution, notes and scorecard, or change the problem, control the timer and end the session. Candidates see hidden tests as pass or fail only.
- **Chat** with timestamps, system messages for joins, runs and timer changes, and an unread badge.
- **A shared countdown.** Start, pause and add five minutes. Clients sync against server time, so both screens agree; the clock turns orange at five minutes left and the chat says when time is up.
- **Interviewer panel.** Private notes stamped with the session time, and a scorecard for problem solving, code quality, communication and testing (1 to 4, each level described) with a hire recommendation and summary. It saves as you click.
- **Keyboard first.** Ctrl/Cmd+Enter runs, Ctrl/Cmd+Shift+Enter submits.

**Problems**
- **Ten original problems** across easy, medium and hard, each with a Markdown statement, starter code in JavaScript and Python, sample and hidden tests, and a reference solution in both languages that the test suite checks against every test.
- **Custom problems.** Write your own in the room: title, statement, function name, parameters, sample and hidden tests as `args => expected`. Starters are generated for both languages.

**After the session**
- **Report** (interviewer key only): problem, duration, scorecard, every test run with what failed, notes, the full chat, and a replay slider that rebuilds the code at any moment from the stored edits. Ticks on the slider mark test runs and notes; clicking a note's time jumps the replay there. **Export Markdown** downloads the whole thing.
- **Your sessions.** A dashboard of rooms this browser holds a key for, with status, best submit and score. Keys stay in `localStorage`; there are no accounts.
- **Practice alone.** The same room with nobody watching: pick a problem, write it, submit, and get the replay.

**Whiteboard, insights and a guided demo**
- **Shared whiteboard** next to the code: boxes, data stores, freehand, text, and arrows that stay attached when you move a shape. It lives in the same Yjs document as the code, so both people draw at once and the report replays it ([`shared/board.js`](shared/board.js)).
- **How the session went.** The report charts what was written and deleted over time with the test runs on the same axis, and picks out when the candidate started, the longest pause, large pasted blocks and when everything passed ([`shared/insights.js`](shared/insights.js)). It states facts and gives no score.
- **Guided demo.** On a demo server, open `/?tour=1` to walk through a live interview from the interviewer's seat. <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>K</kbd> jumps anywhere.

## Screens

| Test results with console output | Private notes |
| --- | --- |
| ![A failing sample shows the call, expected and actual values and console output](docs/screenshots/test-results.png) | ![Notes stamped with session time](docs/screenshots/notes.png) |

| Scorecard | Your sessions |
| --- | --- |
| ![Scorecard with rubric levels and recommendation](docs/screenshots/scorecard.png) | ![Dashboard of past sessions](docs/screenshots/dashboard.png) |

| Candidate on a phone | Light theme | Start page |
| --- | --- | --- |
| ![Phone layout with a tab bar](docs/screenshots/mobile-candidate.png) | ![Light theme](docs/screenshots/light-theme.png) | ![Start page](docs/screenshots/home.png) |

| Route | Who it is for |
| --- | --- |
| `/` | What PairCode is, start an interview, practise alone, the problem bank |
| `/r/:id` | The candidate's link: asks for a name, then opens the room |
| `/r/:id#key=…` | The interviewer's link. The key sits after `#`, so it never reaches server logs, and is remembered in the browser |
| `/r/:id/report` | The report (interviewer key) |
| `/dashboard` | Sessions this browser holds keys for |
| `/demo` | Ways into the demo rooms |

## How it works

```mermaid
flowchart LR
  I[Interviewer browser] <-- "Socket.IO: Yjs updates, awareness, chat, runs" --> S
  C[Candidate browser] <-- "Socket.IO: Yjs updates, awareness, chat, runs" --> S
  S[Node.js + Express + Socket.IO<br/>one Y.Doc per room] -- "async store interface" --> D[(SQLite by default<br/>or PostgreSQL)]
  I -. "Web Worker" .-> W1[JS / Pyodide runner]
  C -. "Web Worker" .-> W2[JS / Pyodide runner]
```

- **Yjs in one paragraph.** Each browser holds a Yjs document with one shared text. A keystroke becomes a small binary update that describes the insert or delete relative to neighbouring characters, not to a line and column. Updates can arrive in any order and every copy still ends at the same text, which is what lets two people type on the same line at once. The server is a relay with its own copy: it applies each update to a server-side `Y.Doc`, stores the update with a timestamp and forwards it. On (re)connect the client sends only what the server is missing, computed from the server's state vector, so edits made offline are merged rather than overwritten.
- **Cursors are awareness, not document state.** Cursor positions, names, colours and typing status travel through the Yjs awareness protocol and are cleared when someone leaves. Positions are relative, so they stay on the right character while the other person types above them.
- **Replay is the stored updates, applied in order.** The report rebuilds the document by replaying the timestamped updates into a fresh `Y.Doc`, one frame per update. Nothing extra is recorded for the replay; it falls out of how the editor already syncs.
- **The server judges.** When someone presses Run, the server sends the browser the test arguments (hidden tests without their expected answers). The browser runs them and returns raw outputs; the server compares them with the expected values, stores the run and broadcasts it, with hidden details stripped for candidates.
- **Keys.** Interviewer keys are random 144-bit secrets, stored only as SHA-256 hashes and compared in constant time. Room creation, chat and runs are rate-limited; every input is validated and size-capped.
- **Storage behind an interface.** All persistence goes through an async store that returns plain objects: `server/store/sqlite.js` (Node's built-in `node:sqlite`, no native modules to compile) or `server/store/postgres.js` (node-postgres). [`server/store/README.md`](server/store/README.md) documents the methods; `server/store/index.js` picks one from the environment. See [Storage](#storage).

### Where code runs, honestly

Code runs **in the browser of whoever presses Run**, inside a Web Worker. The worker has no DOM, and the runner removes `fetch`, `XMLHttpRequest`, `WebSocket` and similar globals before the solution loads, kills the worker after a time limit and caps output. That keeps a practice session safe from accidental infinite loops and noisy logs. **It is not a security boundary.** The person running the code is running their own code in their own browser; a determined user can change what their browser reports. This is fine for practice and for interviews between people who trust each other's screens, and it is why the roadmap moves judging to a server-side sandbox for anything that needs to be tamper-proof.

Python needs Pyodide (about 10 MB) from `cdn.jsdelivr.net` the first time a Python room runs code. Where that CDN is blocked, Python rooms show "Python runtime couldn't load" and JavaScript keeps working. Point `VITE_PYODIDE_URL` at a self-hosted copy to avoid the CDN.

## Stack

Node.js 22, Express 5, Socket.IO 4, Yjs with `y-protocols`, SQLite (`node:sqlite`) or PostgreSQL (`pg`), React 19, React Router 7, CodeMirror 6 with `y-codemirror.next`, Vite, Pyodide in the browser. Fonts are Bricolage Grotesque and JetBrains Mono, bundled with Fontsource. Tests use Node's built-in test runner with real HTTP and Socket.IO clients.

## Run it locally

```bash
npm install
npm run build
DEMO=1 npm start        # http://localhost:3000, bot candidate at /r/demo (key "demo")
```

For development with hot reload, run `npm run dev:server` and `npm run dev:client` in two terminals (or `npm run dev` for both) and open http://localhost:5173.

| Variable | Default | What it does |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `DATABASE_URL` | unset | PostgreSQL connection string. When set, PairCode stores everything in Postgres instead of SQLite. Set it in your host's environment settings, never in the repo |
| `PGSSLMODE` | unset | `require` turns on TLS when the URL has no `sslmode` (see [Storage](#storage)) |
| `DATABASE_FILE` | `data/paircode.db` | SQLite file when `DATABASE_URL` is unset (`:memory:` for a throwaway run) |
| `DEMO` | off | `1` seeds a finished interview with replay, notes and scorecard, and a live room where a bot candidate types, chats and runs tests |
| `DEMO_SPEED` | `1` | Speeds up the bot candidate (`2` is twice as fast) |
| `VITE_PYODIDE_URL` | jsDelivr Pyodide 0.27.7 | Build-time: where the browser loads Pyodide from |

## Storage

PairCode picks its database once, at startup, and logs which one (`Storage: SQLite` or `Storage: PostgreSQL`; the connection string is never logged):

- **SQLite (default).** With `DATABASE_URL` unset, everything goes to the file at `DATABASE_FILE`. Nothing to install; this is what local development and `npm test` use.
- **PostgreSQL.** Set `DATABASE_URL` to a connection string such as `postgres://user:password@host:5432/dbname?sslmode=require`. On start the server creates its tables if they are missing and applies any pending numbered migrations (recorded in a `schema_migrations` table, under a lock, so two instances starting at once are safe). Yjs edits are stored as `bytea` with an identity column that fixes their replay order; ids and sequence numbers come from identity columns and multi-step changes run in transactions, so concurrent requests never share or skip one.

**A free Postgres.** [Neon](https://neon.tech), [Supabase](https://supabase.com) and [Render Postgres](https://render.com/docs/postgresql) all have free tiers. Create the database in their dashboard (you need your own account), copy its connection string and paste it as `DATABASE_URL` in your host's environment settings (on Render: the service's **Environment** tab; `render.yaml` already declares the variable without a value). Never commit it to the repo or bake it into an image. Rooms then survive restarts, even on Render's free web service, which has no disk.

**SSL.** Hosted Postgres requires TLS. Keep `sslmode=require` in the URL (Neon and Supabase include it) or set `PGSSLMODE=require`. PairCode then connects over TLS without verifying the certificate chain (`rejectUnauthorized: false`), because Node has no CA bundle for these providers by default; use `sslmode=verify-full` to verify against Node's trusted CAs instead. Without `sslmode` (or with `disable`) it connects in plain TCP, which suits a local or CI database.

Run one instance either way: each room's live document lives in that process's memory.

## Tests

```bash
npm test
```

73 tests in eight files, on SQLite. The Python checks run when `python3` is installed and are skipped otherwise.

To run the same store, API, socket and demo tests on PostgreSQL as well, point `PG_TEST_URL` at a server where the user may create databases. Each test file creates its own randomly named `paircode_test_…` databases and drops them when it finishes:

```bash
docker run --rm -d --name paircode-pg -e POSTGRES_PASSWORD=postgres -p 5432:5432 postgres:16
PG_TEST_URL=postgres://postgres:postgres@localhost:5432/postgres npm test   # 118 tests, both engines
docker stop paircode-pg
```

CI runs both engines against a `postgres:16` service.

- `store.test.js` covers the store interface on every engine: rooms as plain objects, patching with unknown fields rejected, doc updates kept in order as `Uint8Array`, messages, runs, notes, and (SQLite) data surviving a reopen.
- `postgres.test.js` checks SSL options and engine selection always, and with `PG_TEST_URL`: migrations applied once even when run twice or by five instances at once, data surviving a reopen, rows identical to the SQLite store's, binary updates byte for byte, key hashes, and 20 parallel appends, inserts, room creations, patches and compactions that must not collide or interleave.
- `api.test.js` runs the HTTP API (on every engine): input validation, the key returned once and stored only as a hash, custom problems, reports and Markdown export behind the key, the dashboard summary, 404s and the rate limit.
- `socket.test.js` runs real Socket.IO clients (on every engine): roles decided by the key, candidates blocked from interviewer actions, two clients typing at the same time converging, a late joiner getting the whole document, an offline client sending only the missing edits, cursors relayed and cleared, the server-synced timer, chat with rate limits, server-side judging with hidden details withheld, problem changes, private notes and scorecard, ending a session, and join or leave posted once per person.
- `problems.test.js` checks the bank (ten problems, all difficulties, unique ids), that candidates never receive hidden tests or solutions, that every reference solution passes every test in JavaScript and Python, that starters compile but fail, and that the Python harness reports errors with line numbers.
- `replay.test.js` rebuilds documents from timestamped updates, including two people editing at once, and checks that the demo replay passes through the buggy versions to the correct answer.
- `shared.test.js` covers the timer, value encoding and comparison, and the JavaScript harness.
- `demo.test.js` (on every engine) checks the seeded report and that the bot types with a visible cursor and runs tests.

## Deploy

The repo includes a `render.yaml` blueprint for Render's free web service, which supports WebSockets. Create a Blueprint from this repo and it builds with `npm ci --include=dev && npm run build`, starts with `npm start` and runs the demo. The free instance sleeps when idle and has no persistent disk, so with SQLite rooms reset on restart; the demo reseeds itself. To keep rooms, set `DATABASE_URL` in the service's Environment settings to a free Postgres (see [Storage](#storage)), or attach a disk and point `DATABASE_FILE` at it.

A `Dockerfile` is included for any container host. It builds the client in one stage and runs as a non-root user with a health check on `/api/health`:

```bash
docker build -t paircode .
docker run -p 3000:3000 -v paircode-data:/data -e DEMO=1 paircode
# or on PostgreSQL, with the URL passed at run time (never built into the image):
docker run -p 3000:3000 -e DEMO=1 -e DATABASE_URL paircode
```

Run a single instance: each room's live document lives in that process's memory.

## Roadmap

- A Redis adapter for Socket.IO to run more than one instance
- More languages (Java, C++, Go) through a server-side sandbox, which would also make judging tamper-proof
- A built-in video and audio call next to the editor
- Shareable read-only replays for a candidate to review their own session

## License

MIT, by Ayan Baksi. Source at [github.com/ayanbaksi/paircode](https://github.com/ayanbaksi/paircode).
