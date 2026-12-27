// PairCode's guided demo and command palette (see Showcase.jsx for how they work).
import { useCallback, useMemo } from 'react';
import Showcase from './Showcase.jsx';
import { api } from '../lib/api.js';
import { getTheme, saveRoom, setTheme } from '../lib/storage.js';

const STEPS = [
  { to: '/', target: '.hero', title: 'One room for a coding interview', body: 'Orange is the interviewer and violet is the candidate, everywhere in the product. Next, you will sit in on an interview that is running right now.' },
  { to: '/r/demo', target: '.editor-wrap', title: 'You see the code as it is typed', body: 'The candidate here is a bot called Leo. You share one file: click in and type, and both of you see it at once.', act: () => document.querySelector('[data-view="code"]')?.click() },
  { to: '/r/demo', target: '.editor-wrap', title: 'Sketch the idea together', body: 'The whiteboard is shared too. Arrows stay attached when you move a box, which makes it handy for system design rounds.', act: () => document.querySelector('[data-view="board"]')?.click() },
  { to: '/r/demo', target: '.results-wrap', title: 'Tests run in the browser', body: 'The candidate sees the samples. Only you see what the hidden tests check and why one failed.', act: () => document.querySelector('[data-view="code"]')?.click() },
  { to: '/r/demo', target: '.pane--side', title: 'Chat, private notes and a scorecard', body: 'Each note is stamped with the session time, so you can jump back to that moment later. The candidate never sees them.' },
  { to: '/r/demo-report/report', target: '.replay', title: 'Play the interview back', body: 'The report rebuilds the code keystroke by keystroke, with every test run and note on the timeline.', act: () => document.querySelector('.transport__play')?.click() },
  { to: '/r/demo-report/report', target: '.insights', title: 'See how they worked', body: 'When they started, where they got stuck, what they rewrote and when it all passed. These are facts from the edit history, and the judgement stays yours.' },
  { to: '/', target: '#start', title: 'Set up your own', body: 'Pick a problem or write one, choose JavaScript or Python, and send the candidate a link.' },
];

const COMMANDS = [
  { label: 'Home', group: 'Page', to: '/' },
  { label: 'Watch the live interview', group: 'Demo', to: '/r/demo', keywords: 'room bot leo' },
  { label: 'Open the demo report', group: 'Demo', to: '/r/demo-report/report', keywords: 'replay insights' },
  { label: 'About the demo', group: 'Demo', to: '/demo', keywords: 'candidate interviewer key' },
  { label: 'Your sessions', group: 'Page', to: '/dashboard', keywords: 'dashboard history rooms' },
  { label: 'Switch between light and dark', group: 'Action', keywords: 'theme', run: () => setTheme(getTheme() === 'dark' ? 'light' : 'dark') },
];

export default function Guide() {
  // Sit in the interviewer's seat, using the demo's public key.
  const prepare = useCallback(async () => {
    const demo = await api('GET', '/demo').catch(() => null);
    if (demo?.enabled) for (const id of [demo.live.id, demo.finished.id]) saveRoom({ id, key: demo.key });
  }, []);
  const commands = useMemo(() => COMMANDS, []);
  return <Showcase steps={STEPS} commands={commands} onTourStart={prepare} />;
}
