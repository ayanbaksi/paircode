// Everything PairCode keeps in this browser.
const K = {
  theme: 'paircode:theme',
  name: 'paircode:name',
  clientId: 'paircode:client-id',
  rooms: 'paircode:rooms',
};

const read = (key, fallback) => {
  try {
    const v = localStorage.getItem(key);
    return v == null ? fallback : JSON.parse(v);
  } catch {
    return fallback;
  }
};
const write = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
};

export const getName = () => read(K.name, '');
export const setName = (name) => write(K.name, name);

/** A stable id per browser, so a refresh is not announced as a new person. */
export function getClientId() {
  let id = read(K.clientId, null);
  if (!id) {
    id = `c-${crypto.getRandomValues(new Uint32Array(2)).join('')}`.slice(0, 24);
    write(K.clientId, id);
  }
  return id;
}

/** Rooms this browser holds an interviewer key for. Newest first. */
export const listSavedRooms = () => read(K.rooms, []);

export function saveRoom(entry) {
  const rooms = listSavedRooms().filter((r) => r.id !== entry.id);
  rooms.unshift({ savedAt: Date.now(), ...entry });
  write(K.rooms, rooms.slice(0, 200));
}

export function forgetRoom(id) {
  write(
    K.rooms,
    listSavedRooms().filter((r) => r.id !== id),
  );
}

export const keyFor = (id) => listSavedRooms().find((r) => r.id === id)?.key ?? null;

/**
 * The interviewer key for a room: from the link's #key=... (then remembered), or from
 * an earlier visit.
 */
export function resolveKey(id) {
  const hash = new URLSearchParams(window.location.hash.slice(1));
  const fromHash = hash.get('key');
  if (fromHash) {
    if (!listSavedRooms().some((r) => r.id === id && r.key === fromHash)) saveRoom({ id, key: fromHash });
    return fromHash;
  }
  return keyFor(id);
}

export const getTheme = () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
export function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#f4f1fa' : '#17121f');
  window.dispatchEvent(new Event('paircode:theme'));
  try {
    localStorage.setItem(K.theme, theme);
  } catch {}
}
