import { html, onActions, setHtml } from '../app/html.js';
import { icon } from '../components/icons.js';
import * as api from '../database/api.js';
import { computeBalances } from '../utils/balances.js';
import { CATEGORIES, formatDate, formatDateTime, formatRange } from '../utils/format.js';
import { formatMoney } from '../utils/money.js';
import { settleUp } from '../utils/settle.js';

export async function mount(root, { id }, signal) {
  const [data, expenses] = await Promise.all([api.tripOverview(id), api.allExpenses(id)]);
  if (signal.aborted) return;
  const { trip, settlements } = data;
  // Worked out from the rows printed below, so the report always adds up.
  const members = computeBalances(data.members, expenses, settlements);
  const total = expenses.reduce((sum, e) => sum + e.amount_minor, 0);
  const name = Object.fromEntries(members.map((m) => [m.id, m.name]));
  const money = (n) => formatMoney(n, trip.currency);
  const plan = settleUp(members);
  document.title = `${trip.name} report`;
  const table = (head, rows, cls = '') => html`<div class="table-wrap"><table class="${cls}"><thead><tr>${head.map((h) => html`<th>${h}</th>`)}</tr></thead><tbody>${rows.map((r) => html`<tr>${r.map((c) => html`<td>${c}</td>`)}</tr>`)}</tbody></table></div>`;

  setHtml(root, html`<header class="top no-print"><a class="icon-button" href="#/trip/${id}/manage" aria-label="Back">${icon('back')}</a><h1>Report</h1><button class="button primary small" type="button" data-action="print">Print or save PDF</button></header>
    <main class="content report"><h1>${trip.name}</h1><p>${[trip.destination, formatRange(trip.start_date, trip.end_date)].filter(Boolean).join(' · ')}</p>${trip.description && html`<p>${trip.description}</p>`}
      <p><strong>Total: ${money(total)}</strong> across ${expenses.length} expenses</p>
      <h2>Participants</h2>${table(['Name', 'Paid', 'Share', 'Sent', 'Received', 'Balance'], members.map((m) => [m.name, money(m.paid), money(m.share), money(m.sent), money(m.received), money(m.net)]))}
      <h2>Expenses</h2>${expenses.length ? table(['Date', 'Expense', 'Category', 'Paid by', 'Amount', 'Shares'], expenses.map((e) => [formatDate(e.expense_at), e.title, CATEGORIES[e.category], name[e.paid_by], money(e.amount_minor), e.splits.map((s) => `${name[s.member_id]} ${money(s.share_minor)}`).join(', ')]), 'wide-table') : html`<p>None.</p>`}
      <h2>Settlement status</h2><p>${plan.length ? `${money(plan.reduce((sum, t) => sum + t.amount, 0))} still to settle` : 'Everyone is settled up.'}</p>
      ${plan.length > 0 && html`<h2>Recommended payments</h2>${table(['From', 'To', 'Amount'], plan.map((t) => [name[t.from], name[t.to], money(t.amount)]))}`}
      <h2>Payments recorded</h2>${settlements.length ? table(['Date', 'From', 'To', 'Amount', 'Status', 'Note'], settlements.map((s) => [formatDate(s.paid_on), name[s.from_member], name[s.to_member], money(s.amount_minor), s.reversed_at ? 'Reversed' : 'Paid', s.note])) : html`<p>None.</p>`}
      <p class="muted">Generated ${formatDateTime(new Date())}</p></main>`);
  onActions(root, { print: () => window.print() }, signal);
}
