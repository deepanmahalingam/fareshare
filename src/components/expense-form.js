import { html } from '../app/html.js';
import * as api from '../database/api.js';
import { CATEGORIES, localDateTime } from '../utils/format.js';
import { currencyDigits, currencySymbol, formatMoney, parseAmount, toDecimal } from '../utils/money.js';
import { parsePercent, remainingToAssign, splitByPercent, splitEqually } from '../utils/split.js';
import { icon } from './icons.js';
import { busy, openSheet, options, toast } from './ui.js';

/** Add form, or edit form when an expense is given. Title, amount, Save is enough. */
export function openExpenseForm(store, expense = null) {
  const { trip, members, me } = store.data;
  const { currency } = trip;
  // Someone removed since then stays selectable on an expense they are part of.
  const people = members.filter((m) => !m.removed || expense?.paid_by === m.id || expense?.splits.some((s) => s.member_id === m.id));
  const old = new Map(expense?.splits.map((s) => [s.member_id, s]));
  // One id per opened form: sending it again after a lost reply cannot duplicate.
  const id = expense?.id ?? crypto.randomUUID();

  const { dialog, close } = openSheet(expense ? 'Edit expense' : 'Add expense', html`
    <form class="expense-form" novalidate>
      <label class="amount-field"><span class="sr-only">Amount</span><span class="amount-symbol">${currencySymbol(currency)}</span>
        <input name="amount" inputmode="${currencyDigits(currency) ? 'decimal' : 'numeric'}" autocomplete="off" placeholder="0" value="${expense ? toDecimal(expense.amount_minor, currency) : ''}"></label>
      <label class="field"><span>What was it for?</span><input name="title" maxlength="100" autocomplete="off" placeholder="Lunch, cab, tickets…" value="${expense?.title}"></label>
      <fieldset class="chips"><legend>Category</legend>${Object.entries(CATEGORIES).map(([key, label]) => html`<label class="chip">
        <input type="radio" name="category" value="${key}" ${key === (expense?.category ?? 'food') ? html`checked` : ''}><span>${icon(key)}${label}</span></label>`)}</fieldset>
      <div class="row"><label class="field"><span>Paid by</span><select name="payer">${options(people.map((m) => [m.id, m.id === me ? `${m.name} (you)` : m.name]), expense?.paid_by ?? me)}</select></label>
        <label class="field"><span>When</span><input type="datetime-local" name="when" value="${localDateTime(expense ? new Date(expense.expense_at) : new Date())}"></label></div>
      <fieldset class="segmented"><legend>Split</legend>${[['equal', 'Equally'], ['custom', 'By amount'], ['percent', 'By %']].map(([value, label]) => html`<label>
        <input type="radio" name="method" value="${value}" ${value === (expense?.split_method ?? 'equal') ? html`checked` : ''}><span>${label}</span></label>`)}</fieldset>
      <div class="split-list">${people.map((m) => {
        const split = old.get(m.id);
        return html`<div class="split-row" data-member="${m.id}">
          <label><input type="checkbox" ${!expense || split ? html`checked` : ''}><span>${m.name}${m.removed && ' (removed)'}</span></label>
          <span class="split-share"></span>
          <input class="split-custom" inputmode="decimal" autocomplete="off" placeholder="0" aria-label="${`${m.name}: amount`}" value="${split && expense.split_method === 'custom' ? toDecimal(split.share_minor, currency) : ''}">
          <input class="split-percent" inputmode="decimal" autocomplete="off" placeholder="0" aria-label="${`${m.name}: percent`}" value="${split?.percent_bp != null ? String(split.percent_bp / 100) : ''}"></div>`;
      })}</div>
      <p class="split-status" role="status"></p>
      <label class="field"><span>Notes (optional)</span><textarea name="description" maxlength="500" rows="2">${expense?.description}</textarea></label>
      <button class="button primary wide" type="submit">${expense ? 'Save changes' : 'Add expense'}</button>
    </form>`);
  const form = dialog.querySelector('form');
  const { elements } = form;

  /** Reads the form: either { problem } or a complete, exact split. */
  function read() {
    const amount = parseAmount(elements.amount.value, currency);
    const method = elements.method.value;
    const rows = [...form.querySelectorAll('.split-row')].map((row) => ({
      row, id: row.dataset.member, on: row.querySelector('[type=checkbox]').checked,
      custom: row.querySelector('.split-custom').value.trim(), percent: row.querySelector('.split-percent').value.trim(),
    }));
    const result = { amount, method, rows, splits: null, problem: null };
    if (!amount) {
      result.problem = elements.amount.value.trim() ? 'Enter a valid amount' : 'Enter the amount';
      return result;
    }
    if (method === 'equal') {
      const ids = rows.filter((r) => r.on).map((r) => r.id);
      if (!ids.length) result.problem = 'Select at least one person';
      else result.splits = splitEqually(amount, ids).map((s) => ({ member_id: s.id, share_minor: s.share }));
    } else if (method === 'custom') {
      const shares = rows.filter((r) => r.custom).map((r) => ({ member_id: r.id, share_minor: parseAmount(r.custom, currency) }));
      if (shares.some((s) => s.share_minor === null)) result.problem = 'One of the shares is not a valid amount';
      else {
        const left = remainingToAssign(amount, shares.map((s) => s.share_minor));
        if (left) result.problem = `${formatMoney(Math.abs(left), currency)} ${left > 0 ? 'left to assign' : 'too much assigned'}`;
        else result.splits = shares.filter((s) => s.share_minor > 0);
      }
    } else {
      const shares = rows.filter((r) => r.percent).map((r) => ({ id: r.id, bp: parsePercent(r.percent) }));
      if (shares.some((s) => s.bp === null)) result.problem = 'Percentages can have up to two decimals';
      else {
        const used = shares.filter((s) => s.bp > 0);
        const split = splitByPercent(amount, used);
        if (split) result.splits = split.map((s, i) => ({ member_id: s.id, share_minor: s.share, percent_bp: used[i].bp }));
        else {
          const left = 10000 - shares.reduce((sum, s) => sum + s.bp, 0);
          result.problem = `${Math.abs(left) / 100}% ${left > 0 ? 'left to assign' : 'too much assigned'}`;
        }
      }
    }
    return result;
  }

  function update() {
    const state = read();
    form.dataset.method = state.method;
    const share = new Map(state.splits?.map((s) => [s.member_id, s.share_minor]));
    for (const { row, id: member } of state.rows) {
      row.querySelector('.split-share').textContent = share.has(member) ? formatMoney(share.get(member), currency) : '';
    }
    const status = form.querySelector('.split-status');
    status.textContent = state.amount ? (state.problem ?? `Split between ${state.splits.length} ${state.splits.length === 1 ? 'person' : 'people'}`) : '';
    status.classList.toggle('warn', Boolean(state.amount && state.problem));
  }
  form.addEventListener('input', update);
  update();
  if (!expense) elements.amount.focus();

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const state = read();
    const title = elements.title.value.trim();
    const when = new Date(elements.when.value);
    const problem = state.problem ?? (title ? null : 'Add a short title') ?? (Number.isNaN(when.getTime()) ? 'Choose a date and time' : null);
    if (problem) {
      toast(problem, 'error');
      if (!state.amount) elements.amount.focus();
      else if (!title) elements.title.focus();
      return;
    }
    // Keep the stored seconds if the time was not touched.
    const at = expense && elements.when.value === localDateTime(new Date(expense.expense_at)) ? expense.expense_at : when.toISOString();
    const args = {
      p_id: id, p_trip: trip.id, p_title: title, p_description: elements.description.value.trim(), p_amount_minor: state.amount,
      p_category: elements.category.value, p_paid_by: elements.payer.value, p_expense_at: at, p_split_method: state.method, p_splits: state.splits,
      p_expected_version: expense?.version ?? null,
    };
    busy(form.querySelector('[type=submit]'), async () => {
      const saved = await api.saveExpense(args);
      // An earlier attempt had been stored but its reply was lost, and the form
      // was changed before retrying: apply those changes as an edit.
      if (!expense && !matches(saved, args)) await api.saveExpense({ ...args, p_expected_version: saved.version });
      close();
      toast(expense ? 'Expense updated' : 'Expense added', 'success');
      await store.refresh();
    });
  });
}

export function matches(saved, args) {
  const splits = (list) => JSON.stringify(list.map((s) => [s.member_id, s.share_minor, s.percent_bp ?? null]).sort());
  return saved.title === args.p_title && saved.description === args.p_description && saved.amount_minor === args.p_amount_minor
    && saved.category === args.p_category && saved.paid_by === args.p_paid_by && saved.split_method === args.p_split_method
    && new Date(saved.expense_at).getTime() === new Date(args.p_expense_at).getTime() && splits(saved.splits) === splits(args.p_splits);
}
