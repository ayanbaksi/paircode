export const LANGUAGE_LABEL = { javascript: 'JavaScript', python: 'Python' };
export const DIFFICULTY_LABEL = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
export const RECOMMENDATION_LABEL = { strong_no: 'Strong no hire', no: 'No hire', yes: 'Hire', strong_yes: 'Strong hire' };
export const SCORE_FIELDS = [
  { key: 'problemSolving', label: 'Problem solving', levels: ['Stuck without heavy hints', 'Reached a partial approach', 'Solid approach, minor gaps', 'Optimal and well reasoned'] },
  { key: 'codeQuality', label: 'Code quality', levels: ['Hard to follow', 'Works but messy', 'Clean and readable', 'Idiomatic, well structured'] },
  { key: 'communication', label: 'Communication', levels: ['Silent or unclear', 'Explained when asked', 'Talked through decisions', 'Clear, collaborative throughout'] },
  { key: 'testing', label: 'Testing', levels: ['No testing', 'Ran the given tests only', 'Found some edge cases', 'Tested edge cases unprompted'] },
];

const pad = (n) => String(n).padStart(2, '0');

/** "14:05" in the viewer's own clock. */
export const clockTime = (ts) => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** mm:ss since a start time. */
export function sinceStart(ts, start) {
  const s = Math.max(0, Math.floor((ts - start) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${pad(m)}:${pad(s % 60)}`;
}

export const longDate = (ts) => new Date(ts).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
export const dateTime = (ts) => new Date(ts).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function minutesLabel(ms) {
  const m = Math.round(ms / 60_000);
  if (ms < 60_000) return `${Math.max(0, Math.round(ms / 1000))} s`;
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

export function relativeAge(ts, now = Date.now()) {
  const d = Math.round((now - ts) / 60_000);
  if (d < 1) return 'just now';
  if (d < 60) return `${d} min ago`;
  const h = Math.round(d / 60);
  if (h < 24) return `${h} h ago`;
  return longDate(ts);
}
