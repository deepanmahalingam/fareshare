import { html } from '../app/html.js';
import * as api from '../database/api.js';
import { CATEGORIES, formatDateTime, formatDay } from '../utils/format.js';
import { formatMoney } from '../utils/money.js';
import { openExpenseForm } from './expense-form.js';
import { icon } from './icons.js';
import { busy, confirmSheet, openSheet, toast } from './ui.js';

const names = (data) => Object.fromEntries(data.members.map((m) => [m.id, m.id === data.me ? 'You' : m.name]));

export function expenseRow(e, data) {
  const name = names(data);
  const mine = e.splits.find((s) => s.member_id === data.me)?.share_minor ?? 0;
  return html`<li><button class="item" type="button" data-action="open-expense" data-id="${e.id}">
    <span class="tile ${e.category}">${icon(e.category)}</span>
    <span class="item-main"><strong>${e.title}</strong><small>${name[e.paid_by]} paid · ${formatDay(e.expense_at)}</small></span>
    <span class="item-end"><strong>${formatMoney(e.amount_minor, e.currency)}</strong><small>${mine ? `Your share ${formatMoney(mine, e.currency)}` : 'Not included'}</small></span></button></li>`;
}

export function openExpenseDetails(store, expense) {
  const { data } = store;
  const name = names(data);
  const canEdit = !data.trip.archived_at && (data.is_creator || expense.created_by === data.me);
  const { close } = openSheet(expense.title, html`
    <p class="big-amount">${formatMoney(expense.amount_minor, expense.currency)}</p>
    <dl class="facts"><div><dt>Paid by</dt><dd>${name[expense.paid_by]}</dd></div><div><dt>Category</dt><dd>${CATEGORIES[expense.category]}</dd></div>
      <div><dt>When</dt><dd>${formatDateTime(expense.expense_at)}</dd></div>
      <div><dt>Added by</dt><dd>${name[expense.created_by]}, ${formatDateTime(expense.created_at)}</dd></div>
      ${expense.version > 1 && html`<div><dt>Last edited</dt><dd>${formatDateTime(expense.updated_at)}</dd></div>`}</dl>
    ${expense.description && html`<p class="prose">${expense.description}</p>`}
    <h3>${{ equal: 'Split equally', custom: 'Split by amount', percent: 'Split by percentage' }[expense.split_method]}</h3>
    <ul class="lines">${expense.splits.map((s) => html`<li><span>${name[s.member_id]}${s.percent_bp != null && ` (${s.percent_bp / 100}%)`}</span>
      <strong>${formatMoney(s.share_minor, expense.currency)}</strong></li>`)}</ul>
    ${canEdit ? html`<div class="actions"><button class="button danger" data-action="delete">Delete</button><button class="button primary" data-action="edit">Edit</button></div>`
      : html`<p class="hint">${data.trip.archived_at ? 'This trip is archived.' : `Only ${name[expense.created_by]} or the trip creator can change this.`}</p>`}`,
  { actions: {
    edit() { close(); openExpenseForm(store, expense); },
    async delete(button) {
      if (!(await confirmSheet({ title: 'Delete expense?', text: `“${expense.title}” will be deleted for everyone and balances will be recalculated. This can’t be undone.`, confirm: 'Delete', danger: true }))) return;
      busy(button, async () => {
        await api.deleteExpense(expense.id);
        close();
        toast('Expense deleted', 'success');
        await store.refresh();
      });
    },
  } });
}

/** Opens the current version, which may be newer than the row that was tapped. */
export async function openExpenseById(store, button) {
  await busy(button, async () => {
    const [expense] = await api.listExpenses(store.id, { p_id: button.dataset.id });
    if (!expense) {
      toast('This expense was deleted.');
      await store.refresh();
    } else openExpenseDetails(store, expense);
  });
}
