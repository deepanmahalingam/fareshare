import { describe, expect, test } from 'vitest';
import { formatMoney, parseAmount, toDecimal } from '../../src/utils/money.js';
import { parsePercent, remainingToAssign, splitByPercent, splitEqually } from '../../src/utils/split.js';

const shares = (rows) => rows.map((r) => r.share);

describe('parsing and formatting', () => {
  test.each([
    ['5000', 'INR', 500000], ['1,23,450.5', 'INR', 12345050], ['0.07', 'INR', 7], ['.5', 'INR', 50], ['5.', 'INR', 500],
    ['1.1', 'INR', 110], ['4.35', 'INR', 435], ['1.005', 'INR', null], ['1200', 'JPY', 1200], ['1.5', 'JPY', null],
    ['', 'INR', null], ['.', 'INR', null], ['-5', 'INR', null], ['1e5', 'INR', null], ['abc', 'INR', null], ['99999999999999', 'INR', null],
  ])('parse %s %s', (text, currency, expected) => expect(parseAmount(text, currency)).toBe(expected));

  test.each([
    [12345000, 'INR', '₹1,23,450'], [3334, 'INR', '₹33.34'], [5, 'INR', '₹0.05'], [-200000, 'INR', '−₹2,000'],
    [123456789, 'USD', '$1,234,567.89'], [1200, 'JPY', '¥1,200'],
  ])('format %i %s', (minor, currency, expected) => expect(formatMoney(minor, currency)).toBe(expected));

  test('decimal text round-trips', () => {
    for (const n of [1, 10, 99, 100, 12345, 999999999999]) expect(parseAmount(toDecimal(n, 'INR'), 'INR')).toBe(n);
  });
});

describe('splitting', () => {
  test('equal split gives leftover paise to the first people', () => {
    expect(shares(splitEqually(10000, ['a', 'b', 'c']))).toEqual([3334, 3333, 3333]);
    expect(shares(splitEqually(1, ['a', 'b', 'c']))).toEqual([1, 0, 0]);
    expect(splitEqually(100, [])).toEqual([]);
  });

  test('shares always total the amount and differ by at most one paisa', () => {
    for (let amount = 1; amount < 400; amount += 7) {
      for (let n = 1; n <= 13; n++) {
        const s = shares(splitEqually(amount, Array.from({ length: n }, (_, i) => i)));
        expect(s.reduce((a, b) => a + b)).toBe(amount);
        expect(Math.max(...s) - Math.min(...s)).toBeLessThanOrEqual(1);
      }
    }
  });

  test('percent split uses the largest remainder and stays exact for large amounts', () => {
    expect(shares(splitByPercent(100, [{ id: 'a', bp: 3333 }, { id: 'b', bp: 3333 }, { id: 'c', bp: 3334 }]))).toEqual([33, 33, 34]);
    const big = shares(splitByPercent(999999999999, [{ id: 'a', bp: 3333 }, { id: 'b', bp: 6667 }]));
    expect(big[0] + big[1]).toBe(999999999999);
    expect(splitByPercent(100, [{ id: 'a', bp: 9999 }])).toBeNull();
  });

  test('custom split reports what is left to assign', () => {
    expect(remainingToAssign(1000, [400, 600])).toBe(0);
    expect(remainingToAssign(1000, [400])).toBe(600);
    expect(remainingToAssign(1000, [1001])).toBe(-1);
  });

  test.each([['50', 5000], ['33.3', 3330], ['33.33', 3333], ['100', 10000], ['100.01', null], ['x', null], ['', null]])(
    'percent %s', (text, expected) => expect(parsePercent(text)).toBe(expected));
});
