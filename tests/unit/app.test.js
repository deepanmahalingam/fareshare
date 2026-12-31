import { describe, expect, test, vi } from 'vitest';
import { AppError, toAppError } from '../../src/app/errors.js';
import { html } from '../../src/app/html.js';
import { matchRoute } from '../../src/app/router.js';
import { matches } from '../../src/components/expense-form.js';
import { csvCell, expensesCsv, settlementText, tripSummaryText } from '../../src/services/export.js';
import { inviteMessage, tokenFromLink } from '../../src/services/share.js';
import { fillDays, formatRange } from '../../src/utils/format.js';

vi.mock('../../src/database/client.js', () => ({ supabase: null, isConfigured: false }));

const data = {
  trip: { name: 'Goa', destination: 'Goa', start_date: '2026-01-10', end_date: '2026-01-12', currency: 'INR' }, total: 1001, expense_count: 1,
  members: [{ id: 'a', name: 'Asha', paid: 1001, share: 501, net: 500 }, { id: 'b', name: '=Bo', paid: 0, share: 500, net: -500 }],
  categories: [{ category: 'food', amount: 1001 }], settlements: [],
};
const expense = { id: 'e', title: 'Tea, snacks', description: '', amount_minor: 1001, currency: 'INR', category: 'food', paid_by: 'a', created_by: 'b',
  split_method: 'equal', expense_at: '2026-01-10T10:00:00+00:00', splits: [{ member_id: 'a', share_minor: 501, percent_bp: null }, { member_id: 'b', share_minor: 500, percent_bp: null }] };

test('templates escape user text, including in attributes and lists', () => {
  const evil = '"><img src=x onerror=alert(1)>';
  const out = String(html`<p title="${evil}">${[evil, html`<b>${evil}</b>`]}${null}${false}${0}</p>`);
  expect(out).not.toContain('<img');
  expect(out).toContain('<b>&quot;&gt;&lt;img');
  expect(out.endsWith('0</p>')).toBe(true);
});

test('routes', () => {
  expect(matchRoute('').params).toEqual({});
  expect(matchRoute('#/join/abc_-1').params).toEqual({ token: 'abc_-1' });
  expect(matchRoute('#/trip/42/expenses').params).toEqual({ id: '42', tab: 'expenses' });
  expect(matchRoute('#/trip/42/report').params).toEqual({ id: '42' });
  expect(matchRoute('#/no/such/page/at/all').params).toEqual({});
});

test('an invite token is found in a pasted link or message', () => {
  const token = 'IQ4h0m2gUG8Gn6jFGkG0bZ4dVEYvjTDoNlcKdJDXuc_';
  expect(tokenFromLink(inviteMessage('Goa', `https://x.github.io/fareshare/#/join/${token}`))).toBe(token);
  expect(tokenFromLink('https://example.com/')).toBeNull();
});

test('errors become readable messages', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  expect(toAppError({ message: 'CONFLICT' }).code).toBe('CONFLICT');
  expect(toAppError(new TypeError('Failed to fetch')).code).toBe('NETWORK');
  expect(toAppError(new TypeError('Load failed')).code).toBe('NETWORK');
  expect(toAppError({ message: 'relation "x" secret detail' }).message).not.toContain('secret');
  const known = new AppError('FORBIDDEN');
  expect(toAppError(known)).toBe(known);
});

describe('exports', () => {
  test('cells are quoted and formulas neutralised', () => {
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    expect(csvCell('=1+1')).toBe("'=1+1");
    expect(csvCell('-5.00')).toBe('-5.00');
    expect(csvCell('-cmd')).toBe("'-cmd");
  });
  test('the CSV has one share column per person', () => {
    const [head, row] = expensesCsv(data, [expense]).split('\r\n');
    expect(head).toContain("Asha share,'=Bo share");
    expect(row).toContain('"Tea, snacks",Food & Drinks,,10.01,INR,Asha,equal,\'=Bo,5.01,5.00');
  });
  test('text summaries', () => {
    expect(settlementText(data)).toBe('Goa: settlement summary\n• =Bo pays Asha ₹5');
    expect(tripSummaryText(data)).toContain('Asha: paid ₹10.01, share ₹5.01, balance ₹5');
  });
});

test('missing days are filled with zero and long trips are capped', () => {
  expect(fillDays([{ day: '2026-02-27', amount: 5 }, { day: '2026-03-02', amount: 7 }]).map((d) => d.amount)).toEqual([5, 0, 0, 7]);
  expect(fillDays([{ day: '2026-01-01', amount: 5 }, { day: '2026-12-31', amount: 7 }])).toHaveLength(31);
  expect(fillDays([])).toEqual([]);
});

test('a range across years shows both years', () => {
  expect(formatRange('2026-12-31', '2027-01-03')).toMatch(/2026.*2027/);
});

test('a retried create is compared with what was stored', () => {
  const args = { p_title: 'Tea, snacks', p_description: '', p_amount_minor: 1001, p_category: 'food', p_paid_by: 'a', p_split_method: 'equal',
    p_expense_at: '2026-01-10T10:00:00.000Z', p_splits: [{ member_id: 'b', share_minor: 500 }, { member_id: 'a', share_minor: 501 }] };
  expect(matches(expense, args)).toBe(true);
  expect(matches(expense, { ...args, p_amount_minor: 1002 })).toBe(false);
});
