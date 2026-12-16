import { useEffect, useState, useSyncExternalStore } from 'react';
import { RoomClient } from './roomClient.js';

const EMPTY = { subscribe: () => () => {}, getState: () => null };

/** Create a RoomClient for the lifetime of the component and subscribe to its state. */
export function useRoom({ roomId, key, name, clientId, enabled = true }) {
  const [client, setClient] = useState(null);
  useEffect(() => {
    if (!enabled) return undefined;
    const c = new RoomClient({ roomId, key, name, clientId });
    setClient(c);
    c.connect();
    return () => c.destroy();
  }, [roomId, key, name, clientId, enabled]);
  const source = client ?? EMPTY;
  const state = useSyncExternalStore(source.subscribe, source.getState);
  return { client, state };
}

/** Re-render every `ms` milliseconds (for clocks). */
export function useTick(ms = 1000, active = true) {
  const [, setN] = useState(0);
  useEffect(() => {
    if (!active) return undefined;
    const t = setInterval(() => setN((n) => n + 1), ms);
    return () => clearInterval(t);
  }, [ms, active]);
}

/** 'wide' (3 columns), 'medium' (2 columns) or 'narrow' (one pane with tabs). */
export function useLayout() {
  const get = () => (window.innerWidth >= 1180 ? 'wide' : window.innerWidth >= 780 ? 'medium' : 'narrow');
  const [layout, setLayout] = useState(get);
  useEffect(() => {
    const on = () => setLayout(get());
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return layout;
}
