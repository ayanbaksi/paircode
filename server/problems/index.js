// The problem bank, plus helpers that build the views each role is allowed to see.
import { quietStreak, returningVisitor, shelfCodes } from './easy.js';
import { rateLimiter, signalTowers, studioBookings, ticketBundles, warehousePath } from './medium.js';
import { buildOrder, closestWord } from './hard.js';

export const LANGUAGES = ['javascript', 'python'];
export const DIFFICULTIES = ['easy', 'medium', 'hard'];

const withIds = (p) => ({
  compare: 'exact',
  ...p,
  samples: p.samples.map((c, i) => ({ id: `s${i + 1}`, ...c })),
  hidden: p.hidden.map((c, i) => ({ id: `h${i + 1}`, ...c })),
});

export const PROBLEMS = [quietStreak, returningVisitor, shelfCodes, studioBookings, signalTowers, rateLimiter, ticketBundles, warehousePath, buildOrder, closestWord].map(withIds);

const byId = new Map(PROBLEMS.map((p) => [p.id, p]));

/** A deep copy of a bank problem, ready to store on a room. */
export function getProblem(id) {
  const p = byId.get(id);
  return p ? structuredClone(p) : null;
}

/** Short listing for pickers. */
export const listProblems = () =>
  PROBLEMS.map(({ id, title, difficulty, tags, summary, minutes, samples, hidden }) => ({ id, title, difficulty, tags, summary, minutes, samples: samples.length, hidden: hidden.length }));

/**
 * The problem as a role may see it. Candidates get the statement, starters and sample
 * tests; hidden tests are only counted. Interviewers also get hidden tests and the
 * reference solution.
 */
export function problemView(problem, role) {
  if (!problem) return null;
  const base = {
    id: problem.id,
    title: problem.title,
    difficulty: problem.difficulty,
    tags: problem.tags ?? [],
    summary: problem.summary ?? '',
    custom: Boolean(problem.custom),
    statement: problem.statement,
    functionName: problem.functionName,
    starter: problem.starter,
    compare: problem.compare ?? 'exact',
    samples: problem.samples,
    hiddenCount: problem.hidden.length,
  };
  if (role !== 'interviewer') return base;
  return { ...base, hidden: problem.hidden, solution: problem.solution ?? null };
}
