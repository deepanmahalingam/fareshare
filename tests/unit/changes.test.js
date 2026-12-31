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

test('an album shared by someone else is described', () => {
  const by = (id) => ({ ...base, trip: { ...base.trip, album_url: 'https://photos.app.goo.gl/x', album_by: id } });
  expect(describeChanges(base, by('a'))).toEqual(['Arun shared a photo album']);
  expect(describeChanges(base, by('d'))).toEqual([]);
});

test('photos and requests to archive or delete are described', () => {
  const photo = (id, by) => ({ id, uploaded_by: by, created_at: '2026-01-05T00:00:00Z' });
  const closure = { id: 'c', action: 'delete', requested_by: 'a', approved: ['a'] };
  const asked = { ...base, recent_photos: [photo('p1', 'a'), photo('p2', 'a'), photo('p3', 'd')], closure };
  expect(describeChanges({ ...base, recent_photos: [] }, asked)).toEqual(['Arun added 2 photos', 'Arun asked to delete this trip']);
  expect(describeChanges(asked, { ...asked, closure: null })).toEqual(['The request to delete this trip was cancelled']);
  const archive = { ...asked, closure: { ...closure, action: 'archive' } };
  expect(describeChanges(archive, { ...asked, closure: null, trip: { currency: 'INR', archived_at: 'x' } })).toEqual(['Everyone approved. The trip is archived']);
  expect(describeChanges({ ...asked, closure: { ...closure, approved: [] } }, asked)).toEqual(['Arun approved the request to delete']);
});
