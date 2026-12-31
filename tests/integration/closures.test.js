import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { edgeFunctions, expenseArgs, makeTrip, openDatabase } from '../support/fixtures.mjs';

let db, edge;
beforeAll(async () => { db = await openDatabase(); edge = edgeFunctions(db); });
afterAll(() => db?.close());
const call = (t, who, fn, args) => db.rpc('authenticated', t.users[who] ?? who, fn, args);
const overview = (t, who = 'Deepak') => call(t, who, 'trip_overview', { p_trip: t.trip });
const ask = (t, who, action = 'delete') => call(t, who, 'request_closure', { p_trip: t.trip, p_action: action });
const vote = async (t, who, approve = true, id) => call(t, who, 'vote_closure', { p_trip: t.trip, p_closure: id ?? (await overview(t, who)).closure.id, p_approve: approve });
const exists = async (t) => (await db.admin('select 1 from public.trips where id = $1', [t.trip])).length === 1;
const spend = (t, who, amount = 100, other = 'Vijay') => call(t, who, 'save_expense', expenseArgs(t, { payer: who, amount, shares: { [other]: amount } }));
const pay = (t, who, from, to, amount) => call(t, who, 'record_settlement', { p_id: randomUUID(), p_trip: t.trip, p_from: t.members[from], p_to: t.members[to], p_amount_minor: amount, p_paid_on: '2026-01-13' });

describe('archive and delete', () => {
  test('any member can ask, and it happens only when the last person approves', async () => {
    const t = await makeTrip(db);
    expect(await ask(t, 'Rahul')).toBe('pending');
    for (const who of ['Deepak', 'Arun', 'Karthik']) expect(await vote(t, who)).toBe('pending');
    const { closure } = await overview(t);
    expect(closure).toMatchObject({ action: 'delete', requested_by: t.members.Rahul, waiting: [t.members.Vijay] });
    expect(await vote(t, 'Deepak')).toBe('pending'); // voting twice does not count twice
    expect(await exists(t)).toBe(true);
    expect(await vote(t, 'Vijay')).toBe('deleted');
    expect(await exists(t)).toBe(false);
  });

  test('nothing can be requested or approved while money is owed', async () => {
    const t = await makeTrip(db);
    await spend(t, 'Arun');
    for (const action of ['archive', 'delete']) await expect(ask(t, 'Deepak', action)).rejects.toThrow('NOT_SETTLED');
    await pay(t, 'Vijay', 'Vijay', 'Arun', 100);
    expect(await ask(t, 'Deepak', 'archive')).toBe('pending');
  });

  test('a money change during the vote withdraws the request', async () => {
    const t = await makeTrip(db, ['Deepak', 'Arun', 'Vijay']);
    const change = [() => spend(t, 'Arun'), () => pay(t, 'Vijay', 'Vijay', 'Arun', 100)];
    for (const step of change) {
      if (step === change[1]) { // settle, ask, then reverse the settlement
        await step();
        await ask(t, 'Deepak');
        const id = (await overview(t)).closure.id;
        await call(t, 'Arun', 'reverse_settlement', { p_id: (await overview(t)).settlements[0].id });
        expect((await overview(t)).closure).toBeNull();
        await expect(vote(t, 'Vijay', true, id)).rejects.toThrow('CLOSURE_GONE');
      } else {
        await ask(t, 'Deepak');
        await step();
        expect((await overview(t)).closure).toBeNull();
      }
    }
  });

  test('one refusal cancels it, and there is only one request at a time', async () => {
    const t = await makeTrip(db, ['Deepak', 'Arun', 'Vijay']);
    await ask(t, 'Deepak', 'archive');
    await expect(ask(t, 'Arun')).rejects.toThrow('CLOSURE_OPEN');
    const old = (await overview(t)).closure.id;
    expect(await vote(t, 'Vijay', false)).toBe('withdrawn');
    // A different request must not collect votes meant for the old one.
    await ask(t, 'Deepak', 'delete');
    await expect(vote(t, 'Arun', true, old)).rejects.toThrow('CLOSURE_GONE');
  });

  test('someone who joins during the vote must approve too; names nobody claimed do not count', async () => {
    const t = await makeTrip(db, ['Deepak', 'Arun']);
    await call(t, 'Deepak', 'add_participant', { p_trip: t.trip, p_name: 'Unclaimed' });
    await ask(t, 'Deepak', 'archive');
    const late = await db.createUser();
    const { body } = await edge('manage-invitation', t.users.Deepak, { action: 'create', tripId: t.trip });
    await edge('join-trip', late, { action: 'join', token: body.token, name: 'Late' });
    expect(await vote(t, 'Arun')).toBe('pending');
    expect(await vote(t, late)).toBe('archived');
    expect((await overview(t)).trip.archived_at).not.toBeNull();
  });

  test('the creator cannot remove or release voters to push a request through', async () => {
    for (const fn of ['remove_participant', 'release_participant']) {
      const t = await makeTrip(db, ['Deepak', 'Arun', 'Vijay']);
      await ask(t, 'Deepak');
      await vote(t, 'Vijay');
      await call(t, 'Deepak', fn, { p_member: t.members.Arun });
      expect((await overview(t)).closure).toBeNull();
      expect(await exists(t)).toBe(true);
    }
  });

  test('outsiders cannot ask or vote, and votes cannot be written directly', async () => {
    const t = await makeTrip(db, ['Deepak', 'Arun']);
    const outsider = await db.createUser();
    await expect(ask(t, outsider)).rejects.toThrow('NOT_FOUND');
    await ask(t, 'Deepak');
    const { id } = (await overview(t)).closure;
    await expect(vote(t, outsider, true, id)).rejects.toThrow('NOT_FOUND');
    await expect(vote(t, outsider, false, id)).rejects.toThrow('NOT_FOUND');
    await expect(db.as('authenticated', t.users.Deepak, (q) => q('insert into public.trip_closure_votes (closure_id, trip_id, member_id) values ($1, $2, $3)', [id, t.trip, t.members.Arun]))).rejects.toThrow(/permission denied/);
  });

  test('simultaneous last votes finish once, and an archived trip can be restored or deleted', async () => {
    const t = await makeTrip(db);
    await ask(t, 'Deepak', 'archive');
    const { id } = (await overview(t)).closure;
    const results = await Promise.all(['Arun', 'Karthik', 'Vijay', 'Rahul'].map((who) => vote(t, who, true, id)));
    expect(results.filter((r) => r === 'archived')).toHaveLength(1);
    await expect(call(t, 'Arun', 'restore_trip', { p_trip: t.trip })).rejects.toThrow('FORBIDDEN');
    expect(await ask(t, 'Arun', 'delete')).toBe('pending');
    await vote(t, 'Deepak', false);
    await call(t, 'Deepak', 'restore_trip', { p_trip: t.trip });
    await spend(t, 'Arun');
  });
});

