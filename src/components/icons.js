import { html } from '../app/html.js';

const PATHS = {
  home: html`<path d="M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>`,
  list: html`<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>`,
  scale: html`<path d="M12 4v16M7 20h10M5 7h14M5 7l-3 7h6zM19 7l-3 7h6z"/>`,
  swap: html`<path d="M4 8h15l-4-4M20 16H5l4 4"/>`,
  sliders: html`<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>`,
  photo: html`<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="10" r="1.5"/><path d="m4 17 5-4 3 2 4-4 5 5"/>`,
  back: html`<path d="m14 6-6 6 6 6"/>`,
  plus: html`<path d="M12 5v14M5 12h14"/>`,
  refresh: html`<path d="M20 11a8 8 0 1 0-2.3 6.3M20 5v6h-6"/>`,
  close: html`<path d="M6 6l12 12M18 6 6 18"/>`,
  gear: html`<circle cx="12" cy="8" r="4"/><path d="M4 20c1.5-4 5-5 8-5s6.5 1 8 5"/>`,
  arrow: html`<path d="M5 12h14M13 6l6 6-6 6"/>`,
  check: html`<path d="m5 12 5 5 9-10"/>`,
  food: html`<path d="M7 4v16M4 4v5a3 3 0 0 0 6 0V4M17 20v-7M17 13c-2 0-3-2-3-4.5S15.5 4 17 4z"/>`,
  accommodation: html`<path d="M3 18V7M3 14h18v4M21 14v-1a3 3 0 0 0-3-3h-7v4"/><circle cx="7" cy="11" r="1.5"/>`,
  fuel: html`<path d="M5 20V5a1 1 0 0 1 1-1h7a1 1 0 0 1 1 1v15M3 20h13M8 8h3M14 11h2a1 1 0 0 1 1 1v4a1.5 1.5 0 0 0 3 0V9l-3-3"/>`,
  transport: html`<path d="M5 16V7a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v9zM5 11h14M7 16v3M17 16v3"/>`,
  shopping: html`<path d="M5 8h14l-1 12H6zM9 10V7a3 3 0 0 1 6 0v3"/>`,
  activities: html`<path d="M3 19 9 8l4 7 3-4 5 8z"/>`,
  tickets: html`<path d="M4 7h16v3a2 2 0 0 0 0 4v3H4v-3a2 2 0 0 0 0-4zM14 7v10"/>`,
  groceries: html`<path d="M3 5h2l2 10h10l2-7H6"/><circle cx="9" cy="19" r="1"/><circle cx="16" cy="19" r="1"/>`,
  other: html`<path d="M6 12h.01M12 12h.01M18 12h.01"/>`,
};

export const icon = (name) => html`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${PATHS[name]}</svg>`;
