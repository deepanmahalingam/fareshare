export const CATEGORIES = {
  food: 'Food & Drinks', accommodation: 'Accommodation', fuel: 'Fuel', transport: 'Transport', shopping: 'Shopping',
  activities: 'Activities', tickets: 'Tickets', groceries: 'Groceries', other: 'Other',
};

const pad = (n) => String(n).padStart(2, '0');

/** "2026-01-31" as a local date (new Date(text) would read it as UTC). */
export function parseDay(text) {
  const [y, m, d] = text.split('-').map(Number);
  return new Date(y, m - 1, d);
}
export const dayKey = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
export const localDateTime = (date) => `${dayKey(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
export const addDays = (date, n) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + n);

const day = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
const full = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const time = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
export const formatDay = (d) => day.format(typeof d === 'string' && d.length === 10 ? parseDay(d) : new Date(d));
export const formatDate = (d) => full.format(typeof d === 'string' && d.length === 10 ? parseDay(d) : new Date(d));
export const formatDateTime = (d) => time.format(new Date(d));
export const formatRange = (a, b) => (a === b ? formatDate(a) : `${a.slice(0, 4) === b.slice(0, 4) ? formatDay(a) : formatDate(a)} – ${formatDate(b)}`);

/** Every day from the first to the last with spending, gaps as zero. */
export function fillDays(daily, limit = 31) {
  if (!daily.length) return [];
  const amounts = new Map(daily.map((d) => [d.day, d.amount]));
  const end = parseDay(daily.at(-1).day);
  const days = [];
  for (let date = end; days.length < limit && dayKey(date) >= daily[0].day; date = addDays(date, -1)) {
    days.unshift({ day: dayKey(date), amount: amounts.get(dayKey(date)) ?? 0 });
  }
  return days;
}
