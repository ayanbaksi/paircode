// The session report: JSON for the report page and a Markdown export.
import { fromBase64, toBase64 } from '../shared/replay.js';
import { formatCall, formatValue } from '../shared/judge.js';
import { buildFrames } from '../shared/replay.js';
import { sessionInsights } from '../shared/insights.js';
import { SCORECARD_FIELDS } from './validate.js';

export const SCORE_LABELS = {
  problemSolving: 'Problem solving',
  codeQuality: 'Code quality',
  communication: 'Communication',
  testing: 'Testing',
};
export const RECOMMENDATION_LABELS = { strong_no: 'Strong no hire', no: 'No hire', yes: 'Hire', strong_yes: 'Strong hire' };

export function averageScore(scorecard) {
  if (!scorecard) return null;
  const values = SCORECARD_FIELDS.map((f) => scorecard[f]).filter((v) => Number.isInteger(v));
  return values.length ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10 : null;
}

export async function buildReport(store, room) {
  const [updates, runs, notes, messages] = await Promise.all([
    store.getDocUpdates(room.id),
    store.listRuns(room.id),
    store.listNotes(room.id),
    store.listMessages(room.id, { limit: 5000 }),
  ]);
  const { keyHash, ...safe } = room;
  return {
    room: safe,
    score: averageScore(room.scorecard),
    updates: updates.map((u) => ({ ts: u.ts, author: u.author, data: toBase64(u.data) })),
    runs,
    notes,
    messages,
  };
}

const pad = (n) => String(n).padStart(2, '0');
const clock = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
};
const iso = (ts) => (ts ? new Date(ts).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : '');

/** A Markdown version of the report, for pasting into a hiring tool or a gist. */
export function reportMarkdown(report) {
  const { room, runs, notes, messages, score } = report;
  const p = room.problem;
  const t0 = room.startedAt ?? room.createdAt;
  const rel = (ts) => clock(ts - t0);
  const lang = room.language === 'python' ? 'python' : 'javascript';
  const fn = p.functionName[room.language];
  const out = [];
  out.push(`# ${p.title}: interview report`, '');
  out.push(`| | |`, `| --- | --- |`);
  out.push(`| Candidate | ${room.candidateName ?? 'not recorded'} |`);
  out.push(`| Interviewer | ${room.interviewerName} |`);
  out.push(`| Problem | ${p.title} (${p.difficulty}${p.custom ? ', custom' : ''}) |`);
  out.push(`| Language | ${room.language === 'python' ? 'Python' : 'JavaScript'} |`);
  out.push(`| Started | ${iso(t0)} |`);
  if (room.endedAt) out.push(`| Length | ${clock(room.endedAt - t0)} |`);
  out.push(`| Status | ${room.status} |`, '');

  out.push('## Scorecard', '');
  if (room.scorecard) {
    for (const f of SCORECARD_FIELDS) out.push(`- ${SCORE_LABELS[f]}: ${room.scorecard[f] ?? '–'} / 4`);
    out.push(`- Average: ${score ?? '–'}`);
    out.push(`- Recommendation: **${RECOMMENDATION_LABELS[room.scorecard.recommendation] ?? 'none yet'}**`);
    if (room.scorecard.summary) out.push('', room.scorecard.summary);
  } else out.push('No scorecard was filled in.');
  out.push('');

  const ins = sessionInsights({
    frames: buildFrames((report.updates ?? []).map((u) => ({ ...u, data: fromBase64(u.data) }))),
    runs,
    start: t0,
    end: Math.max(room.endedAt ?? 0, runs.at(-1)?.ts ?? 0, t0 + 60_000),
  });
  if (ins.edits) {
    const when = (ts) => (ts ? clock(ts - t0) : 'not reached');
    out.push('## How the session went', '');
    out.push(`- Started typing: ${when(ins.firstEditAt)}`, `- First test run: ${when(ins.firstRunAt)}`, `- All tests passed: ${when(ins.solvedAt)}`);
    out.push(`- Typed by: ${ins.people.map((p) => `${p.name} ${Math.round(p.share * 100)}%`).join(', ')}`);
    if (ins.longestPause) out.push(`- Longest pause: ${clock(ins.longestPause.ms)}, from ${clock(ins.longestPause.from - t0)}`);
    out.push(`- Large blocks added in one edit: ${ins.pastes.length ? ins.pastes.map((p) => `${p.chars} characters at ${clock(p.ts - t0)}`).join(', ') : 'none'}`, '');
  }

  out.push('## Final code', '', '```' + lang, (room.code || '').trimEnd(), '```', '');

  out.push('## Test runs', '');
  if (!runs.length) out.push('No tests were run.');
  for (const r of runs) {
    out.push(`- \`${rel(r.ts)}\` ${r.kind === 'submit' ? 'Submit' : 'Run'} by ${r.author}: **${r.passed}/${r.total}** passed${r.error ? ` (${r.error})` : ''}`);
    for (const x of r.results.filter((y) => !y.passed)) {
      out.push(`  - ${x.hidden ? 'Hidden' : 'Sample'} ${x.id}: \`${formatCall(fn, x.args)}\` expected \`${formatValue(x.expected, 120)}\`, got ${x.error ? `error \`${x.error}\`` : `\`${formatValue(x.output, 120)}\``}`);
    }
  }
  out.push('');

  out.push('## Notes', '');
  if (!notes.length) out.push('No notes.');
  for (const n of notes) out.push(`- \`${rel(n.ts)}\` ${n.text.replace(/\n+/g, ' ')}`);
  out.push('');

  out.push('## Chat', '');
  const chat = messages.filter((m) => m.kind === 'chat');
  if (!chat.length) out.push('No chat messages.');
  for (const m of chat) out.push(`- \`${rel(m.ts)}\` **${m.author}**: ${m.text.replace(/\n+/g, ' ')}`);
  out.push('', '---', '', 'Exported from PairCode.', '');
  return out.join('\n');
}
