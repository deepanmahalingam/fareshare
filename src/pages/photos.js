import { html, setHtml } from '../app/html.js';
import { albumCard, editAlbum } from '../components/album.js';
import { openViewer } from '../components/photo-viewer.js';
import { photoTile } from '../components/photo-tile.js';
import { empty, errorState, loading } from '../components/ui.js';
import * as api from '../database/api.js';
import { showThumbnails, upload, uploadPhotos } from '../services/photos.js';

const LIMIT = 30; // set in the database
let grid; // state of the mounted tab
const signature = (data) => `${data.photo_count}:${data.recent_photos.map((p) => p.id).join()}:${data.trip.archived_at}`;

export const view = (data) => html`<div id="album">${albumCard(data)}</div><div id="upload" role="status"></div><div id="photos">${loading()}</div>
  <input type="file" name="photos" accept="image/*" multiple hidden>`;

export function mount(main, store, signal) {
  const target = main.querySelector('#photos');
  const progress = main.querySelector('#upload');
  const input = main.querySelector('[name=photos]');
  let photos = [];
  let request = 0; // only the latest request may draw
  let seen = '';

  function draw() {
    const total = store.data.photo_count;
    setHtml(target, photos.length ? html`<p class="hint">${total} of ${LIMIT} photos. Only people on this trip can see them.</p>
        <ul class="photos">${photos.map((p) => html`<li>${photoTile(p, store.data)}</li>`)}</ul>`
      : empty('No photos yet', store.data.trip.archived_at ? 'This trip is archived.' : `Add up to ${LIMIT} highlights. Everyone on the trip sees them right away, and nobody else can.`));
    showThumbnails(target, store.id);
  }
  async function load() {
    const mine = ++request;
    seen = signature(store.data);
    try {
      const next = await api.listPhotos(store.id);
      if (mine !== request || signal.aborted || !store.data) return;
      photos = next;
      draw();
    } catch (error) {
      if (mine === request && !signal.aborted) setHtml(target, errorState(error));
    }
  }
  const drawProgress = () => {
    const active = upload.tripId === store.id;
    setHtml(progress, active && html`<div class="card pad"><p>Adding photo ${Math.min(upload.done + 1, upload.total)} of ${upload.total}…</p>
      <progress max="${upload.total}" value="${upload.done}"></progress></div>`);
  };
  document.addEventListener('photo-upload', drawProgress, { signal });
  input.addEventListener('change', () => {
    const files = [...input.files];
    input.value = ''; // so the same photo can be chosen again
    if (files.length) uploadPhotos(store.id, files).then(() => store.refresh());
  }, { signal });
  drawProgress();

  grid = {
    choose: () => input.click(),
    open: (id) => openViewer(store, photos, id),
    update: () => {
      setHtml(main.querySelector('#album'), albumCard(store.data));
      if (signature(store.data) !== seen) load();
    },
    retry: () => load(),
  };
  load();
}

export const update = () => grid.update();
export const actions = (store) => ({
  'add-photos': () => grid.choose(),
  'open-photo': (button) => grid.open(button.dataset.id),
  'edit-album': () => editAlbum(store),
  retry: () => { store.refresh(); grid.retry(); },
});
