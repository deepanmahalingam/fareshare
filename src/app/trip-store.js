// Holds the open trip. Every number on screen comes from one trip_overview
// request, which the database computes from the raw records each time.
import { describeChanges, newIds } from '../utils/changes.js';
import * as api from '../database/api.js';
import { watchTrip } from '../services/realtime.js';

const POLL_MS = 45_000; // only while the live connection is down
let current = null;

export function openTrip(id) {
  if (current?.id === id) return current;
  closeTrip();
  current = createStore(id);
  return current;
}

export function closeTrip() {
  current?.close();
  current = null;
}

function createStore(id) {
  const listeners = new Set();
  const abort = new AbortController();
  const { signal } = abort;
  let running = null;
  let again = false;
  let timer = 0;

  const store = {
    id, data: null, deleted: false, news: [], fresh: [], error: null, status: 'connecting', refreshing: false,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    /** Loads now. Calls made during a load share one follow-up load. */
    refresh() {
      if (running) {
        again = true;
        return running;
      }
      running = load().finally(() => { running = null; });
      return running;
    },
    close() {
      abort.abort();
      clearTimeout(timer);
      clearInterval(poll);
      stopWatching();
      listeners.clear();
    },
  };
  const emit = (dataChanged) => { if (!signal.aborted) listeners.forEach((fn) => fn(dataChanged)); };

  async function load() {
    store.refreshing = true;
    emit(false);
    do {
      again = false;
      try {
        const next = await api.tripOverview(id);
        if (store.data) {
          store.news.push(...describeChanges(store.data, next));
          store.fresh.push(...newIds(store.data, next));
        }
        store.data = next;
        store.error = null;
      } catch (error) {
        store.error = error;
        if (error.code === 'NOT_FOUND') { // removed or deleted
          store.deleted ||= store.data?.closure?.action === 'delete';
          store.data = null;
        }
      }
    } while (again && !signal.aborted);
    store.refreshing = false;
    emit(true);
    store.news = [];
    store.fresh = [];
  }

  // A burst of changes becomes one request.
  const soon = () => {
    clearTimeout(timer);
    timer = setTimeout(() => store.refresh(), 250);
  };
  const stopWatching = watchTrip(id, {
    onChange(revision) {
      if (revision === null || revision > (store.data?.revision ?? 0)) soon();
    },
    onStatus(status) {
      store.status = status;
      emit(false);
    },
  });
  const poll = setInterval(() => {
    if (store.status !== 'live' && !document.hidden && navigator.onLine) store.refresh();
  }, POLL_MS);
  window.addEventListener('online', soon, { signal });
  window.addEventListener('offline', () => { store.status = 'connecting'; emit(false); }, { signal });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) soon(); }, { signal });

  store.refresh();
  return store;
}
