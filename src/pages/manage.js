import { html, setHtml } from '../app/html.js';
import { closeTrip } from '../app/trip-store.js';
import { go } from '../app/router.js';
import { avatar, busy, confirmSheet, openSheet, options, toast } from '../components/ui.js';
import * as api from '../database/api.js';
import { copyText, inviteMessage, inviteUrl, nativeShare, savedToken, saveToken, whatsappUrl } from '../services/share.js';
import { formatDate, formatRange } from '../utils/format.js';
import { formatMoney } from '../utils/money.js';

const row = (label, action, cls = '') => html`<li><button class="item ${cls}" type="button" data-action="${action}"><span class="item-main"><strong>${label}</strong></span></button></li>`;

function memberRow(m, data) {
  const manageable = data.is_creator || m.id === data.me;
  const status = m.removed ? 'Removed' : m.is_creator ? 'Trip creator' : m.claimed ? 'Joined' : 'Not joined yet';
  const content = html`${avatar(m.name)}<span class="item-main"><strong>${m.name}${m.id === data.me && ' (you)'}</strong><small>${status}</small></span>`;
  return html`<li>${manageable ? html`<button class="item" type="button" data-action="member" data-id="${m.id}">${content}<span class="link">Manage</span></button>` : html`<div class="item">${content}</div>`}</li>`;
}

export function view(data) {
  const { trip, members } = data;
  return html`<section class="card pad"><h2>${trip.name}</h2><p class="muted">${[trip.destination, formatRange(trip.start_date, trip.end_date), trip.currency].filter(Boolean).join(' · ')}</p>
      ${trip.description && html`<p class="prose">${trip.description}</p>`}${data.is_creator && html`<a class="button small" href="#/trip/${trip.id}/edit">Edit trip</a>`}</section>
    ${data.is_creator && html`<section><h2 class="section">Invite friends</h2><div class="card pad" id="invite"><p class="muted">Checking link…</p></div></section>`}
    <section><h2 class="section">Participants${data.is_creator && !trip.archived_at && html`<button class="link" type="button" data-action="add-member">Add</button>`}</h2>
      <ul class="card list">${members.map((m) => memberRow(m, data))}</ul></section>
    <section><h2 class="section">Export</h2><ul class="card list">${row('Expenses (CSV)', 'export-csv')}${row('Trip summary (text)', 'export-summary')}
      <li><a class="item" href="#/trip/${trip.id}/report"><span class="item-main"><strong>Printable report</strong></span></a></li></ul></section>
    ${data.is_creator && html`<section><h2 class="section">Trip</h2><ul class="card list">${trip.archived_at ? row('Restore trip', 'restore') : row('Archive trip', 'archive')}${row('Delete trip', 'delete-trip', 'negative')}</ul></section>`}`;
}

export async function mount(main, store, signal) {
  if (store.data.is_creator) await drawInvite(main, store, signal);
}

async function drawInvite(main, store, signal) {
  const box = main.querySelector('#invite');
  try {
    const live = await api.liveInvitation(store.id);
    if (signal?.aborted || !box.isConnected) return;
    if (!live) saveToken(store.id, null);
    const token = live && savedToken(store.id);
    const expired = live?.expires_at && new Date(live.expires_at) < new Date();
    const status = !live ? 'There is no active link.' : expired ? 'The link has expired.' : `Anyone with the link can join. ${live.expires_at ? `Expires ${formatDate(live.expires_at)}.` : 'It doesn’t expire.'}`;
    setHtml(box, html`<p class="prose">${status}</p>
      ${token && !expired && html`<div class="actions"><button class="button primary" type="button" data-action="share-invite">Share</button>
        <a class="button" target="_blank" rel="noopener noreferrer" href="${whatsappUrl(inviteMessage(store.data.trip.name, inviteUrl(token)))}">WhatsApp</a><button class="button" type="button" data-action="copy-invite">Copy</button></div>`}
      ${live && !token && !expired && html`<p class="hint">For security the link is only shown on the device that created it. Create a new one to share from here; the old one will stop working.</p>`}
      <label class="field"><span>${live ? 'New link expires' : 'Link expires'}</span><select name="expiry">${options([['', 'Never'], ['1', 'After 1 day'], ['7', 'After 7 days'], ['30', 'After 30 days']], '')}</select></label>
      <div class="actions"><button class="button" type="button" data-action="new-invite">${live ? 'Replace link' : 'Create link'}</button>${live && html`<button class="button danger" type="button" data-action="revoke-invite">Turn off</button>`}</div>`);
  } catch (error) {
    if (box.isConnected) setHtml(box, html`<p class="prose">${error.message}</p><button class="button" type="button" data-action="reload-invite">Try again</button>`);
  }
}

