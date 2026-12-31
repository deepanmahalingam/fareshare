import { html } from '../app/html.js';

/** The picture itself is filled in by showThumbnails(). */
export const photoTile = (photo, data) => html`<button class="photo" type="button" data-action="open-photo" data-id="${photo.id}">
  <img data-photo="${photo.id}" alt="Photo added by ${data.members.find((m) => m.id === photo.uploaded_by)?.name}" decoding="async"></button>`;
