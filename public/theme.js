// Runs before first paint so a saved theme does not flash.
try {
  const theme = localStorage.getItem('fareshare.theme');
  if (theme) document.documentElement.dataset.theme = theme;
} catch { /* storage blocked: follow the system theme */ }
