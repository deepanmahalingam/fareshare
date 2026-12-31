import { describe, expect, test } from 'vitest';
import { computeBalances } from '../../src/utils/balances.js';
import { settleUp } from '../../src/utils/settle.js';
import { splitEqually } from '../../src/utils/split.js';

const people = (nets) => Object.entries(nets).map(([id, net]) => ({ id, net }));
const text = (plan) => plan.map((t) => `${t.from}>${t.to}:${t.amount}`);
const expense = (paid_by, amount, ids) => ({ paid_by, amount_minor: amount, splits: splitEqually(amount, ids).map((s) => ({ member_id: s.id, share_minor: s.share })) });
const members = (...ids) => ids.map((id) => ({ id }));
const nets = (rows) => Object.fromEntries(rows.map((r) => [r.id, r.net]));

function apply(balances, plan) {
  const left = new Map(balances.map((b) => [b.id, b.net]));
  for (const { from, to, amount } of plan) {
    expect(amount).toBeGreaterThan(0);
    left.set(from, left.get(from) + amount);
    left.set(to, left.get(to) - amount);
  }
  return [...left.values()];
}

describe('balances', () => {
  const all = ['Deepak', 'Arun', 'Karthik', 'Vijay', 'Rahul'];
  const expenses = [expense('Deepak', 500000, all), expense('Arun', 300000, all), expense('Karthik', 200000, all)];

  test('worked example', () => {
    const rows = computeBalances(members(...all), expenses, []);
    expect(rows.every((r) => r.share === 200000)).toBe(true);
    expect(nets(rows)).toEqual({ Deepak: 300000, Arun: 100000, Karthik: 0, Vijay: -200000, Rahul: -200000 });
    expect(text(settleUp(rows))).toEqual(['Vijay>Deepak:200000', 'Rahul>Deepak:100000', 'Rahul>Arun:100000']);
  });

  test('a payer who is not part of the expense gets all of it back', () => {
    expect(nets(computeBalances(members('a', 'b', 'c'), [expense('a', 1001, ['b', 'c'])], []))).toEqual({ a: 1001, b: -501, c: -500 });
  });

  test('partial settlements shrink the debt, reversed ones do not count', () => {
    const base = [expense('a', 1000, ['b'])];
    const paid = { from_member: 'b', to_member: 'a', amount_minor: 400, reversed_at: null };
    expect(text(settleUp(computeBalances(members('a', 'b'), base, [paid])))).toEqual(['b>a:600']);
    expect(text(settleUp(computeBalances(members('a', 'b'), base, [{ ...paid, reversed_at: '2026-01-01' }])))).toEqual(['b>a:1000']);
  });
});

describe('settlement plan', () => {
  test('nothing to do when everyone is settled', () => {
    expect(settleUp([])).toEqual([]);
    expect(settleUp(people({ a: 0, b: 0 }))).toEqual([]);
  });

  test('finds independent groups that a greedy plan misses', () => {
    // Greedy needs 4 transfers; {a,d} and {b,c,e} settle separately in 3.
    const balances = people({ a: 6, b: 5, c: 4, d: -6, e: -9 });
    const plan = settleUp(balances);
    expect(plan).toHaveLength(3);
    expect(apply(balances, plan).every((n) => n === 0)).toBe(true);
    expect(settleUp(people({ a: 5, b: 3, c: 3, d: -4, e: -4, f: -3 }))).toHaveLength(4);
  });

  test('rejects balances that do not cancel out', () => {
    expect(() => settleUp(people({ a: 1 }))).toThrow();
    expect(() => settleUp(people({ a: 0.5, b: -0.5 }))).toThrow();
  });

  test('matches a brute-force minimum on random small cases', () => {
    // Most zero-sum groups, by trying every subset that contains the first person.
    const groups = (list) => {
      if (!list.length) return 0;
      let best = -Infinity;
      for (let m = 1; m < 1 << list.length; m += 2) {
        const inside = list.filter((_, i) => m & (1 << i));
        if (inside.reduce((a, b) => a + b, 0) === 0) best = Math.max(best, 1 + groups(list.filter((_, i) => !(m & (1 << i)))));
      }
      return best;
    };
    let seed = 7;
    const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
    for (let round = 0; round < 150; round++) {
      const values = Array.from({ length: 2 + random(6) }, () => random(13) - 6);
      values.push(-values.reduce((a, b) => a + b, 0));
      const balances = values.map((net, i) => ({ id: `p${i}`, net }));
      const plan = settleUp(balances);
      expect(apply(balances, plan).every((n) => n === 0)).toBe(true);
      const nonzero = values.filter(Boolean);
      expect(plan).toHaveLength(nonzero.length ? nonzero.length - groups(nonzero) : 0);
    }
  });

  test('large groups still settle fully, and quickly', () => {
    const exact = Array.from({ length: 16 }, (_, i) => ({ id: `p${i}`, net: i < 15 ? (i + 1) * 101 : -101 * 120 }));
    const started = performance.now();
    expect(apply(exact, settleUp(exact)).every((n) => n === 0)).toBe(true);
    expect(performance.now() - started).toBeLessThan(1000);
    const many = Array.from({ length: 40 }, (_, i) => ({ id: `p${i}`, net: i % 2 ? -(i * 10) : (i + 1) * 10 }));
    const plan = settleUp(many);
    expect(plan.length).toBeLessThan(40);
    expect(apply(many, plan).every((n) => n === 0)).toBe(true);
  });
});
