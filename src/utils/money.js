// Money is always an integer in the smallest unit (paise, cents). Parsing and
// formatting work on digit strings, so no fractional number is ever created.

const CURRENCIES = {
  INR: ['₹', 2, 'Indian rupee'], USD: ['$', 2, 'US dollar'], EUR: ['€', 2, 'Euro'],
  GBP: ['£', 2, 'British pound'], AED: ['AED ', 2, 'UAE dirham'], AUD: ['A$', 2, 'Australian dollar'],
  CAD: ['C$', 2, 'Canadian dollar'], CHF: ['CHF ', 2, 'Swiss franc'], IDR: ['Rp ', 2, 'Indonesian rupiah'],
  JPY: ['¥', 0, 'Japanese yen'], LKR: ['Rs ', 2, 'Sri Lankan rupee'], MYR: ['RM ', 2, 'Malaysian ringgit'],
  NPR: ['NRs ', 2, 'Nepalese rupee'], SGD: ['S$', 2, 'Singapore dollar'], THB: ['฿', 2, 'Thai baht'],
  VND: ['₫', 0, 'Vietnamese dong'],
};
export const MAX_AMOUNT = 1_000_000_000_000; // same limit as the database

export const currencyList = Object.entries(CURRENCIES).map(([code, [, , name]]) => ({ code, name }));
const info = (code) => CURRENCIES[code] ?? [`${code} `, 2, code];
export const currencySymbol = (code) => info(code)[0].trim();
export const currencyDigits = (code) => info(code)[1];

/** "1,234.5" → 123450. Returns null for anything that is not a valid amount. */
export function parseAmount(text, currency) {
  const digits = currencyDigits(currency);
  const match = /^(\d*)(?:\.(\d*))?$/.exec(String(text).replace(/[,\s]/g, ''));
  if (!match || !(match[1] || match[2])) return null;
  const fraction = match[2] ?? '';
  if (fraction.length > digits) return null;
  const minor = Number((match[1] || '0') + fraction.padEnd(digits, '0'));
  return minor <= MAX_AMOUNT ? minor : null;
}

/** 123450 → "1234.50": plain, for inputs and CSV. */
export function toDecimal(minor, currency) {
  const digits = currencyDigits(currency);
  const text = String(Math.abs(minor)).padStart(digits + 1, '0');
  const whole = digits ? text.slice(0, -digits) : text;
  return (minor < 0 ? '-' : '') + whole + (digits ? `.${text.slice(-digits)}` : '');
}

/** 12345000 → "₹1,23,450". The fraction is shown only when there is one. */
export function formatMoney(minor, currency) {
  const [whole, fraction] = toDecimal(Math.abs(minor), currency).split('.');
  const grouped = Number(whole).toLocaleString(currency === 'INR' ? 'en-IN' : 'en-US');
  return (minor < 0 ? '−' : '') + info(currency)[0] + grouped + (Number(fraction) ? `.${fraction}` : '');
}
