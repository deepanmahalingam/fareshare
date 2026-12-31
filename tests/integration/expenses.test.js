import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { computeBalances } from '../../src/utils/balances.js';
import { settleUp } from '../../src/utils/settle.js';
import { splitEqually } from '../../src/utils/split.js';
import { expenseArgs, makeTrip, openDatabase } from '../support/fixtures.mjs';

let db;
beforeAll(async () => { db = await openDatabase(); });
afterAll(() => db?.close());
const call = (t, who, fn, args) => db.rpc('authenticated', t.users[who], fn, args);
const save = (t, who, spec) => { const args = expenseArgs(t, spec); return call(t, who, 'save_expense', args).then(() => args); };
const overview = (t, who = 'Deepak', tz = 'UTC') => call(t, who, 'trip_overview', { p_trip: t.trip, p_tz: tz });
const nets = async (t) => Object.fromEntries((await overview(t)).members.map((m) => [m.name, m.net]));
const equal = (names, amount) => Object.fromEntries(splitEqually(amount, names).map((s) => [s.id, s.share]));
const pay = (t, who, from, to, amount, extra = {}) => call(t, who, 'record_settlement', {
  p_id: randomUUID(), p_trip: t.trip, p_from: t.members[from], p_to: t.members[to], p_amount_minor: amount, p_paid_on: '2026-01-13', ...extra,
});
const ALL = ['Deepak', 'Arun', 'Karthik', 'Vijay', 'Rahul'];

describe('balances', () => {
  test('the worked example, from expenses through settlements to zero', async () => {
    const t = await makeTrip(db);
    for (const [payer, amount] of [['Deepak', 500000], ['Arun', 300000], ['Karthik', 200000]]) {
      await save(t, payer, { payer, amount, shares: equal(ALL, amount) });
    }
    expect(await nets(t)).toEqual({ Deepak: 300000, Arun: 100000, Karthik: 0, Vijay: -200000, Rahul: -200000 });
    const { members } = await overview(t);
    const plan = settleUp(members);
    expect(plan).toHaveLength(3);
    for (const p of plan) {
      await call(t, 'Deepak', 'record_settlement', { p_id: randomUUID(), p_trip: t.trip, p_from: p.from, p_to: p.to, p_amount_minor: p.amount, p_paid_on: '2026-01-14' });
    }
    expect(Object.values(await nets(t))).toEqual([0, 0, 0, 0, 0]);
    expect((await overview(t)).total).toBe(1000000);
  });

  test('the database and the browser engine agree on mixed data', async () => {
    const t = await makeTrip(db);
    await save(t, 'Arun', { payer: 'Deepak', amount: 10001, shares: equal(['Arun', 'Vijay', 'Rahul'], 10001) });
    await save(t, 'Vijay', { payer: 'Vijay', amount: 777, shares: { Karthik: 700, Vijay: 77 } });
    await pay(t, 'Arun', 'Arun', 'Deepak', 1000);
    const o = await overview(t);
    const expenses = await call(t, 'Arun', 'list_expenses', { p_trip: t.trip });
    const local = computeBalances(o.members, expenses, o.settlements);
    expect(local.map((m) => m.net)).toEqual(o.members.map((m) => m.net));
    expect(local.reduce((sum, m) => sum + m.net, 0)).toBe(0);
  });

  test('partial and reversed settlements', async () => {
    const t = await makeTrip(db, ['Deepak', 'Arun']);
    const expense = await save(t, 'Deepak', { payer: 'Deepak', amount: 1000, shares: { Arun: 1000 } });
    const id = randomUUID();
    await pay(t, 'Arun', 'Arun', 'Deepak', 400, { p_id: id });
    expect(await nets(t)).toEqual({ Deepak: 600, Arun: -600 });
    await call(t, 'Arun', 'reverse_settlement', { p_id: id });
    expect(await nets(t)).toEqual({ Deepak: 1000, Arun: -1000 });
    const o = await overview(t);
    expect(o.settlements).toHaveLength(1);
    expect(o.recent[0].id).toBe(expense.p_id);
  });

  test('overpayment is refused unless explicitly allowed', async () => {
    const t = await makeTrip(db, ['Deepak', 'Arun']);
    await save(t, 'Deepak', { payer: 'Deepak', amount: 1000, shares: { Arun: 1000 } });
    await expect(pay(t, 'Arun', 'Arun', 'Deepak', 1001)).rejects.toThrow('EXCEEDS_BALANCE');
    await pay(t, 'Arun', 'Arun', 'Deepak', 1001, { p_allow_excess: true });
    expect(await nets(t)).toEqual({ Deepak: -1, Arun: 1 });
  });
});

