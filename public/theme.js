// Runs before first paint so the theme does not flash. Ivory is the default;
// "system" follows the device, "dark" is always deep green.
window.applyTheme = (theme) => {
  const root = document.documentElement;
  if (theme === 'system') delete root.dataset.theme;
  else root.dataset.theme = theme;
  for (const meta of document.querySelectorAll('meta[name=theme-color]')) {
    const dark = theme === 'system' ? meta.media.includes('dark') : theme === 'dark';
    meta.content = dark ? '#10241b' : '#f4eee1';
  }
};
let theme = null;
try { theme = localStorage.getItem('fareshare.theme'); } catch { /* storage blocked */ }
window.applyTheme(theme ?? 'light');
