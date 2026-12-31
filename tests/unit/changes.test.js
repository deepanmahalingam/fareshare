import { expect, test } from 'vitest';
import { describeChanges, newIds } from '../../src/utils/changes.js';

const base = {
  me: 'd', trip: { currency: 'INR' }, settlements: [],
  members: [{ id: 'd', name: 'Deepak', claimed: true }, { id: 'a', name: 'Arun', claimed: false }],
  recent: [{ id: 'e1', title: 'Cab', amount_minor: 100, created_by: 'd', created_at: '2026-01-02T00:00:00Z' }],
};
const expense = (id, by, at) => ({ id, title: 'Tea', amount_minor: 50050, created_by: by, created_at: at });

test('other people\'s actions are described, your own are not', () => {
  const payment = { id: 's1', from_member: 'a', to_member: 'd', amount_minor: 2000, recorded_by: 'a', reversed_at: null };
  const after = { ...base, members: [base.members[0], { ...base.members[1], claimed: true }], settlements: [payment],
    recent: [expense('e2', 'a', '2026-01-03T00:00:00Z'), expense('e3', 'd', '2026-01-03T00:00:00Z'), ...base.recent] };
  expect(describeChanges(base, after)).toEqual(['Arun joined the trip', 'Arun added Tea, ₹500.50', 'Arun recorded ₹20 from Arun to you']);
  expect(newIds(base, after)).toEqual(['e2', 'e3', 's1']);
  const reversed = { ...after, settlements: [{ ...payment, reversed_at: '2026-01-04', reversed_by: 'a' }] };
  expect(describeChanges(after, reversed)).toEqual(['Arun reversed a ₹20 payment']);
  expect(describeChanges(after, after)).toEqual([]);
});

test('an older expense sliding into the recent list is not news', () => {
  expect(describeChanges(base, { ...base, recent: [expense('old', 'a', '2026-01-01T00:00:00Z')] })).toEqual([]);
});