describe('concurrency and retries', () => {
  test('25 simultaneous expenses from five people are all counted', async () => {
    const t = await makeTrip(db);
    const before = (await overview(t)).revision;
    await Promise.all(Array.from({ length: 25 }, (_, i) => save(t, ALL[i % 5], { payer: ALL[i % 5], amount: 1000 + i, shares: equal(ALL, 1000 + i) })));
    const o = await overview(t);
    expect(o.expense_count).toBe(25);
    expect(o.total).toBe(25 * 1000 + 300);
    expect(o.members.reduce((s, m) => s + m.net, 0)).toBe(0);
    expect(o.revision).toBe(before + 25);
  });

  test('sending the same expense several times stores it once', async () => {
    const t = await makeTrip(db);
    const args = expenseArgs(t, { payer: 'Arun', amount: 500, shares: { Vijay: 500 } });
    await Promise.all(Array.from({ length: 5 }, () => call(t, 'Arun', 'save_expense', args)));
    expect((await overview(t)).expense_count).toBe(1);
  });

  test('two edits of the same version: one wins, the other is told', async () => {
    const t = await makeTrip(db);
    const args = await save(t, 'Arun', { payer: 'Arun', amount: 500, shares: { Vijay: 500 } });
    const results = await Promise.allSettled(['Arun', 'Deepak'].map((who) => call(t, who, 'save_expense', { ...args, p_title: who, p_expected_version: 1 })));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.find((r) => r.status === 'rejected').reason.message).toBe('CONFLICT');
  });

  test('two people marking the same debt as paid records it once', async () => {
    const t = await makeTrip(db, ['Deepak', 'Arun']);
    await save(t, 'Deepak', { payer: 'Deepak', amount: 1000, shares: { Arun: 1000 } });
    const results = await Promise.allSettled([pay(t, 'Arun', 'Arun', 'Deepak', 1000), pay(t, 'Deepak', 'Arun', 'Deepak', 1000)]);
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(await nets(t)).toEqual({ Deepak: 0, Arun: 0 });
  });
});

