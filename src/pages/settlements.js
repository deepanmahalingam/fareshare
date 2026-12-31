import { html } from '../app/html.js';
import { displayName, transferRow } from '../components/transfers.js';
import { busy, confirmSheet, toast } from '../components/ui.js';
import * as api from '../database/api.js';
import { copyText, nativeShare } from '../services/share.js';
import { formatDate } from '../utils/format.js';
import { formatMoney } from '../utils/money.js';
import { settleUp } from '../utils/settle.js';

const canReverse = (data, s) => !s.reversed_at && !data.trip.archived_at && (data.is_creator || [s.recorded_by, s.to_member].includes(data.me));

export function view(data) {
  const { trip, settlements } = data;
  const money = (n) => formatMoney(n, trip.currency);
  const plan = settleUp(data.members);
  const left = plan.reduce((sum, t) => sum + t.amount, 0);
  const paid = settlements.filter((s) => !s.reversed_at).reduce((sum, s) => sum + s.amount_minor, 0);
  const owing = data.members.filter((m) => m.net < 0).length;
  const owed = data.members.filter((m) => m.net > 0).length;

  return html`<section class="hero"><p>${left ? 'Still to settle' : 'All settled'}</p><p class="hero-amount" data-count="${left}">${money(left)}</p>
      <p>${left ? `${owing} ${owing === 1 ? 'person owes' : 'people owe'} ${owed} ${owed === 1 ? 'person' : 'people'}` : 'Nobody owes anything'}${paid > 0 && ` · ${money(paid)} already paid`}</p></section>
    <section><h2 class="section">Suggested payments</h2>${plan.length ? html`<ul class="card list">${plan.map((t) => transferRow(data, t))}</ul>` : html`<p class="card pad muted">Everyone is settled up.</p>`}
      <div class="actions"><button class="button" type="button" data-action="copy-summary">Copy summary</button><button class="button" type="button" data-action="share-summary">Share</button></div></section>
    <section><h2 class="section">Payment history${!trip.archived_at && html`<button class="link" type="button" data-action="record-payment">Record other</button>`}</h2>
      ${settlements.length ? html`<ul class="card list">${settlements.map((s) => html`<li class="transfer ${s.reversed_at && 'reversed'}" data-id="${s.id}"><span class="item-main">
        <strong>${displayName(data, s.from_member)} paid ${displayName(data, s.to_member)} ${money(s.amount_minor)}</strong>
        <small>${formatDate(s.paid_on)} · recorded by ${displayName(data, s.recorded_by)}</small>${s.note && html`<small>${s.note}</small>`}
        ${s.reversed_at && html`<small>Reversed by ${displayName(data, s.reversed_by)}, ${formatDate(s.reversed_at)}</small>`}</span>
        ${canReverse(data, s) && html`<button class="button small" type="button" data-action="reverse" data-id="${s.id}">Reverse</button>`}</li>`)}</ul>` : html`<p class="card pad muted">No payments recorded yet.</p>`}</section>`;
}

export const actions = (store) => {
  const summary = async () => (await import('../services/export.js')).settlementText(store.data);
  const copy = async () => {
    const copied = await copyText(await summary());
    toast(copied ? 'Summary copied' : 'Copying was blocked by the browser', copied ? 'success' : 'error');
  };
  return {
    'copy-summary': copy,
    async 'share-summary'() { if (!(await nativeShare({ text: await summary() }))) await copy(); },
    async reverse(button) {
      if (!(await confirmSheet({ title: 'Reverse this payment?', text: 'It will stop counting towards balances. It stays in the history, marked as reversed.', confirm: 'Reverse', danger: true }))) return;
      busy(button, async () => {
        await api.reverseSettlement(button.dataset.id);
        toast('Payment reversed', 'success');
        await store.refresh();
      });
    },
  };
};