function openMember(store, member) {
  const { data } = store;
  const self = member.id === data.me;
  const canRename = !member.removed && (self || !member.claimed);
  const save = (button, work, message) => busy(button, async () => {
    await work();
    sheet.close();
    toast(message, 'success');
    await store.refresh();
  });
  const sheet = openSheet(member.name, html`
    ${canRename && html`<form class="inline" novalidate><input name="name" maxlength="40" aria-label="Name" value="${member.name}"><button class="button" type="submit">Rename</button></form>`}
    ${!self && !member.removed && member.claimed && html`<div class="option"><button class="button" type="button" data-action="release">New phone</button><p class="hint">Use this if ${member.name} changed phones or cleared their browser. Their old device loses access, and they can pick their name again from the invite link.</p></div>`}
    ${!self && !member.removed && html`<div class="option"><button class="button danger" type="button" data-action="remove">Remove from trip</button></div>`}
    ${member.removed && html`<div class="option"><button class="button" type="button" data-action="restore-member">Restore to trip</button></div>`}`,
  { actions: {
    release: (button) => save(button, () => api.releaseParticipant(member.id), `${member.name} can now join again`),
    'restore-member': (button) => save(button, () => api.restoreParticipant(member.id), `${member.name} was restored`),
    async remove(button) {
      const records = member.paid || member.share || member.sent || member.received;
      const text = member.net !== 0
        ? `${member.name} ${member.net > 0 ? 'is still owed' : 'still owes'} ${formatMoney(Math.abs(member.net), data.trip.currency)}. They will lose access, but their expenses and this balance stay in the trip until settled.`
        : records ? `${member.name} has expenses or payments in this trip. They will lose access, but their history stays.` : `${member.name} will lose access to this trip.`;
      if (!(await confirmSheet({ title: `Remove ${member.name}?`, text: member.claimed ? `${text} They may still have the invite link, so replace it if they should not come back.` : text, confirm: 'Remove', danger: true }))) return;
      // Force only what the warning covered; a balance that appeared since is refused.
      save(button, () => api.removeParticipant(member.id, member.net !== 0), `${member.name} was removed`);
    },
  } });
  sheet.dialog.querySelector('form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const name = event.target.elements.name.value.trim();
    if (!name) toast('Enter a name', 'error');
    else save(event.target.querySelector('button'), () => api.renameParticipant(member.id, name), 'Name updated');
  });
}

export const actions = (store, main) => {
  const invite = () => {
    const url = inviteUrl(savedToken(store.id));
    return { url, text: inviteMessage(store.data.trip.name, url) };
  };
  const copy = async () => {
    const { url } = invite();
    if (await copyText(url)) toast('Link copied', 'success');
    else openSheet('Copy this link', html`<input readonly aria-label="Invitation link" value="${url}">`);
  };
  const setArchived = (button, archived) => busy(button, async () => {
    await api.updateTrip(store.id, { archived_at: archived ? new Date().toISOString() : null });
    toast(archived ? 'Trip archived' : 'Trip restored', 'success');
    await store.refresh();
  });
  return {
    async 'share-invite'() { if (!(await nativeShare({ title: store.data.trip.name, text: invite().text }))) await copy(); },
    'copy-invite': copy,
    'reload-invite': () => drawInvite(main, store),
    async 'new-invite'(button) {
      const days = Number(main.querySelector('[name=expiry]').value) || null;
      if (main.querySelector('[data-action=revoke-invite]') && !(await confirmSheet({ title: 'Replace the link?', text: 'The current link stops working. People who already joined keep their access.', confirm: 'Replace' }))) return;
      await busy(button, async () => {
        saveToken(store.id, (await api.createInvitation(store.id, days)).token);
        toast('New link ready to share', 'success');
        await drawInvite(main, store);
      });
    },
    async 'revoke-invite'(button) {
      if (!(await confirmSheet({ title: 'Turn off the link?', text: 'Nobody else can join until you create a new link. People who already joined keep their access.', confirm: 'Turn off', danger: true }))) return;
      await busy(button, async () => {
        await api.revokeInvitation(store.id);
        saveToken(store.id, null);
        await drawInvite(main, store);
      });
    },
    'add-member'() {
      const { dialog, close } = openSheet('Add participant', html`<form class="inline" novalidate><input name="name" maxlength="40" autocomplete="off" aria-label="Name" placeholder="Name"><button class="button primary" type="submit">Add</button></form>
        <p class="hint">You can add them to expenses right away. They can pick this name when they open the invite link.</p>`);
      const form = dialog.querySelector('form');
      form.elements.name.focus();
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        const name = form.elements.name.value.trim();
        if (!name) { toast('Enter a name', 'error'); return; }
        busy(form.querySelector('button'), async () => {
          await api.addParticipant(store.id, name);
          close();
          toast(`${name} added`, 'success');
          await store.refresh();
        });
      });
    },
    member: (button) => openMember(store, store.data.members.find((m) => m.id === button.dataset.id)),
    'export-csv': (button) => busy(button, async () => {
      const [exporter, expenses] = await Promise.all([import('../services/export.js'), api.allExpenses(store.id)]);
      exporter.download(`${exporter.fileName(store.data.trip, 'expenses')}.csv`, exporter.expensesCsv(store.data, expenses), 'text/csv');
    }),
    'export-summary': (button) => busy(button, async () => {
      const exporter = await import('../services/export.js');
      exporter.download(`${exporter.fileName(store.data.trip, 'summary')}.txt`, exporter.tripSummaryText(store.data), 'text/plain');
    }),
    async archive(button) {
      if (await confirmSheet({ title: 'Archive this trip?', text: 'It becomes read-only for everyone, including payments, until you restore it.', confirm: 'Archive' })) setArchived(button, true);
    },
    restore: (button) => setArchived(button, false),
    async 'delete-trip'(button) {
      const { trip } = store.data;
      if (!(await confirmSheet({ title: 'Delete this trip?', text: 'All expenses, payments and participants will be permanently deleted for everyone. This can’t be undone.', confirm: 'Delete trip', danger: true, typed: trip.name }))) return;
      busy(button, async () => {
        await api.deleteTrip(trip.id);
        saveToken(trip.id, null);
        closeTrip();
        toast('Trip deleted', 'success');
        go('');
      });
    },
  };
};
