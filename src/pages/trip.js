// The trip shell: header, tabs and the Add button. Tabs are { view, actions?, update?, mount? };
// by default a tab is redrawn whenever the trip data changes.
import { html, onActions, setHtml } from '../app/html.js';
import { openTrip } from '../app/trip-store.js';
import { icon } from '../components/icons.js';
import { countUp, highlight } from '../components/motion.js';
import { empty, errorState, loading, toast } from '../components/ui.js';
import { currentSession } from '../services/auth.js';
import { formatMoney } from '../utils/money.js';

const TABS = {
  home: ['Home', 'home', () => import('./dashboard.js')],
  expenses: ['Expenses', 'list', () => import('./expenses.js')],
  balances: ['Balances', 'scale', () => import('./balances.js')],
  settlements: ['Settle', 'swap', () => import('./settlements.js')],
  manage: ['Trip', 'sliders', () => import('./manage.js')],
};

export async function mount(root, { id, tab: requested = 'home' }, signal) {
  const tab = TABS[requested] ? requested : 'home';
  const unavailable = () => html`<main class="content">${empty('Trip unavailable', 'It may have been deleted, or this browser is not part of it. If you changed phones, ask the trip creator for help.', html`<a class="button" href="#/">Go to my trips</a>`)}</main>`;
  if (!(await currentSession())) { setHtml(root, unavailable()); return; }
  const page = await TABS[tab][2]();
  if (signal.aborted) return;
  const store = openTrip(id);

  setHtml(root, html`<header class="top"><a class="icon-button" href="#/" aria-label="My trips">${icon('back')}</a>
      <div class="trip-title"><h1></h1><small class="sync" role="status"></small></div>
      <button class="icon-button" type="button" data-action="refresh" aria-label="Refresh">${icon('refresh')}</button></header>
    <main class="content" id="tab">${loading()}</main>
    <button class="fab" type="button" data-action="add-expense" hidden>${icon('plus')}<span>Add expense</span></button>
    <nav class="tabs" aria-label="Trip">${Object.entries(TABS).map(([key, [label, name]]) => html`<a href="#/trip/${id}${key === 'home' ? '' : `/${key}`}" ${key === tab ? html`aria-current="page"` : ''}>${icon(name)}<span>${label}</span></a>`)}</nav>`);
  const main = root.querySelector('#tab');
  let mounted = false;
  let shown = 0; // the amount last on screen, so totals count from there

  function draw(dataChanged) {
    const { data, error, status } = store;
    const state = !data ? '' : data.trip.archived_at ? 'Archived' : status === 'live' ? 'Live' : navigator.onLine ? 'Reconnecting…' : 'Offline';
    const sync = root.querySelector('.sync');
    if (sync.textContent !== state) sync.textContent = state; // unchanged text is not announced again
    sync.classList.toggle('live', state === 'Live');
    root.querySelector('[data-action=refresh]').classList.toggle('spin', store.refreshing);
    if (!dataChanged) return;
    if (!data) {
      if (error?.code === 'NOT_FOUND') setHtml(root, unavailable());
      else if (error) setHtml(main, errorState(error));
      return;
    }
    root.querySelector('h1').textContent = data.trip.name;
    document.title = `${data.trip.name} · FareShare`;
    root.querySelector('.fab').hidden = Boolean(data.trip.archived_at) || !['home', 'expenses'].includes(tab);
    if (mounted && page.update) page.update(main, store);
    else {
      setHtml(main, page.view(data));
      page.mount?.(main, store, signal);
      main.classList.toggle('enter', !mounted);
      mounted = true;
      const total = main.querySelector('[data-count]');
      if (total) {
        countUp(total, shown, (n) => formatMoney(n, data.trip.currency));
        shown = Number(total.dataset.count);
      }
      highlight(main, store.fresh);
    }
    if (store.news.length) toast(store.news.length > 1 ? `${store.news[0]}, and ${store.news.length - 1} more` : store.news[0], 'news');
  }

  const unsubscribe = store.subscribe(draw);
  signal.addEventListener('abort', unsubscribe);
  const actions = page.actions?.(store, main) ?? {};
  onActions(root, {
    refresh: () => store.refresh(),
    retry: () => { setHtml(main, loading()); store.refresh(); },
    'add-expense': async () => (await import('../components/expense-form.js')).openExpenseForm(store),
    'open-expense': async (button) => (await import('../components/expense-details.js')).openExpenseById(store, button),
    'record-payment': async (button) => (await import('../components/settlement-form.js')).openSettlementForm(store,
      button.dataset.from ? { from: button.dataset.from, to: button.dataset.to, amount: Number(button.dataset.amount) } : null),
    ...actions,
  }, signal);
  draw(Boolean(store.data || store.error));
}
