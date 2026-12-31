import { html, setHtml } from '../app/html.js';
import { openViewer } from '../components/photo-viewer.js';
import { photoTile } from '../components/photo-tile.js';
import { empty, errorState, loading } from '../components/ui.js';
import * as api from '../database/api.js';
import { showThumbnails, upload, uploadPhotos } from '../services/photos.js';

const PAGE = 60;
let grid; // state of the mounted tab
const signature = (data) => `${data.photo_count}:${data.recent_photos.map((p) => p.id).join()}:${data.trip.archived_at}`;

export const view = () => html`<div id="upload" role="status"></div><div id="photos">${loading()}</div>
  <input type="file" name="photos" accept="image/*" multiple hidden>`;

export function mount(main, store, signal) {
  const target = main.querySelector('#photos');
  const progress = main.querySelector('#upload');
  const input = main.querySelector('[name=photos]');
  let photos = [];
  let more = false;
  let request = 0; // only the latest request may draw
  let seen = '';

  function draw() {
    const total = store.data.photo_count;
    setHtml(target, photos.length ? html`<p class="hint">${total} ${total === 1 ? 'photo' : 'photos'}. Only people on this trip can see them.</p>
        <ul class="photos">${photos.map((p) => html`<li>${photoTile(p, store.data)}</li>`)}</ul>
        ${more && html`<button class="button wide" type="button" data-action="more-photos">Show more</button>`}`
      : empty('No photos yet', store.data.trip.archived_at ? 'This trip is archived.' : 'Add photos from your phone. Everyone on the trip sees them right away, and nobody else can.'));
    showThumbnails(target, store.id);
  }
  async function load(count = Math.max(PAGE, photos.length)) {
    const mine = ++request;
    seen = signature(store.data);
    try {
      const next = [];
      let full = true;
      while (full && next.length < count) {
        const last = next.at(-1);
        const page = await api.listPhotos(store.id, { p_limit: PAGE, ...(last && { p_after_at: last.created_at, p_after_id: last.id }) });
        next.push(...page);
        full = page.length === PAGE;
      }
      if (mine !== request || signal.aborted || !store.data) return;
      photos = next;
      more = full;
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
    more: () => load(photos.length + PAGE),
    update: () => { if (signature(store.data) !== seen) load(); },
    retry: () => load(),
  };
  load();
}

export const update = () => grid.update();
export const actions = (store) => ({
  'add-photos': () => grid.choose(),
  'open-photo': (button) => grid.open(button.dataset.id),
  'more-photos': () => grid.more(),
  retry: () => { store.refresh(); grid.retry(); },
});
