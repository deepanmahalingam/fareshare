import { html, onActions, setHtml } from '../app/html.js';
import { icon } from './icons.js';

export const avatar = (name) => html`<span class="avatar" aria-hidden="true">${[...name.trim()][0]?.toUpperCase()}</span>`;
export const empty = (title, text, action) => html`<div class="empty"><h2>${title}</h2><p>${text}</p>${action}</div>`;
export const loading = () => html`<div class="loading" role="status"><span class="spinner"></span>Loading…</div>`;
export const errorState = (error) => html`<div class="empty" role="alert"><h2>Couldn’t load this</h2><p>${error.message}</p>
  <button class="button" data-action="retry">Try again</button></div>`;
export const options = (list, selected) =>
  list.map(([value, label]) => html`<option value="${value}" ${value === selected ? html`selected` : ''}>${label}</option>`);

let toastTimer = 0;
export function toast(message, kind = 'info') {
  const element = document.getElementById('toast');
  element.textContent = message;
  element.className = `toast ${kind}`;
  // As a popover it shows above open dialogs.
  try { element.hidePopover?.(); element.showPopover?.(); } catch { /* unsupported: plain fixed element */ }
  element.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    element.classList.remove('show');
    try { element.hidePopover?.(); } catch { /* already hidden */ }
  }, 4000);
}

/** Bottom sheet on phones, centred dialog on larger screens. */
export function openSheet(title, body, { actions = {}, onClose } = {}) {
  const dialog = document.createElement('dialog');
  dialog.className = 'sheet';
  dialog.setAttribute('aria-label', title);
  setHtml(dialog, html`<header class="sheet-head"><h2>${title}</h2>
    <button class="icon-button" type="button" data-action="close-sheet" aria-label="Close">${icon('close')}</button></header>
    <div class="sheet-body">${body}</div>`);
  const close = () => dialog.close();
  onActions(dialog, { 'close-sheet': close, ...actions });
  dialog.addEventListener('close', () => { dialog.remove(); onClose?.(); });
  document.body.append(dialog);
  dialog.showModal();
  return { dialog, close };
}

/** Resolves to true only if the user confirms. */
export function confirmSheet({ title, text, confirm, danger = false, typed }) {
  return new Promise((resolve) => {
    let answer = false;
    const { dialog, close } = openSheet(title, html`<p class="prose">${text}</p>
      ${typed && html`<label class="field"><span>Type <strong>${typed}</strong> to confirm</span><input name="typed" autocomplete="off"></label>`}
      <div class="actions"><button class="button" data-action="close-sheet">Cancel</button>
      <button class="button ${danger ? 'danger' : 'primary'}" data-action="confirm" ${typed ? html`disabled` : ''}>${confirm}</button></div>`,
    { actions: { confirm() { answer = true; close(); } }, onClose: () => resolve(answer) });
    dialog.querySelector('[name=typed]')?.addEventListener('input', (event) => {
      dialog.querySelector('[data-action=confirm]').disabled = event.target.value.trim() !== typed;
    });
  });
}

/** Runs work with the button disabled, so a double tap cannot submit twice. Reports errors. */
export async function busy(button, work) {
  if (button.disabled) return undefined;
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  try {
    return await work();
  } catch (error) {
    if (!error.code) console.error(error);
    toast(error.code ? error.message : 'Something went wrong. Please try again.', 'error');
    return undefined;
  } finally {
    button.disabled = false;
    button.removeAttribute('aria-busy');
  }
}
