import { html, onActions, setHtml } from '../app/html.js';
import { go } from '../app/router.js';
import { icon } from '../components/icons.js';
import { busy, options, toast } from '../components/ui.js';
import * as api from '../database/api.js';
import { ensureSession } from '../services/auth.js';
import { saveToken } from '../services/share.js';
import { load, store as remember } from '../services/storage.js';
import { addDays, dayKey } from '../utils/format.js';
import { currencyList } from '../utils/money.js';

/** Creates a trip, or edits one when the route has an id. */
export async function mount(root, { id }, signal) {
  const data = id ? await api.tripOverview(id) : null;
  if (signal.aborted) return;
  const trip = data?.trip;
  document.title = trip ? 'Edit trip' : 'New trip';
  const tripId = trip?.id ?? crypto.randomUUID(); // fixed per form, so retries are safe
  const names = [];
  const locked = data && (data.expense_count > 0 || data.settlements.length > 0);

  setHtml(root, html`<header class="top"><a class="icon-button" href="#/${trip ? `trip/${id}/manage` : ''}" aria-label="Back">${icon('back')}</a><h1>${trip ? 'Edit trip' : 'New trip'}</h1></header>
    <main class="content"><form class="stack" novalidate>
      <label class="field"><span>Trip name</span><input name="name" maxlength="80" autocomplete="off" placeholder="Goa with friends" value="${trip?.name}"></label>
      <label class="field"><span>Destination</span><input name="destination" maxlength="80" autocomplete="off" placeholder="Goa" value="${trip?.destination}"></label>
      <div class="row"><label class="field"><span>Start</span><input type="date" name="start" value="${trip?.start_date ?? dayKey(new Date())}"></label>
        <label class="field"><span>End</span><input type="date" name="end" value="${trip?.end_date ?? dayKey(addDays(new Date(), 3))}"></label></div>
      <label class="field"><span>Currency</span><select name="currency" ${locked ? html`disabled` : ''}>${options(currencyList.map((c) => [c.code, `${c.code} · ${c.name}`]), trip?.currency ?? 'INR')}</select>
        ${locked && html`<small>Fixed, because this trip already has expenses or payments.</small>`}</label>
      <label class="field"><span>Description (optional)</span><textarea name="description" maxlength="500" rows="2">${trip?.description}</textarea></label>
      ${!trip && html`<label class="field"><span>Your name</span><input name="me" maxlength="40" autocomplete="given-name" value="${load('name')}"></label>
        <div class="field"><label for="friend">Friends (optional)</label><div class="inline"><input id="friend" name="friend" maxlength="40" autocomplete="off" enterkeyhint="done" placeholder="Add a name"><button type="button" class="button" data-action="add-name">Add</button></div>
          <small>They can pick their name when they open your link. Others can join too.</small><ul class="tags"></ul></div>`}
      <button class="button primary wide" type="submit">${trip ? 'Save changes' : 'Create trip'}</button></form></main>`);

  const form = root.querySelector('form');
  const { elements } = form;
  const drawNames = () => setHtml(root.querySelector('.tags'), names.map((n, i) => html`<li>${n}<button type="button" data-action="remove-name" data-index="${i}" aria-label="${`Remove ${n}`}">${icon('close')}</button></li>`));

  /** Moves typed names (comma-separated is fine) into the list. False if one is a duplicate. */
  function addNames() {
    for (const name of elements.friend.value.split(',').map((n) => n.trim()).filter(Boolean)) {
      if ([elements.me.value.trim(), ...names].some((n) => n.toLowerCase() === name.toLowerCase())) {
        toast(`“${name}” is already in the list`, 'error');
        return false;
      }
      names.push(name);
    }
    elements.friend.value = '';
    drawNames();
    return true;
  }
  onActions(root, {
    'add-name'() { addNames(); elements.friend.focus(); },
    'remove-name'(button) { names.splice(Number(button.dataset.index), 1); drawNames(); },
  }, signal);
  elements.friend?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); addNames(); }
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!trip && !addNames()) return;
    const value = (name) => elements[name].value.trim();
    const problem = !value('name') ? 'Give the trip a name' : !value('start') || !value('end') ? 'Choose both dates'
      : value('end') < value('start') ? 'The end date is before the start date' : !trip && !value('me') ? 'Enter your name' : null;
    if (problem) { toast(problem, 'error'); return; }
    busy(form.querySelector('[type=submit]'), async () => {
      if (trip) {
        await api.updateTrip(id, { name: value('name'), destination: value('destination'), start_date: value('start'), end_date: value('end'),
          description: value('description'), ...(!locked && { currency: value('currency') }) });
        toast('Trip updated', 'success');
        go(`trip/${id}/manage`);
        return;
      }
      await ensureSession();
      await api.createTrip({ p_id: tripId, p_name: value('name'), p_destination: value('destination'), p_start_date: value('start'), p_end_date: value('end'),
        p_currency: value('currency'), p_description: value('description'), p_my_name: value('me'), p_participants: names });
      remember('name', value('me'));
      try {
        saveToken(tripId, (await api.createInvitation(tripId, null)).token);
        toast('Trip created. Now invite your friends.', 'success');
      } catch {
        toast('Trip created, but the invite link failed. Create one below.', 'error');
      }
      go(`trip/${tripId}/manage`);
    });
  });
}
