import { onActions, html, setHtml } from '../app/html.js';
import * as api from '../database/api.js';
import { download, fileName } from '../services/export.js';
import { cleanUp, photoLinks, photoPath } from '../services/photos.js';
import { formatDateTime } from '../utils/format.js';
import { icon } from './icons.js';
import { busy, confirmSheet, toast } from './ui.js';

/** Full-screen photos with previous and next, by button, arrow key or swipe. */
export function openViewer(store, photos, startId) {
  let index = Math.max(0, photos.findIndex((p) => p.id === startId));
  let startX = null;
  const dialog = document.createElement('dialog');
  dialog.className = 'viewer';
  dialog.setAttribute('aria-label', 'Photo');

  async function show() {
    const photo = photos[index];
    const { members, me, is_creator: isCreator, trip } = store.data ?? {};
    if (!members) { dialog.close(); return; }
    const name = members.find((m) => m.id === photo.uploaded_by)?.name;
    const canDelete = !trip.archived_at && (isCreator || photo.uploaded_by === me);
    setHtml(dialog, html`<header><button class="icon-button" type="button" data-action="close" aria-label="Close">${icon('close')}</button>
        <p><strong>${name}</strong><small>${formatDateTime(photo.created_at)}</small></p><span>${index + 1} / ${photos.length}</span></header>
      <img width="${photo.width}" height="${photo.height}" alt="Photo added by ${name}">
      <footer><button class="icon-button" type="button" data-action="previous" aria-label="Previous photo" ${index === 0 ? html`disabled` : ''}>${icon('back')}</button>
        <button class="button" type="button" data-action="save">Save</button>${canDelete && html`<button class="button" type="button" data-action="delete">Delete</button>`}
        <button class="icon-button next" type="button" data-action="next" aria-label="Next photo" ${index === photos.length - 1 ? html`disabled` : ''}>${icon('back')}</button></footer>`);
    const image = dialog.querySelector('img');
    try {
      const [url] = await photoLinks([photoPath(store.id, photo.id)]);
      if (!url) throw new Error('missing');
      image.src = url;
    } catch {
      if (image.isConnected) toast('This photo could not be loaded', 'error');
    }
  }
  const move = (by) => {
    if (!photos[index + by]) return;
    index += by;
    show();
  };

  onActions(dialog, {
    close: () => dialog.close(),
    previous: () => move(-1),
    next: () => move(1),
    save: (button) => busy(button, async () => {
      const photo = photos[index];
      download(`${fileName(store.data.trip, `photo-${photo.id.slice(0, 6)}`)}.jpg`, await api.fetchPhoto(photoPath(store.id, photo.id)), 'image/jpeg');
    }),
    async delete(button) {
      if (!(await confirmSheet({ title: 'Delete this photo?', text: 'It’s removed for everyone on the trip. This can’t be undone.', confirm: 'Delete', danger: true }))) return;
      await busy(button, async () => {
        await api.deletePhoto(photos[index].id);
        cleanUp();
        dialog.close();
        toast('Photo deleted', 'success');
        await store.refresh();
      });
    },
  });
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft') move(-1);
    if (event.key === 'ArrowRight') move(1);
  });
  dialog.addEventListener('touchstart', (event) => { startX = event.touches.length === 1 ? event.touches[0].clientX : null; }, { passive: true });
  dialog.addEventListener('touchend', (event) => {
    if (startX === null) return;
    const distance = event.changedTouches[0].clientX - startX;
    startX = null;
    if (Math.abs(distance) > 60 && (window.visualViewport?.scale ?? 1) < 1.05) move(distance > 0 ? -1 : 1);
  });
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  show();
}
