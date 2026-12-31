import { CATEGORIES, dayKey, formatRange } from '../utils/format.js';
import { formatMoney, toDecimal } from '../utils/money.js';
import { settleUp } from '../utils/settle.js';

/** Quotes a cell, and stops spreadsheets from running text such as "=1+1" as a formula. */
export function csvCell(value) {
  let text = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** One row per expense, with one share column per participant. */
export function expensesCsv({ members }, expenses) {
  const name = Object.fromEntries(members.map((m) => [m.id, m.name]));
  const header = ['Date', 'Title', 'Category', 'Description', 'Amount', 'Currency', 'Paid by', 'Split', 'Added by', ...members.map((m) => `${m.name} share`)];
  const rows = expenses.map((e) => {
    const share = Object.fromEntries(e.splits.map((s) => [s.member_id, s.share_minor]));
    return [dayKey(new Date(e.expense_at)), e.title, CATEGORIES[e.category], e.description, toDecimal(e.amount_minor, e.currency), e.currency,
      name[e.paid_by], e.split_method, name[e.created_by], ...members.map((m) => (m.id in share ? toDecimal(share[m.id], e.currency) : ''))];
  });
  return [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
}

const transferLines = ({ trip, members }) => {
  const name = Object.fromEntries(members.map((m) => [m.id, m.name]));
  return settleUp(members).map((t) => `• ${name[t.from]} pays ${name[t.to]} ${formatMoney(t.amount, trip.currency)}`);
};

export function settlementText(data) {
  const lines = transferLines(data);
  return [`${data.trip.name}: settlement summary`, ...(lines.length ? lines : ['Everyone is settled up.'])].join('\n');
}

export function tripSummaryText(data) {
  const { trip, members, settlements } = data;
  const money = (n) => formatMoney(n, trip.currency);
  const name = Object.fromEntries(members.map((m) => [m.id, m.name]));
  const lines = transferLines(data);
  const paid = settlements.filter((s) => !s.reversed_at);
  return [
    trip.name, [trip.destination, formatRange(trip.start_date, trip.end_date)].filter(Boolean).join(' · '), '',
    `Total spent: ${money(data.total)} across ${data.expense_count} expenses`, '',
    'Participants', ...members.map((m) => `• ${m.name}: paid ${money(m.paid)}, share ${money(m.share)}, balance ${money(m.net)}`), '',
    'By category', ...data.categories.map((c) => `• ${CATEGORIES[c.category]}: ${money(c.amount)}`), '',
    'Payments recorded', ...(paid.length ? paid.map((s) => `• ${name[s.from_member]} paid ${name[s.to_member]} ${money(s.amount_minor)} on ${s.paid_on}`) : ['• None']), '',
    'Still to pay', ...(lines.length ? lines : ['• Nothing. Everyone is settled up.']), '',
  ].join('\n');
}

export function download(filename, text, type) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([type === 'text/csv' ? `\uFEFF${text}` : text], { type: type.startsWith('text/') ? `${type};charset=utf-8` : type }));
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

export const fileName = (trip, suffix) =>
  `${trip.name.normalize('NFKD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'trip'}-${suffix}`;
