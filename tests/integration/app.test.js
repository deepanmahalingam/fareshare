// The app's own data layer, through the real supabase-js client, against the local backend.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { settleUp } from '../../src/utils/settle.js';
import { splitEqually } from '../../src/utils/split.js';
import { startBackend } from '../support/backend.mjs';
import { openDatabase } from '../support/fixtures.mjs';

let db, backend;
beforeAll(async () => {
  db = await openDatabase();
  backend = await startBackend(db, 0);
  vi.stubEnv('VITE_SUPABASE_URL', backend.url);
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'test');
});
afterAll(async () => { await backend?.close(); await db?.close(); });

/** A separate copy of the app per person, as if on their own phone. */
async function phone() {
  vi.resetModules();
  const [api, auth, realtime, client] = await Promise.all([import('../../src/database/api.js'), import('../../src/services/auth.js'),
    import('../../src/services/realtime.js'), import('../../src/database/client.js')]);
  return { ...api, ...auth, ...realtime, supabase: client.supabase };
}
async function newTrip(creator, participants = []) {
  await creator.ensureSession();
  const id = randomUUID();
  await creator.createTrip({ p_id: id, p_name: 'Goa', p_destination: '', p_start_date: '2026-01-10', p_end_date: '2026-01-12', p_currency: 'INR', p_description: '', p_my_name: 'Deepak', p_participants: participants });
  return id;
}
const spend = (trip, data, amount) => ({ p_id: randomUUID(), p_trip: trip, p_title: 'Lunch', p_description: '', p_amount_minor: amount, p_category: 'food', p_paid_by: data.me,
  p_expense_at: new Date().toISOString(), p_split_method: 'equal', p_splits: splitEqually(amount, data.members.map((m) => m.id)).map((s) => ({ member_id: s.id, share_minor: s.share })), p_expected_version: null });

test('one link, six people, simultaneous expenses, live updates, settled to zero', async () => {
  const creator = await phone();
  const trip = await newTrip(creator, ['Arun', 'Vijay']);
  const { token } = await creator.createInvitation(trip, 7);
  const seen = [];
  const status = [];
  const stop = creator.watchTrip(trip, { onChange: (r) => seen.push(r), onStatus: (s) => status.push(s) });
  await vi.waitFor(() => expect(status).toContain('live'), 5000);

  const friends = [];
  for (const name of ['Arun', 'Vijay', 'Karthik', 'Rahul', 'Meera']) {
    const friend = await phone();
    await friend.ensureSession();
    const { unclaimed } = await friend.previewInvitation(token);
    const match = unclaimed.find((m) => m.name === name);
    await friend.joinTrip(token, match ? { memberId: match.id } : { name });
    friends.push(friend);
  }
  const everyone = [creator, ...friends];
  await Promise.all(everyone.map(async (p, i) => p.saveExpense(spend(trip, await p.tripOverview(trip), 100_01 * (i + 1)))));
  const data = await creator.tripOverview(trip);
  expect(data.members).toHaveLength(6);
  expect(data.expense_count).toBe(6);
  await vi.waitFor(() => expect(Math.max(...seen)).toBe(data.revision), 5000);

  for (const t of settleUp(data.members)) await friends[0].recordSettlement({ p_id: randomUUID(), p_trip: trip, p_from: t.from, p_to: t.to, p_amount_minor: t.amount, p_paid_on: '2026-01-12' });
  expect((await friends[4].tripOverview(trip)).members.every((m) => m.net === 0)).toBe(true);
  stop();
});

