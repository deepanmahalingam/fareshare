import { isConfigured } from '../database/client.js';
import { empty, errorState, loading, toast } from '../components/ui.js';
import { load, store } from '../services/storage.js';
import { html, onActions, setHtml } from './html.js';
import { matchRoute } from './router.js';
import { closeTrip } from './trip-store.js';

const app = document.getElementById('app');
let abort = new AbortController();

/** Each page is a module exporting mount(root, params, signal); signal aborts on leaving. */
async function navigate() {
  abort.abort();
  abort = new AbortController();
  const { signal } = abort;
  document.querySelectorAll('dialog[open]').forEach((dialog) => dialog.close());
  const { load: loadPage, params } = matchRoute(location.hash);
  if (!params.id) closeTrip();
  // A new root per page drops all listeners of the previous one.
  const root = document.createElement('div');
  root.className = 'page';
  setHtml(root, loading());
  app.replaceChildren(root);
  window.scrollTo(0, 0);
  try {
    const page = await loadPage();
    if (!signal.aborted) await page.mount(root, params, signal);
  } catch (error) {
    if (signal.aborted) return;
    if (!error.code) console.error(error);
    setHtml(root, html`<main class="content">${errorState(error.code ? error : { message: 'The page could not be loaded. Check your connection.' })}</main>`);
    onActions(root, { retry: navigate }, signal);
  }
}

if (isConfigured) {
  window.addEventListener('hashchange', navigate);
  window.addEventListener('offline', () => toast('You’re offline. Changes can’t be saved until you reconnect.'));
  navigate();
} else {
  setHtml(app, html`<main class="content">${empty('Setup needed', 'Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY, then build again. The README explains where to find them.')}</main>`);
}

// A deploy replaces the page files, so a tab opened earlier can ask for one that
// is gone. Reload to get the new version, at most once a minute.
window.addEventListener('vite:preloadError', () => {
  if (Date.now() - Number(load('reloaded') ?? 0) < 60_000) return;
  store('reloaded', String(Date.now()));
  location.reload();
});

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
