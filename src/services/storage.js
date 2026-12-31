// localStorage can throw (private mode, blocked storage); the app works without it.
const PREFIX = 'fareshare.';
export function load(key) {
  try { return localStorage.getItem(PREFIX + key); } catch { return null; }
}
export function store(key, value) {
  try {
    if (value == null) localStorage.removeItem(PREFIX + key);
    else localStorage.setItem(PREFIX + key, value);
  } catch { /* not persisted */ }
}
