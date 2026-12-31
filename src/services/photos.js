// Photos are resized in the browser and re-encoded as JPEG, which also drops
// the location and camera details phones store inside the file.
import { AppError } from '../app/errors.js';
import { toast } from '../components/ui.js';
import * as api from '../database/api.js';

const FULL = 1800;
const THUMB = 360;
const LINK_SECONDS = 3600;
const links = new Map(); // path → { url, until }

export const photoPath = (tripId, id, thumb = false) => `${tripId}/${id}${thumb ? '_t' : ''}.jpg`;

/** Size after fitting inside a square of `max`, never enlarged. */
export function fit(width, height, max) {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

async function toJpeg(bitmap, max, quality) {
  const { width, height } = fit(bitmap.width, bitmap.height, max);
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff'; // JPEG has no transparency
  context.fillRect(0, 0, width, height);
  context.drawImage(bitmap, 0, 0, width, height);
  const blob = await new Promise((resolve) => { canvas.toBlob(resolve, 'image/jpeg', quality); });
  if (!blob) throw new AppError('BAD_PHOTO');
  return { blob, width, height };
}

async function prepare(file) {
  const bitmap = await createImageBitmap(file).catch(() => { throw new AppError('BAD_PHOTO'); });
  try {
    let full = await toJpeg(bitmap, FULL, 0.82);
    if (full.blob.size > 3_000_000) full = await toJpeg(bitmap, FULL, 0.55);
    return { full, thumb: await toJpeg(bitmap, THUMB, 0.75) };
  } finally {
    bitmap.close();
  }
}

/** The upload in progress. It keeps going while you look at other tabs. */
export const upload = { tripId: null, done: 0, total: 0 };
const changed = () => document.dispatchEvent(new Event('photo-upload'));
const warnBeforeLeaving = (event) => event.preventDefault();

export async function uploadPhotos(tripId, files) {
  if (upload.tripId) { toast('Wait for the current photos to finish', 'error'); return; }
  Object.assign(upload, { tripId, done: 0, total: files.length });
  window.addEventListener('beforeunload', warnBeforeLeaving);
  changed();
  let added = 0;
  let problem = null;
  for (const file of files) {
    let id = null;
    try {
      const { full, thumb } = await prepare(file);
      const next = crypto.randomUUID();
      await api.addPhoto({ p_id: next, p_trip: tripId, p_width: full.width, p_height: full.height });
      id = next;
      await Promise.all([api.storePhoto(photoPath(tripId, id), full.blob), api.storePhoto(photoPath(tripId, id, true), thumb.blob)]);
      await api.finishPhoto(id);
      added += 1;
    } catch (error) {
      problem = error;
      if (id) api.deletePhoto(id).catch(() => { /* cleared by the server within the hour */ }); // frees its place
      if (error.code !== 'BAD_PHOTO') break; // the rest would fail the same way
    }
    upload.done += 1;
    changed();
  }
  window.removeEventListener('beforeunload', warnBeforeLeaving);
  upload.tripId = null;
  changed();
  const failed = files.length - added;
  if (!failed) toast(added === 1 ? 'Photo added' : `${added} photos added`, 'success');
  else toast(`${added ? `${added} added, ${failed} not added. ` : ''}${problem.message}`, 'error');
}

/** Short-lived links to private files, fetched together and reused. */
export async function photoLinks(paths) {
  const now = Date.now();
  const missing = paths.filter((path) => !(links.get(path)?.until > now));
  if (missing.length) {
    for (const { path, signedUrl } of await api.signPhotos(missing, LINK_SECONDS)) {
      if (signedUrl) links.set(path, { url: signedUrl, until: now + (LINK_SECONDS - 600) * 1000 });
    }
  }
  return paths.map((path) => links.get(path)?.url);
}

/** Fills in every <img data-photo="id"> inside root with its thumbnail. */
export async function showThumbnails(root, tripId) {
  const images = [...root.querySelectorAll('img[data-photo]:not([src])')];
  if (!images.length) return;
  try {
    const urls = await photoLinks(images.map((img) => photoPath(tripId, img.dataset.photo, true)));
    images.forEach((img, i) => { if (urls[i]) img.src = urls[i]; });
  } catch { /* offline: the tiles stay plain until the next refresh */ }
}

/** Removes stored files whose photo or trip is gone. The server decides which. */
export const cleanUp = () => api.cleanPhotos().catch(() => { /* the list is kept for next time */ });