describe('expense records', () => {
  test('splits must total the amount and invalid values are refused', async () => {
    const t = await makeTrip(db);
    const bad = (spec, match) => expect(save(t, 'Arun', spec)).rejects.toThrow(match);
    await bad({ payer: 'Arun', amount: 1000, shares: { Arun: 500, Vijay: 499 } }, 'SPLIT_MISMATCH');
    await bad({ payer: 'Arun', amount: 1000, shares: {} }, 'SPLIT_MISMATCH');
    await bad({ payer: 'Arun', amount: 0, shares: { Arun: 0 } }, /check constraint/);
    await bad({ payer: 'Arun', amount: 100, shares: { Arun: 200, Vijay: -100 } }, /check constraint/);
    await bad({ payer: 'Arun', amount: 100, shares: { Arun: 100 }, p_category: 'bribes' }, /check constraint/);
    expect((await overview(t)).expense_count).toBe(0);
  });

  test('editing replaces shares and bumps the version', async () => {
    const t = await makeTrip(db);
    const args = await save(t, 'Arun', { payer: 'Arun', amount: 900, shares: { Arun: 300, Vijay: 300, Rahul: 300 } });
    const next = expenseArgs(t, { payer: 'Deepak', amount: 1000, shares: { Vijay: 400, Karthik: 600 } });
    const saved = await call(t, 'Arun', 'save_expense', { ...next, p_id: args.p_id, p_expected_version: 1 });
    expect(saved.version).toBe(2);
    expect(saved.splits.map((s) => s.share_minor).sort()).toEqual([400, 600]);
    expect(await nets(t)).toEqual({ Deepak: 1000, Arun: 0, Karthik: -600, Vijay: -400, Rahul: 0 });
  });

  test('filters, search, sorting and stable pagination', async () => {
    const t = await makeTrip(db);
    for (let i = 0; i < 7; i++) {
      await save(t, 'Arun', { payer: i % 2 ? 'Arun' : 'Deepak', amount: 100 + i, shares: { Vijay: 100 + i }, p_title: `Item ${i}`,
        p_category: i < 3 ? 'fuel' : 'food', p_expense_at: `2026-01-1${Math.floor(i / 2)}T10:00:00Z` });
    }
    const list = (args) => call(t, 'Rahul', 'list_expenses', { p_trip: t.trip, ...args });
    expect(await list({ p_category: 'fuel' })).toHaveLength(3);
    expect(await list({ p_member: t.members.Arun })).toHaveLength(3);
    expect(await list({ p_member: t.members.Vijay })).toHaveLength(7);
    expect(await list({ p_from: '2026-01-11T00:00:00Z', p_to: '2026-01-12T00:00:00Z' })).toHaveLength(2);
    expect((await list({ p_search: 'ITEM 4' })).map((e) => e.title)).toEqual(['Item 4']);
    expect(await list({ p_search: '%' })).toEqual([]);
    for (const oldest of [false, true]) {
      const seen = [];
      for (let last; ;) {
        const page = await list({ p_oldest_first: oldest, p_limit: 3, ...(last && { p_after_at: last.expense_at, p_after_id: last.id }) });
        if (!page.length) break;
        seen.push(...page); last = page.at(-1);
      }
      expect(new Set(seen.map((e) => e.id)).size).toBe(7);
      const times = seen.map((e) => e.expense_at);
      expect(times).toEqual(oldest ? times.toSorted() : times.toSorted().reverse());
    }
  });

  test('daily totals follow the viewer\'s time zone', async () => {
    const t = await makeTrip(db);
    await save(t, 'Arun', { payer: 'Arun', amount: 5, shares: { Vijay: 5 }, p_expense_at: '2026-01-11T20:00:00Z' });
    expect((await overview(t, 'Arun', 'UTC')).daily[0].day).toBe('2026-01-11');
    expect((await overview(t, 'Arun', 'Asia/Kolkata')).daily[0].day).toBe('2026-01-12');
  });
});

