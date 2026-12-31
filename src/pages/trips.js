import { html, onActions, setHtml } from '../app/html.js';
import { go } from '../app/router.js';
import { icon } from '../components/icons.js';
import { empty, errorState, loading, openSheet, toast } from '../components/ui.js';
import * as api from '../database/api.js';
import { currentSession } from '../services/auth.js';
import { tokenFromLink } from '../services/share.js';
import { formatRange } from '../utils/format.js';
import { formatMoney } from '../utils/money.js';

function net(t) {
  if (!t.my_net) return html`<span class="muted">Settled</span>`;
  return t.my_net > 0 ? html`<span class="positive">You get ${formatMoney(t.my_net, t.currency)}</span>`
    : html`<span class="negative">You owe ${formatMoney(-t.my_net, t.currency)}</span>`;
}
// Invite links always open in the browser, so the Home Screen app needs a way to paste one.
function pasteLink() {
  const { dialog, close } = openSheet('Join with a link', html`<form novalidate><label class="field"><span>Paste the invite link</span>
    <input name="link" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://…"></label><button class="button primary wide" type="submit">Continue</button></form>`);
  const form = dialog.querySelector('form');
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const token = tokenFromLink(form.elements.link.value);
    if (!token) { toast('That doesn’t look like an invite link', 'error'); return; }
    close();
    go(`join/${token}`);
  });
}

const card = (closures) => (t) => html`<li><a class="card trip-card" href="#/trip/${t.id}"><span class="item-main"><strong>${t.name}</strong>
  <small>${[t.destination, formatRange(t.start_date, t.end_date)].filter(Boolean).join(' · ')}</small>
  <small>${t.member_count} ${t.member_count === 1 ? 'person' : 'people'}</small>
  ${closures[t.id] && html`<small class="pill">Vote open: ${closures[t.id]} this trip</small>`}</span>
  <span class="item-end"><strong>${formatMoney(t.total, t.currency)}</strong><small>${net(t)}</small></span></a></li>`;

export async function mount(root, _params, signal) {
  document.title = 'FareShare';
  setHtml(root, html`<header class="top"><h1>My trips</h1><a class="icon-button" href="#/settings" aria-label="Settings">${icon('gear')}</a></header>
    <main class="content" id="trips">${loading()}</main>`);
  const list = root.querySelector('#trips');

  async function show() {
    try {
      const [trips, open] = (await currentSession()) ? await Promise.all([api.myTrips(), api.openClosures()]) : [[], []];
      const row = card(Object.fromEntries(open.map((c) => [c.trip_id, c.action])));
      if (signal.aborted) return;
      const active = trips.filter((t) => !t.archived_at);
      const archived = trips.filter((t) => t.archived_at);
      const create = html`<div class="actions"><a class="button primary" href="#/new">${icon('plus')}New trip</a><button class="button" type="button" data-action="paste-link">Join with a link</button></div>`;
      setHtml(list, trips.length ? html`${create}<ul class="stack">${active.map(row)}</ul>
        ${archived.length > 0 && html`<details><summary>Archived (${archived.length})</summary><ul class="stack">${archived.map(row)}</ul></details>`}`
        : empty('Plan a trip, split the bill', 'Create a trip and share one link. Friends join with just a name, with no account needed.', create));
    } catch (error) {
      if (!signal.aborted) setHtml(list, errorState(error));
    }
  }
  onActions(root, { retry: show, 'paste-link': pasteLink }, signal);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) show(); }, { signal });
  await show();
}
