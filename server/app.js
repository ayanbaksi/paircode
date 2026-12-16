// HTTP API, static client and Socket.IO wiring.
import express from 'express';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { createHub, roomView } from './hub.js';
import { attachSockets } from './sockets.js';
import { hashKey, keyMatches, newKey, newRoomId, ROOM_ID_PATTERN } from './keys.js';
import { createLimiter } from './ratelimit.js';
import { getProblem, listProblems, problemView } from './problems/index.js';
import { cleanDuration, cleanLanguage, cleanName, resolveProblem, ValidationError } from './validate.js';
import { averageScore, buildReport, reportMarkdown } from './report.js';
import { createTimer } from '../shared/timer.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const CLIENT_DIST = path.resolve(here, '../client/dist');

/**
 * @param {object} options
 * @param {object} options.store         A store (see server/store/README.md)
 * @param {object} [options.demo]        { liveId, finishedId, key } when DEMO=1
 * @param {object} [options.limits]      Rate-limit overrides (tests)
 */
export function createApp({ store, demo = null, limits = {}, now = Date.now, idleUnloadMs } = {}) {
  const app = express();
  const httpServer = createServer(app);
  const io = new Server(httpServer, { maxHttpBufferSize: 1e6, serveClient: false });
  const hub = createHub({ store, io, now, idleUnloadMs });
  attachSockets({ io, hub, store, now, limits });

  const createLimit = createLimiter(limits.create ?? { windowMs: 10 * 60_000, max: 30 });
  const ipOf = (req) => req.headers['x-forwarded-for']?.split(',')[0].trim() || req.socket.remoteAddress;

  app.disable('x-powered-by');
  app.set('trust proxy', true);
  app.use(express.json({ limit: '200kb' }));
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'no-referrer');
    next();
  });

  const api = express.Router();

  api.get('/health', (_req, res) => res.json({ ok: true, store: store.kind ?? 'custom', uptime: Math.round(process.uptime()) }));

  api.get('/problems', (_req, res) => res.json({ problems: listProblems() }));

  api.get('/problems/:id', (req, res) => {
    const p = getProblem(req.params.id);
    if (!p) return res.status(404).json({ error: 'No such problem' });
    res.json({ problem: problemView(p, 'candidate') });
  });

  api.post('/rooms', async (req, res) => {
    if (!createLimit.take(ipOf(req))) return res.status(429).json({ error: 'Too many rooms from this network. Try again in a few minutes.' });
    const body = req.body ?? {};
    const mode = body.mode === 'practice' ? 'practice' : 'interview';
    const interviewerName = cleanName(body.interviewerName ?? (mode === 'practice' ? body.name : undefined), mode === 'practice' ? 'Your name' : 'Interviewer name');
    const language = cleanLanguage(body.language ?? 'javascript');
    const durationMs = cleanDuration(body.durationMinutes ?? 45);
    const problem = resolveProblem(body);
    const key = newKey();
    let id = newRoomId();
    while (await store.getRoom(id)) id = newRoomId();
    await store.createRoom({ id, keyHash: hashKey(key), mode, status: 'waiting', interviewerName, language, problem, timer: createTimer(durationMs) });
    res.status(201).json({ id, key, mode, links: { interviewer: `/r/${id}#key=${key}`, candidate: `/r/${id}` } });
  });

  // Dashboard: summaries for the rooms whose keys this browser holds.
  api.post('/rooms/summary', async (req, res) => {
    const list = Array.isArray(req.body?.rooms) ? req.body.rooms.slice(0, 100) : null;
    if (!list) throw new ValidationError('Send { rooms: [{ id, key }] }');
    const ids = list.map((r) => r?.id).filter((id) => typeof id === 'string' && ROOM_ID_PATTERN.test(id));
    const found = new Map((await store.listRooms(ids)).map((r) => [r.id, r]));
    const runsCache = new Map();
    const out = [];
    for (const item of list) {
      const room = found.get(item?.id);
      if (!room) {
        out.push({ id: item?.id, error: 'not_found' });
        continue;
      }
      if (!keyMatches(item.key, room.keyHash)) {
        out.push({ id: room.id, error: 'forbidden' });
        continue;
      }
      const runs = runsCache.get(room.id) ?? (await store.listRuns(room.id));
      const best = runs.filter((r) => r.kind === 'submit').reduce((b, r) => (!b || r.passed / r.total > b.passed / b.total ? r : b), null);
      out.push({
        id: room.id,
        mode: room.mode,
        status: room.status,
        title: room.problem.title,
        difficulty: room.problem.difficulty,
        language: room.language,
        interviewerName: room.interviewerName,
        candidateName: room.candidateName,
        createdAt: room.createdAt,
        startedAt: room.startedAt,
        endedAt: room.endedAt,
        score: averageScore(room.scorecard),
        recommendation: room.scorecard?.recommendation ?? null,
        runs: runs.length,
        bestSubmit: best ? { passed: best.passed, total: best.total } : null,
        isDemo: room.isDemo,
      });
    }
    res.json({ rooms: out });
  });

  const loadRoom = async (req, res) => {
    const { id } = req.params;
    if (!ROOM_ID_PATTERN.test(id)) {
      res.status(404).json({ error: 'No such room' });
      return null;
    }
    const lr = (await store.getRoom(id)) && (await hub.open(id));
    if (!lr) {
      res.status(404).json({ error: 'No such room' });
      return null;
    }
    return lr;
  };

  api.get('/rooms/:id', async (req, res) => {
    const lr = await loadRoom(req, res);
    if (!lr) return;
    const role = keyMatches(req.get('x-room-key'), lr.room.keyHash) ? 'interviewer' : 'candidate';
    const { problem, ...rest } = roomView(lr.room, role);
    res.json({ room: { ...rest, problemTitle: problem.title, difficulty: problem.difficulty }, role });
  });

  const reportFor = async (req, res) => {
    const lr = await loadRoom(req, res);
    if (!lr) return null;
    if (!keyMatches(req.get('x-room-key') ?? req.query.key, lr.room.keyHash)) {
      res.status(403).json({ error: 'The report needs the interviewer key for this room.' });
      return null;
    }
    await hub.flush();
    return buildReport(store, lr.room);
  };

  api.get('/rooms/:id/report', async (req, res) => {
    const report = await reportFor(req, res);
    if (report) res.json(report);
  });

  api.get('/rooms/:id/report.md', async (req, res) => {
    const report = await reportFor(req, res);
    if (!report) return;
    const slug = report.room.problem.title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    res.type('text/markdown; charset=utf-8');
    res.set('Content-Disposition', `attachment; filename="paircode-${slug}-${report.room.id}.md"`);
    res.send(reportMarkdown(report));
  });

  api.get('/demo', (_req, res) => {
    if (!demo) return res.json({ enabled: false });
    res.json({
      enabled: true,
      key: demo.key,
      live: { id: demo.liveId, candidate: `/r/${demo.liveId}`, interviewer: `/r/${demo.liveId}#key=${demo.key}` },
      finished: { id: demo.finishedId, report: `/r/${demo.finishedId}/report#key=${demo.key}` },
    });
  });

  api.use((_req, res) => res.status(404).json({ error: 'Not found' }));

  // Express 5 passes rejected promises from async handlers here.
  api.use((err, _req, res, _next) => {
    if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Body must be JSON' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Body is too large' });
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on the server' });
  });

  app.use('/api', api);

  if (existsSync(CLIENT_DIST)) {
    app.use(
      express.static(CLIENT_DIST, {
        index: false,
        setHeaders: (res, file) => res.set('Cache-Control', file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache'),
      }),
    );
    app.get('/{*splat}', (_req, res) => res.set('Cache-Control', 'no-cache').sendFile(path.join(CLIENT_DIST, 'index.html')));
  }

  const close = async () => {
    await hub.close();
    httpServer.closeAllConnections?.();
    await new Promise((resolve) => io.close(() => resolve()));
  };

  return { app, httpServer, io, hub, close };
}
