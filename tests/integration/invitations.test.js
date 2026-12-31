import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { edgeFunctions, expenseArgs, makeTrip, openDatabase } from '../support/fixtures.mjs';

let db, call;
beforeAll(async () => { db = await openDatabase(); call = edgeFunctions(db); });
afterAll(() => db?.close());

let ip = 1;
const nextIp = () => `10.1.0.${ip++}`;
async function invited(names = ['Deepak'], participants) {
  const t = await makeTrip(db, names, participants ? { p_participants: participants } : {});
  const res = await call('manage-invitation', t.users[names[0]], { action: 'create', tripId: t.trip });
  expect(res.status).toBe(200);
  return { ...t, creator: t.users[names[0]], token: res.body.token };
}
const join = (user, token, extra, from = nextIp()) => call('join-trip', user, { action: 'join', token, ...extra }, from);
const preview = (user, token, from = nextIp()) => call('join-trip', user, { action: 'preview', token }, from);

test('the token has 256 bits and only its hash is stored', async () => {
  const t = await invited();
  expect(t.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  const rows = await db.admin('select * from public.trip_invitations where trip_id = $1', [t.trip]);
  expect(rows).toHaveLength(1);
  expect(rows[0].token_hash).toMatch(/^[0-9a-f]{64}$/);
  expect(JSON.stringify(rows)).not.toContain(t.token);
});

test('five friends join through one link and can then see the trip', async () => {
  const t = await invited();
  const users = await Promise.all(Array.from({ length: 5 }, () => db.createUser()));
  const results = await Promise.all(users.map((u, i) => join(u, t.token, { name: `Friend ${i}` }, '10.9.9.9')));
  expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
  const overview = await db.rpc('authenticated', users[4], 'trip_overview', { p_trip: t.trip });
  expect(overview.members).toHaveLength(6);
});

test('a friend can claim a name the creator added, but only once', async () => {
  const t = await invited(['Deepak'], ['Arun', 'Vijay']);
  const [one, two] = [await db.createUser(), await db.createUser()];
  const seen = await preview(one, t.token);
  expect(seen.body.unclaimed.map((m) => m.name)).toEqual(['Arun', 'Vijay']);
  const memberId = seen.body.unclaimed[0].id;
  const both = await Promise.all([join(one, t.token, { memberId }), join(two, t.token, { memberId })]);
  expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
});

test('names must be valid and unique, and joining twice is harmless', async () => {
  const t = await invited();
  const user = await db.createUser();
  expect((await join(user, t.token, { name: 'deepak' })).body.error).toBe('NAME_TAKEN');
  expect((await join(user, t.token, { name: '   ' })).body.error).toBe('INVALID_NAME');
  expect((await join(user, t.token, { name: 'Arun' })).status).toBe(200);
  expect((await join(user, t.token, { name: 'Arun again' })).status).toBe(200);
  expect(await db.admin('select 1 from public.trip_members where trip_id = $1', [t.trip])).toHaveLength(2);
});

test('wrong, revoked, replaced and expired links are refused', async () => {
  const t = await invited();
  const user = await db.createUser();
  expect((await preview(user, 'wrong')).body.error).toBe('INVITE_INVALID');
  const second = (await call('manage-invitation', t.creator, { action: 'create', tripId: t.trip, expiresInDays: 7 })).body;
  expect((await join(user, t.token, { name: 'A' })).body.error).toBe('INVITE_INVALID');
  expect((await preview(user, second.token)).status).toBe(200);
  await db.admin("update public.trip_invitations set expires_at = now() - interval '1 second' where trip_id = $1", [t.trip]);
  expect((await join(user, second.token, { name: 'A' })).body.error).toBe('INVITE_EXPIRED');
  const third = (await call('manage-invitation', t.creator, { action: 'create', tripId: t.trip })).body;
  await call('manage-invitation', t.creator, { action: 'revoke', tripId: t.trip });
  expect((await join(user, third.token, { name: 'A' })).body.error).toBe('INVITE_INVALID');
  expect(await db.rpc('authenticated', user, 'my_trips')).toEqual([]);
});

test('only the creator can manage the link', async () => {
  const t = await invited(['Deepak', 'Arun']);
  for (const action of ['create', 'revoke']) {
    expect((await call('manage-invitation', t.users.Arun, { action, tripId: t.trip })).status).toBe(403);
  }
  expect((await preview(await db.createUser(), t.token)).status).toBe(200);
});

test('requests without a valid user, or malformed, are rejected', async () => {
  const user = await db.createUser();
  expect((await call('join-trip', null, { action: 'preview', token: 'x' })).status).toBe(401);
  expect((await call('join-trip', randomUUID(), { action: 'preview', token: 'x' })).status).toBe(401);
  expect((await call('join-trip', user, { action: 'nope', token: 'x' })).status).toBe(400);
  expect((await call('manage-invitation', user, { action: 'create', tripId: 'not-a-uuid' })).status).toBe(400);
  const t = await invited();
  expect((await call('manage-invitation', t.creator, { action: 'create', tripId: t.trip, expiresInDays: 0.5 })).status).toBe(400);
});

test('repeated failures are rate limited per IP, then per user', async () => {
  const t = await invited();
  const from = nextIp();
  for (let i = 0; i < 20; i++) expect((await preview(await db.createUser(), 'bad', from)).status).toBe(404);
  const fresh = await db.createUser();
  expect((await preview(fresh, t.token, from)).status).toBe(429);
  expect((await preview(fresh, t.token)).status).toBe(200);

  const user = await db.createUser();
  for (let i = 0; i < 30; i++) await preview(user, t.token);
  expect((await preview(user, t.token)).body.error).toBe('RATE_LIMITED');
});

test('a removed participant cannot walk back in with the same link', async () => {
  const t = await invited(['Deepak', 'Arun']);
  await db.rpc('authenticated', t.creator, 'save_expense', expenseArgs(t, { payer: 'Deepak', amount: 100, shares: { Arun: 100 } }));
  await db.rpc('authenticated', t.creator, 'remove_participant', { p_member: t.members.Arun, p_force: true });
  expect(await db.rpc('authenticated', t.users.Arun, 'my_trips')).toEqual([]);
  expect((await join(t.users.Arun, t.token, { name: 'Arun 2' })).body.error).toBe('REMOVED_FROM_TRIP');
});

test('a friend on a new phone gets their identity back after the creator releases it', async () => {
  const t = await invited(['Deepak', 'Arun']);
  await db.rpc('authenticated', t.creator, 'save_expense', expenseArgs(t, { payer: 'Deepak', amount: 100, shares: { Arun: 100 } }));
  await db.rpc('authenticated', t.creator, 'release_participant', { p_member: t.members.Arun });
  expect(await db.rpc('authenticated', t.users.Arun, 'my_trips')).toEqual([]);
  const phone = await db.createUser();
  expect((await join(phone, t.token, { memberId: t.members.Arun })).status).toBe(200);
  expect((await db.rpc('authenticated', phone, 'my_trips'))[0].my_net).toBe(-100);
});
