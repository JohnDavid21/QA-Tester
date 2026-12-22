for (const t of document.querySelectorAll('time[datetime]')) {
  t.textContent = new Date(t.dateTime).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}
const watched = document.querySelector('[data-watch]');
if (watched) {
  setInterval(async () => {
    try {
      const { status } = await (await fetch(watched.dataset.watch)).json();
      if (status !== 'queued' && status !== 'running') location.reload();
    } catch { /* dashboard restarting; try again */ }
  }, 1500);
}
// Status boxes save as soon as they change.
for (const form of document.querySelectorAll('form[data-autosave]')) {
  form.querySelector('button')?.remove();
  form.querySelector('select').addEventListener('change', () => form.requestSubmit());
}
// Filter dropdowns apply as soon as they change.
for (const select of document.querySelectorAll('select[data-autofilter]')) select.addEventListener('change', () => select.form.requestSubmit());
