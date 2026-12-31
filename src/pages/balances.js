import { html } from '../app/html.js';
import { netText } from '../components/transfers.js';
import { avatar } from '../components/ui.js';
import { formatMoney } from '../utils/money.js';

export function view({ trip, members, me }) {
  const money = (n) => formatMoney(n, trip.currency);
  const row = (m) => html`<li class="balance"><details><summary>${avatar(m.name)}<span class="item-main"><strong>${m.name}${m.id === me && ' (you)'}</strong>${m.removed && html`<small>Removed from trip</small>`}</span>
    <strong class="item-end">${netText(m.net, trip.currency)}</strong></summary>
    <dl class="facts"><div><dt>Paid for expenses</dt><dd>${money(m.paid)}</dd></div><div><dt>Own share</dt><dd>${money(m.share)}</dd></div>
      <div><dt>Payments made</dt><dd>${money(m.sent)}</dd></div><div><dt>Payments received</dt><dd>${money(m.received)}</dd></div>
      <div><dt>Amount owed</dt><dd>${money(Math.max(-m.net, 0))}</dd></div><div><dt>Amount to receive</dt><dd>${money(Math.max(m.net, 0))}</dd></div></dl></details></li>`;
  const shown = members.filter((m) => !m.removed || m.net || m.paid || m.share);
  return html`<p class="hint">Balance = paid − own share + payments made − payments received. Tap a name for details.</p>
    <ul class="card list">${shown.map(row)}</ul><a class="button primary wide" href="#/trip/${trip.id}/settlements">Settle up</a>`;
}
