// Tagged template that escapes every interpolated value. Only the result of
// another html`` call is inserted as markup, so user text cannot inject HTML.
class Html {
  constructor(text) { this.text = text; }
  toString() { return this.text; }
}
const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

function render(value) {
  if (value == null || value === false || value === true) return '';
  if (value instanceof Html) return value.text;
  if (Array.isArray(value)) return value.map(render).join('');
  return String(value).replace(/[&<>"']/g, (c) => ENTITIES[c]);
}

export const html = (strings, ...values) =>
  new Html(strings.reduce((out, s, i) => out + render(values[i - 1]) + s));

export function setHtml(element, content) {
  element.innerHTML = render(content);
}

/** Routes clicks on [data-action] inside root to the matching handler. */
export function onActions(root, actions, signal) {
  root.addEventListener('click', (event) => {
    const target = event.target.closest('[data-action]');
    if (target && root.contains(target)) actions[target.dataset.action]?.(target, event);
  }, { signal });
}
