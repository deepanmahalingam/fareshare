// Small CSS charts. Each shows one measure in one hue, with its values as text.
import { html } from '../app/html.js';
import { fillDays, formatDay } from '../utils/format.js';

const percent = (value, max) => (max > 0 ? Math.round((value / max) * 1000) / 10 : 0);

/** rows: [{ label, value, text, note }] */
export function barList(rows) {
  const max = Math.max(...rows.map((r) => r.value));
  return html`<ul class="bars">${rows.map((r) => html`<li>
    <div class="bar-label"><span>${r.label}</span><strong>${r.text}</strong></div>
    <div class="bar-track"><div class="bar" style="width:${percent(r.value, max)}%"></div></div>
    ${r.note && html`<small>${r.note}</small>`}</li>`)}</ul>`;
}

/** Tapping, hovering or focusing a day shows its amount in the line above. */
export function dayChart(daily, money) {
  const days = fillDays(daily);
  const top = days.reduce((a, b) => (b.amount > a.amount ? b : a));
  return html`<div class="day-chart" style="--days:${days.length}">
    <p class="day-readout" aria-live="polite">${`Highest: ${formatDay(top.day)}, ${money(top.amount)}`}</p>
    <div class="days">${days.map((d) => html`<button type="button" class="day" data-readout="${`${formatDay(d.day)}: ${money(d.amount)}`}"
      aria-label="${`${formatDay(d.day)}: ${money(d.amount)}`}"><span style="height:${percent(d.amount, top.amount)}%"></span></button>`)}</div>
    <div class="day-axis"><span>${formatDay(days[0].day)}</span>${days.length > 1 && html`<span>${formatDay(days.at(-1).day)}</span>`}</div></div>`;
}

export function bindDayChart(root, signal) {
  const show = (event) => {
    const bar = event.target.closest?.('.day');
    if (bar) root.querySelector('.day-readout').textContent = bar.dataset.readout;
  };
  for (const type of ['pointerover', 'focusin', 'click']) root.addEventListener(type, show, { signal });
}
