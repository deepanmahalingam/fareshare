import { html } from '../app/html.js';
import { barList, bindDayChart, dayChart } from '../components/charts.js';
import { expenseRow } from '../components/expense-details.js';
import { netText, transferRow } from '../components/transfers.js';
import { empty } from '../components/ui.js';
import { CATEGORIES } from '../utils/format.js';
import { formatMoney } from '../utils/money.js';
import { settleUp } from '../utils/settle.js';

export function view(data) {
  const { trip, members } = data;
  const money = (n) => formatMoney(n, trip.currency);
  const active = members.filter((m) => !m.removed);
  const me = members.find((m) => m.id === data.me);
  const plan = settleUp(members);
  const base = `#/trip/${trip.id}`;

  const hero = html`<section class="hero"><p>Total spent</p><p class="hero-amount" data-count="${data.total}">${money(data.total)}</p>
    <p>${me.net === 0 ? 'You’re settled up' : me.net > 0 ? html`You get back <strong>${money(me.net)}</strong>` : html`You owe <strong>${money(-me.net)}</strong>`}</p></section>`;
  if (!data.expense_count) {
    return html`${hero}${empty('No expenses yet', trip.archived_at ? 'This trip is archived.' : 'Add the first one with the button below. Everyone on the trip sees it right away.',
      active.length < 2 && html`<a class="button" href="${base}/manage">Invite friends</a>`)}`;
  }
  return html`${hero}
    <section class="stats"><div class="card"><small>Participants</small><strong>${active.length}</strong></div><div class="card"><small>Expenses</small><strong>${data.expense_count}</strong></div>
      <div class="card"><small>Average per person</small><strong>${money(Math.round(data.total / active.length))}</strong></div><div class="card"><small>Top category</small><strong>${CATEGORIES[data.categories[0].category]}</strong></div></section>
    <section><h2 class="section">To settle<a href="${base}/settlements">See all</a></h2>
      ${plan.length ? html`<ul class="card list">${plan.slice(0, 3).map((t) => transferRow(data, t))}</ul>` : html`<p class="card pad muted">Everyone is settled up.</p>`}</section>
    <section><h2 class="section">Recent expenses<a href="${base}/expenses">See all</a></h2><ul class="card list">${data.recent.map((e) => expenseRow(e, data))}</ul></section>
    <section><h2 class="section">Who paid<a href="${base}/balances">Balances</a></h2><div class="card pad">${barList(members.filter((m) => !m.removed || m.paid || m.net).map((m) => ({
      label: m.id === data.me ? `${m.name} (you)` : m.name, value: m.paid, text: money(m.paid), note: html`Share ${money(m.share)} · ${netText(m.net, trip.currency)}` })))}</div></section>
    <section><h2 class="section">By category</h2><div class="card pad">${barList(data.categories.map((c) => ({ label: CATEGORIES[c.category], value: c.amount, text: money(c.amount) })))}</div></section>
    <section><h2 class="section">Daily spending</h2><div class="card pad">${dayChart(data.daily, money)}</div></section>`;
}

export function mount(main, _store, signal) {
  if (main.querySelector('.day-chart')) bindDayChart(main.querySelector('.day-chart'), signal);
}
