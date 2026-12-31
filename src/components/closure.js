// Asking everyone to archive or delete a trip, and answering such a request.
// The database enforces every rule here; the screens only explain them.
import { go } from '../app/router.js';
import { closeTrip } from '../app/trip-store.js';
import { html } from '../app/html.js';
import * as api from '../database/api.js';
import { cleanUp } from '../services/photos.js';
import { saveToken } from '../services/share.js';
import { formatMoney } from '../utils/money.js';
import { settleUp } from '../utils/settle.js';
import { busy, confirmSheet, openSheet, toast } from './ui.js';

const LOSS = 'All expenses, payments and photos will be permanently deleted for everyone. This can’t be undone.';
const list = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

export function closureCard(data) {
  const { closure, me } = data;
  if (!closure) return '';
  const name = (id) => (id === me ? 'you' : data.members.find((m) => m.id === id)?.name);
  const mine = closure.requested_by === me;
  const waiting = closure.waiting.includes(me);
  const total = closure.approved.length + closure.waiting.length;
  return html`<section class="card pad vote" aria-label="Request to ${closure.action} this trip">
    <h2>${mine ? 'You' : name(closure.requested_by)} asked to ${closure.action} this trip</h2>
    <p>${closure.action === 'delete' ? LOSS : 'It becomes read-only for everyone until the trip creator restores it.'}</p>
    <progress max="${total}" value="${closure.approved.length}" aria-label="Approvals"></progress>
    <p class="hint">${closure.approved.length} of ${total} approved. Waiting for ${list(closure.waiting.map(name))}.</p>
    <div class="actions">${waiting ? html`<button class="button" type="button" data-action="decline-closure">Decline</button>
        <button class="button primary" type="button" data-action="approve-closure">Approve</button>`
      : html`<button class="button" type="button" data-action="decline-closure">${mine ? 'Cancel request' : 'Withdraw my approval'}</button>`}</div></section>`;
}

/** What happened after a request or vote. */
async function finish(store, result, pendingMessage) {
  if (result === 'deleted') {
    saveToken(store.id, null);
    cleanUp();
    closeTrip();
    toast('Trip deleted', 'success');
    go('');
    return;
  }
  toast({ archived: 'Trip archived', withdrawn: 'Request cancelled' }[result] ?? pendingMessage, 'success');
  await store.refresh();
}

async function ask(store, button, action) {
  const { data } = store;
  const { trip, members } = data;
  const owed = settleUp(members);
  if (owed.length) {
    const name = Object.fromEntries(members.map((m) => [m.id, m.id === data.me ? 'You' : m.name]));
    const { close } = openSheet('Settle up first', html`<p class="prose">You can ${action} this trip once everyone is settled. Still to pay:</p>
      <ul class="lines">${owed.map((t) => html`<li><span>${name[t.from]} → ${name[t.to]}</span><strong>${formatMoney(t.amount, trip.currency)}</strong></li>`)}</ul>
      <button class="button primary wide" type="button" data-action="settle">Go to Settle</button>`,
    { actions: { settle: () => { close(); go(`trip/${trip.id}/settlements`); } } });
    return;
  }
  const others = members.filter((m) => m.claimed && !m.removed && m.id !== data.me).map((m) => m.name);
  const need = others.length ? `\n\nNothing happens until ${list(others)} ${others.length === 1 ? 'approves' : 'approve'}.` : '';
  const text = `${action === 'delete' ? LOSS : 'It becomes read-only for everyone until the trip creator restores it.'}${need}`;
  if (!(await confirmSheet({
    title: others.length ? `Ask everyone to ${action} this trip?` : `${action === 'delete' ? 'Delete' : 'Archive'} this trip?`, text,
    confirm: others.length ? 'Ask everyone' : action === 'delete' ? 'Delete trip' : 'Archive', danger: action === 'delete', typed: action === 'delete' ? trip.name : undefined,
  }))) return;
  await busy(button, async () => finish(store, await api.requestClosure(trip.id, action), 'Request sent to everyone'));
}

export const closureActions = (store) => ({
  archive: (button) => ask(store, button, 'archive'),
  'delete-trip': (button) => ask(store, button, 'delete'),
  async 'approve-closure'(button) {
    const { closure } = store.data; // the request on screen, even if another replaces it
    if (closure.action === 'delete' && !(await confirmSheet({ title: 'Approve deleting this trip?', confirm: 'Approve', danger: true,
      text: `${LOSS}${closure.waiting.length === 1 ? '\n\nYours is the last approval, so it’s deleted right away.' : ''}` }))) return;
    await busy(button, async () => finish(store, await api.voteClosure(store.id, closure.id, true), 'You approved'));
  },
  'decline-closure': (button) => {
    const { closure } = store.data;
    return busy(button, async () => finish(store, await api.voteClosure(store.id, closure.id, false)));
  },
});