test('anyone on the trip can set the album link, and only to a shared Google album', async () => {
  const t = await makeTrip(db, ['Deepak', 'Arun']);
  const set = (who, url) => call(t, who, 'set_album', { p_trip: t.trip, p_url: url });
  for (const url of ['https://photos.app.goo.gl/AbC123', 'https://photos.google.com/share/AF1Qip?key=x', 'https://drive.google.com/drive/folders/1a?usp=sharing']) {
    await set('Arun', url);
    expect((await overview(t)).trip).toMatchObject({ album_url: url, album_by: t.members.Arun });
  }
  for (const url of ['javascript:alert(1)', 'https://evil.example/photos.app.goo.gl/x', 'https://photos.app.goo.gl.evil.example/x', 'https://photos.google.com@evil.example/share/x',
    'http://photos.app.goo.gl/x', 'https://photos.google.com/album/private', 'https://photos.app.goo.gl/x" onclick="y', `https://photos.app.goo.gl/${'x'.repeat(500)}`, '']) {
    await expect(set('Arun', url), url).rejects.toThrow('BAD_ALBUM_LINK');
  }
  await expect(set(await db.createUser(), 'https://photos.app.goo.gl/x')).rejects.toThrow('NOT_FOUND');
  await expect(db.as('authenticated', t.users.Deepak, (q) => q("update public.trips set album_url = 'https://photos.app.goo.gl/x' where id = $1", [t.trip]))).rejects.toThrow(/permission denied/);
  await set('Deepak', null);
  expect((await overview(t)).trip).toMatchObject({ album_url: null, album_by: null });
  await ask(t, 'Deepak', 'archive');
  await vote(t, 'Arun');
  await expect(set('Deepak', 'https://photos.app.goo.gl/x')).rejects.toThrow('TRIP_ARCHIVED');
});

