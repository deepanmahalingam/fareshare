import { html } from '../app/html.js';
import * as api from '../database/api.js';
import { albumName, readAlbumLink } from '../utils/album.js';
import { busy, openSheet, toast } from './ui.js';

const PROBLEMS = {
  private: 'That link only works for you. In Google Photos, open the album, tap Share, then Create link.',
  unknown: 'Paste a sharing link from Google Photos or Google Drive.',
};
export const albumLink = (url, primary = false) =>
  html`<a class="button ${primary && 'primary'}" href="${url}" target="_blank" rel="noopener noreferrer">Open album</a>`;

export function albumCard({ trip, members, me }) {
  const by = trip.album_by === me ? 'you' : members.find((m) => m.id === trip.album_by)?.name;
  if (!trip.album_url) {
    return !trip.archived_at && html`<section class="card pad"><h2>Shared album</h2><p class="muted">Keep the full collection in Google Photos or Drive, and link it here for everyone.</p>
      <button class="button primary" type="button" data-action="edit-album">Add album link</button></section>`;
  }
  return html`<section class="card pad"><h2>Shared album</h2>${by && html`<p class="muted">${albumName(trip.album_url)}, added by ${by}</p>`}
    <div class="actions">${albumLink(trip.album_url, true)}${!trip.archived_at && html`<button class="button" type="button" data-action="edit-album">Change</button>`}</div></section>`;
}

export function editAlbum(store) {
  const current = store.data.trip.album_url ?? '';
  const save = (button, url, message) => busy(button, async () => {
    await api.setAlbum(store.id, url);
    close();
    toast(message, 'success');
    await store.refresh();
  });
  const { dialog, close } = openSheet('Shared album', html`<form novalidate><label class="field"><span>Album link</span>
      <input name="album" type="url" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://photos.app.goo.gl/…" value="${current}"></label>
    <p class="hint">In Google Photos: open the album, tap Share, turn on Collaborate so friends can add photos, then create and copy the link.</p>
    <p class="hint">Anyone who has the link can open the album, even if they aren’t on this trip.</p>
    <button class="button primary wide" type="submit">Save link</button></form>
    ${current && html`<button class="button danger" type="button" data-action="remove-album">Remove link</button>`}`,
  { actions: { 'remove-album': (button) => save(button, null, 'Album link removed') } });
  const form = dialog.querySelector('form');
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const { url, problem } = readAlbumLink(form.elements.album.value);
    if (problem) toast(PROBLEMS[problem], 'error');
    else save(form.querySelector('[type=submit]'), url, 'Album link saved');
  });
}
