import { html, setHtml } from '../app/html.js';
import { icon } from '../components/icons.js';
import { toast } from '../components/ui.js';
import { load, store } from '../services/storage.js';

export function mount(root) {
  document.title = 'Settings · FareShare';
  const theme = load('theme') ?? 'system';
  setHtml(root, html`<header class="top"><a class="icon-button" href="#/" aria-label="Back">${icon('back')}</a><h1>Settings</h1></header>
    <main class="content stack"><section class="card pad"><fieldset class="segmented"><legend>Appearance</legend>${[['system', 'System'], ['light', 'Light'], ['dark', 'Dark']].map(([value, label]) => html`<label>
      <input type="radio" name="theme" value="${value}" ${value === theme ? html`checked` : ''}><span>${label}</span></label>`)}</fieldset></section>
      <section class="card pad"><label class="field"><span>Your usual name</span><input name="name" maxlength="40" value="${load('name')}"></label>
        <p class="hint">Filled in when you create or join trips. To change your name inside a trip, open its Trip tab.</p></section>
      <section class="card pad prose"><h2>Your identity lives in this browser</h2>
        <p>FareShare has no accounts. Clearing this site’s data, private browsing or switching phones makes you a new visitor. Your expenses stay in the trip.</p>
        <p><strong>To get back in:</strong> ask the trip creator to choose “New phone” next to your name, then open the invite link again and pick your name.</p>
        <p><strong>On iPhone,</strong> Safari can delete a website’s data after seven days without a visit. To avoid that, add FareShare to your Home Screen, open it from there, and paste the invite link under “Join with a link”.</p></section></main>`);
  root.addEventListener('change', (event) => {
    const { name, value } = event.target;
    if (name === 'theme') {
      store('theme', value === 'system' ? null : value);
      if (value === 'system') delete document.documentElement.dataset.theme;
      else document.documentElement.dataset.theme = value;
    } else if (name === 'name') {
      store('name', value.trim() || null);
      toast('Saved', 'success');
    }
  });
}