describe('photos', () => {
  const store = (t, who, id, suffix = '') => db.as('authenticated', t.users[who] ?? who, (q) => q("insert into storage.objects (bucket_id, name) values ('trip-photos', $1)", [`${t.trip}/${id}${suffix}.jpg`]));
  const register = (t, who, id = randomUUID()) => call(t, who, 'add_photo', { p_id: id, p_trip: t.trip, p_width: 1600, p_height: 1200 }).then(() => id);
  const add = async (t, who) => { const id = await register(t, who); await store(t, who, id); await store(t, who, id, '_t'); await call(t, who, 'finish_photo', { p_id: id }); return id; };
  const files = (user) => db.as('authenticated', user, (q) => q('select name from storage.objects'));

  test('members share photos; outsiders and removed members see none', async () => {
    const t = await makeTrip(db, ['Deepak', 'Arun', 'Vijay']);
    const id = await add(t, 'Arun');
    expect((await call(t, 'Deepak', 'list_photos', { p_trip: t.trip })).map((p) => p.id)).toEqual([id]);
    expect(await files(t.users.Deepak)).toHaveLength(2);
    const outsider = await db.createUser();
    expect(await files(outsider)).toEqual([]);
    expect(await call(t, outsider, 'list_photos', { p_trip: t.trip })).toEqual([]);
    expect(await call(t, 'Deepak', 'remove_participant', { p_member: t.members.Arun })).toBe('removed');
    expect(await files(t.users.Arun)).toEqual([]);
    expect(await call(t, 'Deepak', 'list_photos', { p_trip: t.trip })).toHaveLength(1);
  });

  test('files can be stored only for your own registered, unfinished photo', async () => {
    const t = await makeTrip(db, ['Deepak', 'Arun']);
    const denied = /row-level security/;
    await expect(store(t, 'Arun', randomUUID())).rejects.toThrow(denied);
    const id = await register(t, 'Arun');
    await expect(store(t, 'Deepak', id)).rejects.toThrow(denied);
    await expect(store(t, 'Arun', id, '_x')).rejects.toThrow(denied);
    await store(t, 'Arun', id);
    await expect(call(t, 'Arun', 'finish_photo', { p_id: id })).rejects.toThrow('PHOTO_INCOMPLETE');
    expect(await call(t, 'Arun', 'list_photos', { p_trip: t.trip })).toEqual([]);
    await expect(call(t, await db.createUser(), 'add_photo', { p_id: randomUUID(), p_trip: t.trip, p_width: 1, p_height: 1 })).rejects.toThrow('NOT_FOUND');
  });

  test('the uploader or creator can delete a photo, and its files are cleaned up', async () => {
    const t = await makeTrip(db, ['Deepak', 'Arun', 'Vijay']);
    const [one, two] = [await add(t, 'Arun'), await add(t, 'Arun')];
    await expect(call(t, 'Vijay', 'delete_photo', { p_id: one })).rejects.toThrow('FORBIDDEN');
    await call(t, 'Arun', 'delete_photo', { p_id: one });
    await call(t, 'Deepak', 'delete_photo', { p_id: two });
    expect((await edge('clean-photos', t.users.Vijay, {})).body.removed).toBe(4);
    expect(await files(t.users.Arun)).toEqual([]);
    expect((await edge('clean-photos', null, {})).status).toBe(401);
  });

  test('deleting the trip queues every photo file, and archived trips take no new photos', async () => {
    const t = await makeTrip(db, ['Deepak', 'Arun']);
    await add(t, 'Arun');
    await ask(t, 'Deepak', 'archive');
    await vote(t, 'Arun');
    await expect(register(t, 'Arun')).rejects.toThrow('TRIP_ARCHIVED');
    await ask(t, 'Arun', 'delete');
    expect(await vote(t, 'Deepak')).toBe('deleted');
    expect((await edge('clean-photos', t.users.Deepak, {})).body.removed).toBe(2);
    expect(await db.admin('select 1 from storage.objects where name like $1', [`${t.trip}%`])).toEqual([]);
  });

  test('a trip holds at most 30 photos', async () => {
    const t = await makeTrip(db, ['Deepak']);
    await db.admin("insert into public.trip_photos (id, trip_id, uploaded_by, width, height, ready) select gen_random_uuid(), $1, $2, 1, 1, true from generate_series(1, 30)", [t.trip, t.members.Deepak]);
    await expect(register(t, 'Deepak')).rejects.toThrow('TOO_MANY_PHOTOS');
  });
});