test('an outsider gets no realtime events and no data', async () => {
  const creator = await phone();
  const trip = await newTrip(creator);
  const outsider = await phone();
  await outsider.ensureSession();
  const seen = [];
  let live = false;
  outsider.watchTrip(trip, { onChange: (r) => r && seen.push(r), onStatus: (s) => { live = s === 'live'; } });
  await vi.waitFor(() => expect(live).toBe(true), 5000);
  await creator.addParticipant(trip, 'Arun');
  await new Promise((resolve) => setTimeout(resolve, 500));
  expect(seen).toEqual([]);
  await expect(outsider.tripOverview(trip)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(outsider.updateTrip(trip, { name: 'x' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await expect(outsider.createInvitation(trip, null)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await expect(outsider.previewInvitation('nope')).rejects.toMatchObject({ code: 'INVITE_INVALID' });
});

test('after a dropped connection the trip is reloaded', async () => {
  const user = await phone();
  const trip = await newTrip(user);
  let subscriptions = 0;
  user.watchTrip(trip, { onChange: (r) => { if (r === null) subscriptions += 1; }, onStatus() {} });
  await vi.waitFor(() => expect(subscriptions).toBe(1), 5000);
  backend.dropConnections();
  await vi.waitFor(() => expect(subscriptions).toBe(2), { timeout: 15000, interval: 100 });
});

test('all pages of a long history are loaded, and edit, archive and delete work', async () => {
  const user = await phone();
  const trip = await newTrip(user);
  const data = await user.tripOverview(trip);
  await Promise.all(Array.from({ length: 205 }, (_, i) => user.saveExpense(spend(trip, data, i + 1))));
  const all = await user.allExpenses(trip);
  expect(new Set(all.map((e) => e.id)).size).toBe(205);
  await user.updateTrip(trip, { name: 'Goa again' });
  await expect(user.requestClosure(trip, 'archive')).resolves.toBe('archived'); // alone and settled
  await expect(user.saveExpense(spend(trip, data, 1))).rejects.toMatchObject({ code: 'TRIP_ARCHIVED' });
  expect((await user.liveInvitation(trip))).toBeNull();
  expect(await user.requestClosure(trip, 'delete')).toBe('deleted');
  expect(await user.myTrips()).toEqual([]);
});

test('photos are stored privately, shared with the trip, and gone after an approved deletion', async () => {
  const [creator, friend, outsider] = [await phone(), await phone(), await phone()];
  const trip = await newTrip(creator);
  await friend.ensureSession();
  await outsider.ensureSession();
  await friend.joinTrip((await creator.createInvitation(trip, 7)).token, { name: 'Arun' });

  const id = randomUUID();
  const paths = [`${trip}/${id}.jpg`, `${trip}/${id}_t.jpg`];
  const jpeg = new Blob([new Uint8Array([255, 216, 255, 0, 200])], { type: 'image/jpeg' });
  await expect(friend.storePhoto(paths[0], jpeg)).rejects.toThrow(); // not registered
  await friend.addPhoto({ p_id: id, p_trip: trip, p_width: 4, p_height: 3 });
  for (const path of paths) await friend.storePhoto(path, jpeg);
  await friend.finishPhoto(id);

  const { photo_count: count, recent_photos: recent } = await creator.tripOverview(trip);
  expect([count, recent[0].id]).toEqual([1, id]);
  const [{ signedUrl }] = await creator.signPhotos(paths, 60);
  expect((await (await fetch(signedUrl)).arrayBuffer()).byteLength).toBe(5);
  expect((await creator.fetchPhoto(paths[0])).size).toBe(5);
  expect((await outsider.signPhotos(paths, 60)).every((p) => !p.signedUrl)).toBe(true);
  await expect(outsider.fetchPhoto(paths[0])).rejects.toThrow();

  expect(await friend.requestClosure(trip, 'delete')).toBe('pending');
  expect((await creator.openClosures()).filter((c) => c.trip_id === trip)).toHaveLength(1);
  expect(await outsider.openClosures()).toEqual([]);
  const { closure } = await creator.tripOverview(trip);
  expect(await creator.voteClosure(trip, closure.id, true)).toBe('deleted');
  expect((await creator.cleanPhotos()).removed).toBe(2);
  expect((await fetch(signedUrl)).status).toBe(400);
});

test('a network failure is never mistaken for a new visitor', async () => {
  const user = await phone();
  await user.ensureSession();
  const before = (await user.currentSession()).user.id;
  await expect(Promise.all([user.ensureSession(), user.ensureSession()])).resolves.toBeDefined();
  expect((await user.currentSession()).user.id).toBe(before);

  // What supabase-js returns when an expired token cannot be refreshed for lack of network.
  vi.spyOn(user.supabase.auth, 'getSession').mockResolvedValue({ data: { session: null }, error: { name: 'AuthRetryableFetchError', message: 'Failed to fetch' } });
  const signIn = vi.spyOn(user.supabase.auth, 'signInAnonymously');
  await expect(user.ensureSession()).rejects.toMatchObject({ code: 'NETWORK' });
  expect(signIn).not.toHaveBeenCalled();
});
