import { html, onActions, setHtml } from '../app/html.js';
import { go } from '../app/router.js';
import { avatar, busy, empty, errorState, loading, toast } from '../components/ui.js';
import * as api from '../database/api.js';
import { ensureSession } from '../services/auth.js';
import { load, store as remember } from '../services/storage.js';
import { formatRange } from '../utils/format.js';

export async function mount(root, { token }, signal) {
  document.title = 'Join trip · FareShare';
  setHtml(root, html`<header class="top"><h1>FareShare</h1></header><main class="content">${loading()}</main>`);
  const main = root.querySelector('main');

  async function show() {
    try {
      await ensureSession();
      const invite = await api.previewInvitation(token);
      if (signal.aborted) return;
      const { trip, unclaimed } = invite;
      if (invite.already_member) { location.replace(`#/trip/${trip.id}`); return; }
      setHtml(main, html`<section class="card join"><p class="muted">You’re invited to</p><h2>${trip.name}</h2>
        <p class="muted">${[trip.destination, formatRange(trip.start_date, trip.end_date)].filter(Boolean).join(' · ')}</p></section>
        ${unclaimed.length > 0 && html`<section><h2 class="section">Are you one of these?</h2><ul class="card list">${unclaimed.map((m) => html`<li>
          <button class="item" type="button" data-action="claim" data-id="${m.id}" data-name="${m.name}">${avatar(m.name)}<span class="item-main"><strong>${m.name}</strong></span><span class="link">That’s me</span></button></li>`)}</ul></section>`}
        <form class="stack" novalidate><label class="field"><span>${unclaimed.length ? 'Not listed? Enter your name' : 'Your name'}</span>
          <input name="name" maxlength="40" autocomplete="given-name" value="${load('name')}"></label>
          <button class="button primary wide" type="submit">Join trip</button></form>
        <p class="hint">No account needed. This browser remembers who you are, so use the one you’ll keep using.</p>`);
      main.querySelector('form').addEventListener('submit', (event) => {
        event.preventDefault();
        const name = event.target.elements.name.value.trim();
        if (!name) toast('Enter your name', 'error');
        else join(event.target.querySelector('[type=submit]'), { name }, name);
      });
    } catch (error) {
      if (signal.aborted) return;
      setHtml(main, /^(INVITE|REMOVED)/.test(error.code) ? empty('Can’t open this invitation', error.message, html`<a class="button" href="#/">Go to my trips</a>`) : errorState(error));
    }
  }
  const join = (button, choice, name) => busy(button, async () => {
    try {
      const result = await api.joinTrip(token, choice);
      remember('name', name);
      go(`trip/${result.trip_id}`);
    } catch (error) {
      toast(error.message, 'error');
      if (error.code === 'NAME_TAKEN') await show(); // the list may have changed
    }
  });
  onActions(root, { retry: show, claim: (button) => join(button, { memberId: button.dataset.id }, button.dataset.name) }, signal);
  await show();
}
