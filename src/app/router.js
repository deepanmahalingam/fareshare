// Hash routes work on GitHub Pages without server rewrites, and keep the
// invitation token out of every HTTP request.
const trip = () => import('../pages/trip.js');
const ROUTES = [
  ['', () => import('../pages/trips.js')],
  ['new', () => import('../pages/trip-form.js')],
  ['settings', () => import('../pages/settings.js')],
  ['join/:token', () => import('../pages/join.js')],
  ['trip/:id', trip],
  ['trip/:id/edit', () => import('../pages/trip-form.js')],
  ['trip/:id/report', () => import('../pages/report.js')],
  ['trip/:id/:tab', trip],
];

export function matchRoute(hash) {
  const parts = hash.replace(/^#?\/?/, '').split(/[/?]/).filter(Boolean);
  for (const [pattern, load] of ROUTES) {
    const keys = pattern.split('/').filter(Boolean);
    if (keys.length !== parts.length) continue;
    const params = {};
    if (keys.every((k, i) => (k[0] === ':' ? (params[k.slice(1)] = parts[i]) : k === parts[i]))) return { load, params };
  }
  return { load: ROUTES[0][1], params: {} };
}
export const go = (path) => { location.hash = `#/${path}`; };
