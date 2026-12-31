import { html } from '../app/html.js';
import { formatMoney } from '../utils/money.js';
import { icon } from './icons.js';
import { avatar } from './ui.js';

export const displayName = (data, id) => {
  const member = data.members.find((m) => m.id === id);
  return member.id === data.me ? 'You' : member.name;
};

export function transferRow(data, t) {
  const from = displayName(data, t.from);
  const to = displayName(data, t.to);
  return html`<li class="transfer">${avatar(from)}<span class="item-main"><strong>${from} ${icon('arrow')}<span class="sr-only">to</span> ${to}</strong><small>${formatMoney(t.amount, data.trip.currency)}</small></span>
    ${!data.trip.archived_at && html`<button class="button small" type="button" data-action="record-payment" data-from="${t.from}" data-to="${t.to}" data-amount="${t.amount}">Mark paid</button>`}</li>`;
}

export function netText(net, currency) {
  if (net === 0) return html`<span class="muted">Settled</span>`;
  return net > 0 ? html`<span class="positive">Gets ${formatMoney(net, currency)}</span>` : html`<span class="negative">Owes ${formatMoney(-net, currency)}</span>`;
}