describe('participants and archiving', () => {
  test('a participant without records is deleted', async () => {
    const t = await makeTrip(db);
    expect(await call(t, 'Deepak', 'remove_participant', { p_member: t.members.Rahul })).toBe('deleted');
    expect((await overview(t)).members).toHaveLength(4);
  });

  test('a participant with records keeps their history', async () => {
    const t = await makeTrip(db);
    const args = await save(t, 'Rahul', { payer: 'Rahul', amount: 1000, shares: { Rahul: 500, Arun: 500 } });
    await expect(call(t, 'Deepak', 'remove_participant', { p_member: t.members.Rahul })).rejects.toThrow('OUTSTANDING_BALANCE');
    expect(await call(t, 'Deepak', 'remove_participant', { p_member: t.members.Rahul, p_force: true })).toBe('removed');
    expect((await nets(t)).Rahul).toBe(500);
    await expect(call(t, 'Rahul', 'trip_overview', { p_trip: t.trip })).rejects.toThrow('NOT_FOUND');
    await expect(save(t, 'Arun', { payer: 'Rahul', amount: 1, shares: { Arun: 1 } })).rejects.toThrow('MEMBER_REMOVED');
    await expect(save(t, 'Arun', { payer: 'Arun', amount: 1, shares: { Rahul: 1 } })).rejects.toThrow('MEMBER_REMOVED');
    const edited = await call(t, 'Deepak', 'save_expense', { ...args, p_title: 'Fixed typo', p_expected_version: 1 });
    expect(edited.title).toBe('Fixed typo');
    await pay(t, 'Arun', 'Arun', 'Rahul', 500);
    expect((await nets(t)).Rahul).toBe(0);
    await call(t, 'Deepak', 'restore_participant', { p_member: t.members.Rahul });
    expect((await overview(t, 'Rahul')).total).toBe(1000);
  });

  test('the creator cannot be removed and names stay unique', async () => {
    const t = await makeTrip(db);
    await expect(call(t, 'Deepak', 'remove_participant', { p_member: t.members.Deepak, p_force: true })).rejects.toThrow('CANNOT_REMOVE_CREATOR');
    await expect(call(t, 'Deepak', 'add_participant', { p_trip: t.trip, p_name: ' arun ' })).rejects.toThrow('NAME_TAKEN');
  });

  test('an archived trip is read-only until restored', async () => {
    const t = await makeTrip(db);
    const args = await save(t, 'Arun', { payer: 'Arun', amount: 100, shares: { Vijay: 100 } });
    const archive = (value) => db.as('authenticated', t.users.Deepak, (q) => q(`update public.trips set archived_at = ${value} where id = $1`, [t.trip]));
    await archive('now()');
    await expect(save(t, 'Arun', { payer: 'Arun', amount: 100, shares: { Vijay: 100 } })).rejects.toThrow('TRIP_ARCHIVED');
    await expect(call(t, 'Arun', 'delete_expense', { p_id: args.p_id })).rejects.toThrow('TRIP_ARCHIVED');
    await expect(pay(t, 'Vijay', 'Vijay', 'Arun', 100)).rejects.toThrow('TRIP_ARCHIVED');
    expect((await overview(t)).total).toBe(100);
    await archive('null');
    await pay(t, 'Vijay', 'Vijay', 'Arun', 100);
  });

  test('currency is locked once money is recorded', async () => {
    const t = await makeTrip(db);
    const change = (c) => db.as('authenticated', t.users.Deepak, (q) => q('update public.trips set currency = $2 where id = $1', [t.trip, c]));
    await change('USD');
    await save(t, 'Arun', { payer: 'Arun', amount: 100, shares: { Vijay: 100 } });
    await expect(change('EUR')).rejects.toThrow(/foreign key/);
  });

  test('deleting an auth user keeps the trip and frees the name', async () => {
    const t = await makeTrip(db);
    await save(t, 'Arun', { payer: 'Arun', amount: 100, shares: { Vijay: 100 } });
    await db.admin('delete from auth.users where id = $1', [t.users.Arun]);
    const o = await overview(t);
    expect(o.total).toBe(100);
    expect(o.members.find((m) => m.name === 'Arun').claimed).toBe(false);
  });

  test('the documented SQL gives a creator on a new device their trip back', async () => {
    const t = await makeTrip(db);
    const device = await db.createUser();
    const steps = [...readFileSync(new URL('../../docs/SECURITY.md', import.meta.url), 'utf8').matchAll(/```sql\n([\s\S]*?)```/g)]
      .map((m) => m[1].replaceAll('TRIP-ID', t.trip).replaceAll('CREATOR-NAME', 'Deepak'));
    expect(steps).toHaveLength(2);
    await db.admin(steps[0]);
    await db.rpc('service_role', null, 'service_create_invitation', { p_user: t.users.Deepak, p_trip: t.trip, p_token_hash: 'c'.repeat(64), p_expires_at: null });
    await db.rpc('service_role', null, 'service_join_trip', { p_user: device, p_ip_key: 'x', p_token_hash: 'c'.repeat(64), p_name: null, p_member: t.members.Deepak });
    await db.admin(steps[1]);
    expect((await db.rpc('authenticated', device, 'trip_overview', { p_trip: t.trip })).is_creator).toBe(true);
  });
});
