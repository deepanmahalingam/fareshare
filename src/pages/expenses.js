import { html, setHtml } from '../app/html.js';
import { expenseRow } from '../components/expense-details.js';
import { highlight } from '../components/motion.js';
import { empty, errorState, loading, options } from '../components/ui.js';
import * as api from '../database/api.js';
import { addDays, CATEGORIES, parseDay } from '../utils/format.js';

const PAGE = 30;
let list; // state of the mounted tab

export function view(data) {
  return html`<div class="filters"><input type="search" name="search" placeholder="Search expenses" aria-label="Search expenses">
    <div class="row"><select name="category" aria-label="Category">${options([['', 'All categories'], ...Object.entries(CATEGORIES)], '')}</select>
      <select name="member" aria-label="Participant">${options([['', 'Everyone'], ...data.members.map((m) => [m.id, m.name])], '')}</select></div>
    <details><summary>Dates and sorting</summary><div class="row"><label class="field"><span>From</span><input type="date" name="from"></label><label class="field"><span>To</span><input type="date" name="to"></label></div>
      <label class="field"><span>Sort</span><select name="sort">${options([['newest', 'Newest first'], ['oldest', 'Oldest first']], 'newest')}</select></label></details></div>
    <div id="expense-list">${loading()}</div>`;
}

export function mount(main, store, signal) {
  const target = main.querySelector('#expense-list');
  const value = (name) => main.querySelector(`[name=${name}]`).value;
  let rows = [];
  let more = false;
  let request = 0; // only the latest request may draw
  let timer = 0;
  let fresh = [];

  const filters = () => ({
    ...(value('category') && { p_category: value('category') }), ...(value('member') && { p_member: value('member') }),
    ...(value('search').trim() && { p_search: value('search').trim() }), ...(value('from') && { p_from: parseDay(value('from')).toISOString() }),
    ...(value('to') && { p_to: addDays(parseDay(value('to')), 1).toISOString() }), p_oldest_first: value('sort') === 'oldest',
  });
  function draw() {
    const filtered = Object.keys(filters()).length > 1;
    setHtml(target, rows.length ? html`<ul class="card list">${rows.map((e) => expenseRow(e, store.data))}</ul>
      ${more && html`<button class="button wide" type="button" data-action="load-more">Load more</button>`}`
      : filtered ? empty('No matches', 'Try different filters.') : empty('No expenses yet', 'Expenses added by anyone on the trip show up here.'));
  }
  async function load(next = false) {
    const mine = ++request;
    // Reloading keeps as many rows on screen as were already loaded.
    const size = next ? PAGE : Math.min(Math.max(PAGE, rows.length), 199);
    const last = next && rows.at(-1);
    try {
      const page = await api.listExpenses(store.id, { ...filters(), p_limit: size + 1, ...(last && { p_after_at: last.expense_at, p_after_id: last.id }) });
      if (mine !== request || signal.aborted) return;
      more = page.length > size;
      rows = [...(next ? rows : []), ...page.slice(0, size)];
      draw();
      highlight(target, fresh);
      fresh = [];
    } catch (error) {
      if (mine === request && !signal.aborted) setHtml(target, errorState(error));
    }
  }
  const changed = (delay) => {
    clearTimeout(timer);
    timer = setTimeout(() => { rows = []; load(); }, delay);
  };
  main.querySelector('.filters').addEventListener('input', (event) => changed(event.target.type === 'search' ? 300 : 0), { signal });
  signal.addEventListener('abort', () => clearTimeout(timer));
  list = { load, reload(ids) { fresh = [...ids]; load(); } };
  load();
}

/** New trip data: reload the rows but leave the filters alone. */
export const update = (_main, store) => list.reload(store.fresh);
export const actions = () => ({ 'load-more': () => list.load(true), retry: () => list.load() });
