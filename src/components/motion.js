// Small effects that show what just changed. All of them respect "reduce motion".
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

/** Counts [data-count] from the previous amount to the new one, ending on the exact text. */
export function countUp(element, from, format) {
  const to = Number(element.dataset.count);
  if (reduced.matches || from === to) return;
  const exact = element.textContent;
  const start = performance.now();
  const step = (now) => {
    if (!element.isConnected) return;
    const t = Math.min((now - start) / 600, 1);
    // Whole units while moving, so the digits after the point do not flicker.
    element.textContent = t < 1 ? format(Math.round((from + (to - from) * (1 - (1 - t) ** 3)) / 100) * 100) : exact;
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/** Briefly tints the rows that were just added. */
export function highlight(root, ids) {
  for (const id of ids) root.querySelector(`[data-id="${id}"]`)?.closest('li')?.classList.add('is-new');
}
