import { html } from '../app/html.js';
import * as api from '../database/api.js';
import { dayKey } from '../utils/format.js';
import { currencySymbol, parseAmount, toDecimal } from '../utils/money.js';
import { busy, confirmSheet, openSheet, options, toast } from './ui.js';

/** Records a payment already made elsewhere. Prefilled from a suggested transfer when given. */
export function openSettlementForm(store, transfer = null) {
  const { trip, members, me } = store.data;
  const people = members.filter((m) => !m.removed || m.net !== 0).map((m) => [m.id, m.id === me ? `${m.name} (you)` : m.name]);
  const id = crypto.randomUUID();
  const { dialog, close } = openSheet('Record a payment', html`<form novalidate>
    <p class="hint">FareShare doesn’t move money. Record payments you’ve already made by UPI, cash or bank transfer.</p>
    <label class="amount-field"><span class="sr-only">Amount</span><span class="amount-symbol">${currencySymbol(trip.currency)}</span>
      <input name="amount" inputmode="decimal" autocomplete="off" placeholder="0" value="${transfer ? toDecimal(transfer.amount, trip.currency) : ''}"></label>
    <div class="row"><label class="field"><span>From</span><select name="from">${options(people, transfer?.from ?? me)}</select></label>
      <label class="field"><span>To</span><select name="to">${options(people, transfer?.to ?? people.find(([p]) => p !== me)?.[0])}</select></label></div>
    <label class="field"><span>Payment date</span><input type="date" name="date" value="${dayKey(new Date())}"></label>
    <label class="field"><span>Note (optional)</span><input name="note" maxlength="200" autocomplete="off" placeholder="UPI, cash…"></label>
    <button class="button primary wide" type="submit">Mark as paid</button></form>`);
  const form = dialog.querySelector('form');
  const { elements } = form;
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const amount = parseAmount(elements.amount.value, trip.currency);
    const problem = !amount ? 'Enter a valid amount' : elements.from.value === elements.to.value ? 'Choose two different people' : !elements.date.value ? 'Choose a payment date' : null;
    if (problem) return toast(problem, 'error');
    const args = { p_id: id, p_trip: trip.id, p_from: elements.from.value, p_to: elements.to.value, p_amount_minor: amount, p_paid_on: elements.date.value, p_note: elements.note.value.trim() };
    return busy(form.querySelector('[type=submit]'), async () => {
      try {
        await api.recordSettlement(args);
      } catch (error) {
        if (error.code !== 'EXCEEDS_BALANCE') throw error;
        await store.refresh();
        if (!(await confirmSheet({ title: 'More than is owed', text: 'This payment is more than is currently owed between these two people. Someone may have just recorded it. Record it anyway?', confirm: 'Record anyway' }))) return;
        await api.recordSettlement({ ...args, p_allow_excess: true });
      }
      close();
      toast('Payment recorded', 'success');
      await store.refresh();
    });
  });
}
