import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { expenseArgs, makeTrip, openDatabase } from '../support/fixtures.mjs';

let db, a, b, outsider;
const TABLES = ['profiles', 'trips', 'trip_members', 'trip_invitations', 'expenses', 'expense_splits', 'settlements', 'trip_activity', 'trip_photos', 'trip_closures', 'trip_closure_votes'];
const call = (user, fn, args) => db.rpc('authenticated', user, fn, args);
const sql = (user, text, params) => db.as('authenticated', user, (q) => q(text, params));
const insertExpense = (user, t, createdBy, id = randomUUID()) => db.as('authenticated', user, async (q) => {
  await q(`insert into public.expenses (id, trip_id, title, amount_minor, currency, category, paid_by, split_method, expense_at, created_by)
           values ($1, $2, 'Direct', 100, 'INR', 'food', $3, 'equal', now(), $3)`, [id, t.trip, createdBy]);
  await q('insert into public.expense_splits (trip_id, expense_id, member_id, share_minor) values ($1, $2, $3, 100)', [t.trip, id, createdBy]);
});

beforeAll(async () => {
  db = await openDatabase();
  a = await makeTrip(db);
  b = await makeTrip(db, ['Maya', 'Noor']);
  outsider = await db.createUser();
  for (const [t, payer, other] of [[a, 'Arun', 'Vijay'], [b, 'Maya', 'Noor']]) {
    t.expense = expenseArgs(t, { payer, amount: 1000, shares: { [payer]: 500, [other]: 500 } });
    await call(t.users[payer], 'save_expense', t.expense);
    t.settlement = randomUUID();
    await call(t.users[other], 'record_settlement', {
      p_id: t.settlement, p_trip: t.trip, p_from: t.members[other], p_to: t.members[payer], p_amount_minor: 100, p_paid_on: '2026-01-12',
    });
  }
});
afterAll(() => db?.close());

describe('unauthorized access', () => {
  test('RLS is enabled on every public table', async () => {
    const rows = await db.admin("select relname, relrowsecurity from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'");
    expect(rows.map((r) => r.relname).sort()).toEqual([...TABLES].sort());
    expect(rows.every((r) => r.relrowsecurity)).toBe(true);
  });

  test('the anon role can read no table and call no function', async () => {
    for (const table of TABLES) {
      await expect(db.as('anon', null, (q) => q(`select * from public.${table}`))).rejects.toThrow(/permission denied/);
    }
    const fns = await db.admin("select oid::regprocedure::text f from pg_proc where pronamespace in ('public'::regnamespace, 'private'::regnamespace) and prorettype <> 'trigger'::regtype and has_function_privilege('anon', oid, 'execute')");
    expect(fns).toEqual([]);
  });

  test('signed-in users cannot call the service functions', async () => {
    const fns = await db.admin("select proname from pg_proc where pronamespace = 'public'::regnamespace and proname like 'service_%' and has_function_privilege('authenticated', oid, 'execute')");
    expect(fns).toEqual([]);
    await expect(call(a.users.Deepak, 'service_join_trip', { p_user: outsider, p_ip_key: 'x', p_token_hash: 'x', p_name: 'x' })).rejects.toThrow(/permission denied/);
  });

  test('a signed-in outsider sees nothing', async () => {
    for (const table of TABLES.filter((t) => t !== 'trip_invitations')) {
      expect(await sql(outsider, `select * from public.${table}`)).toEqual([]);
    }
    expect(await sql(outsider, 'select id from public.trip_invitations')).toEqual([]);
    expect(await call(outsider, 'my_trips')).toEqual([]);
    await expect(call(outsider, 'trip_overview', { p_trip: a.trip })).rejects.toThrow('NOT_FOUND');
    expect(await call(outsider, 'list_expenses', { p_trip: a.trip })).toEqual([]);
    expect(await call(outsider, 'trip_balances', { p_trip: a.trip })).toEqual([]);
  });

  test('an outsider can write nothing', async () => {
    await expect(call(outsider, 'save_expense', { ...a.expense, p_id: randomUUID() })).rejects.toThrow('NOT_FOUND');
    await expect(call(outsider, 'delete_expense', { p_id: a.expense.p_id })).rejects.toThrow('NOT_FOUND');
    await expect(call(outsider, 'reverse_settlement', { p_id: a.settlement })).rejects.toThrow('NOT_FOUND');
    await expect(call(outsider, 'add_participant', { p_trip: a.trip, p_name: 'Me' })).rejects.toThrow('NOT_FOUND');
    await expect(insertExpense(outsider, a, a.members.Arun)).rejects.toThrow(/row-level security/);
    await expect(sql(outsider, 'insert into public.trip_members (trip_id, user_id, display_name) values ($1, $2, $3)', [a.trip, outsider, 'X'])).rejects.toThrow(/permission denied/);
    await expect(sql(outsider, "insert into public.trips (name, start_date, end_date) values ('x', now(), now())")).rejects.toThrow(/permission denied/);
  });
});

describe('trip isolation', () => {
  test('members only see their own trip', async () => {
    expect((await call(a.users.Arun, 'my_trips')).map((t) => t.id)).toEqual([a.trip]);
    for (const table of ['trip_members', 'expenses', 'expense_splits', 'settlements']) {
      const rows = await sql(a.users.Arun, `select distinct trip_id from public.${table}`);
      expect(rows).toEqual([{ trip_id: a.trip }]);
    }
  });

  test('an expense or settlement cannot reference another trip\'s participants', async () => {
    await expect(call(a.users.Arun, 'save_expense', { ...a.expense, p_id: randomUUID(), p_paid_by: b.members.Maya })).rejects.toThrow(/foreign key/);
    await expect(call(a.users.Arun, 'save_expense', { ...a.expense, p_id: randomUUID(), p_splits: [{ member_id: b.members.Maya, share_minor: 1000 }] })).rejects.toThrow(/foreign key/);
    await expect(call(a.users.Arun, 'record_settlement', {
      p_id: randomUUID(), p_trip: a.trip, p_from: a.members.Arun, p_to: b.members.Maya, p_amount_minor: 1, p_paid_on: '2026-01-12', p_allow_excess: true,
    })).rejects.toThrow(/foreign key/);
  });

  test('editing with another trip\'s expense id fails', async () => {
    await expect(call(a.users.Deepak, 'save_expense', { ...a.expense, p_id: b.expense.p_id, p_expected_version: 1 })).rejects.toThrow('NOT_FOUND');
  });
});

describe('expense policies', () => {
  test('a member can insert directly, but only as themselves', async () => {
    await insertExpense(a.users.Rahul, a, a.members.Rahul);
    await expect(insertExpense(a.users.Rahul, a, a.members.Deepak)).rejects.toThrow(/row-level security/);
  });

  test('only the recorder or the trip creator can edit', async () => {
    const edit = (user, version) => call(a.users[user], 'save_expense', { ...a.expense, p_title: `By ${user}`, p_expected_version: version });
    await expect(edit('Vijay', 1)).rejects.toThrow('FORBIDDEN');
    expect((await edit('Arun', 1)).version).toBe(2);
    expect((await edit('Deepak', 2)).title).toBe('By Deepak');
    expect(await sql(a.users.Vijay, "update public.expenses set title = 'hacked' where id = $1 returning id", [a.expense.p_id])).toEqual([]);
    expect(await sql(a.users.Vijay, 'update public.expense_splits set share_minor = 0 where expense_id = $1 returning id', [a.expense.p_id])).toEqual([]);
  });

  test('ownership columns cannot be updated', async () => {
    await expect(sql(a.users.Arun, 'update public.expenses set created_by = $1', [a.members.Vijay])).rejects.toThrow(/permission denied/);
    await expect(sql(a.users.Arun, 'update public.expenses set trip_id = $1', [b.trip])).rejects.toThrow(/permission denied/);
  });

  test('the split total is enforced even for direct writes', async () => {
    await expect(sql(a.users.Arun, 'update public.expense_splits set share_minor = 1 where expense_id = $1', [a.expense.p_id])).rejects.toThrow('SPLIT_MISMATCH');
    await expect(sql(a.users.Arun, 'update public.expenses set amount_minor = 5 where id = $1', [a.expense.p_id])).rejects.toThrow('SPLIT_MISMATCH');
    await expect(sql(a.users.Arun, 'delete from public.expense_splits where expense_id = $1', [a.expense.p_id])).rejects.toThrow('SPLIT_MISMATCH');
  });

  test('only the recorder or the trip creator can delete', async () => {
    const mine = { ...a.expense, p_id: randomUUID() };
    await call(a.users.Arun, 'save_expense', mine);
    await expect(call(a.users.Vijay, 'delete_expense', { p_id: mine.p_id })).rejects.toThrow('FORBIDDEN');
    await call(a.users.Arun, 'delete_expense', { p_id: mine.p_id });
    expect(await db.admin('select 1 from public.expense_splits where expense_id = $1', [mine.p_id])).toEqual([]);
  });
});

describe('settlement policies', () => {
  const insert = (user, recordedBy) => sql(a.users[user], `insert into public.settlements
    (id, trip_id, from_member, to_member, amount_minor, currency, paid_on, recorded_by) values ($1, $2, $3, $4, 1, 'INR', now(), $5)`,
    [randomUUID(), a.trip, a.members.Vijay, a.members.Arun, a.members[recordedBy]]);

  test('members record only as themselves', async () => {
    await insert('Rahul', 'Rahul');
    await expect(insert('Rahul', 'Arun')).rejects.toThrow(/row-level security/);
  });

  test('settlements cannot be edited or deleted directly, even by the creator', async () => {
    await expect(sql(a.users.Deepak, 'update public.settlements set amount_minor = 5')).rejects.toThrow(/permission denied/);
    await expect(sql(a.users.Deepak, 'delete from public.settlements')).rejects.toThrow(/permission denied/);
  });

  test('reversal needs the recorder, recipient or creator', async () => {
    await expect(call(a.users.Rahul, 'reverse_settlement', { p_id: a.settlement })).rejects.toThrow('FORBIDDEN');
    await call(a.users.Arun, 'reverse_settlement', { p_id: a.settlement });
    const [row] = await db.admin('select reversed_by from public.settlements where id = $1', [a.settlement]);
    expect(row.reversed_by).toBe(a.members.Arun);
  });
});

describe('creator-only operations', () => {
  test('members cannot edit, archive, delete or take over the trip', async () => {
    const update = (user, set) => sql(a.users[user], `update public.trips set ${set} where id = $1 returning id`, [a.trip]);
    expect(await update('Arun', "name = 'Mine'")).toEqual([]);
    for (const user of ['Arun', 'Deepak']) { // not even the creator, directly
      await expect(update(user, 'archived_at = now()')).rejects.toThrow(/permission denied/);
      await expect(sql(a.users[user], 'delete from public.trips where id = $1', [a.trip])).rejects.toThrow(/permission denied/);
    }
    await expect(update('Arun', `creator_id = '${a.users.Arun}'`)).rejects.toThrow(/permission denied/);
    expect(await update('Deepak', "name = 'Goa 2026'")).toHaveLength(1);
  });

  test('members cannot manage participants', async () => {
    for (const [fn, args] of [
      ['add_participant', { p_trip: a.trip, p_name: 'New' }],
      ['remove_participant', { p_member: a.members.Vijay, p_force: true }],
      ['restore_participant', { p_member: a.members.Vijay }],
      ['release_participant', { p_member: a.members.Vijay }],
    ]) await expect(call(a.users.Arun, fn, args)).rejects.toThrow('FORBIDDEN');
  });

  test('nobody can change another member\'s identity', async () => {
    await expect(call(a.users.Arun, 'rename_participant', { p_member: a.members.Vijay, p_name: 'X' })).rejects.toThrow('FORBIDDEN');
    await expect(call(a.users.Deepak, 'rename_participant', { p_member: a.members.Vijay, p_name: 'X' })).rejects.toThrow('FORBIDDEN');
    await expect(sql(a.users.Vijay, 'update public.trip_members set user_id = null')).rejects.toThrow(/permission denied/);
    await call(a.users.Vijay, 'rename_participant', { p_member: a.members.Vijay, p_name: 'Vijay K' });
    await call(a.users.Vijay, 'rename_participant', { p_member: a.members.Vijay, p_name: 'Vijay' });
  });

  test('invitation hashes are unreadable and other members see no invitations', async () => {
    await db.rpc('service_role', null, 'service_create_invitation', { p_user: a.users.Deepak, p_trip: a.trip, p_token_hash: 'a'.repeat(64), p_expires_at: null });
    await expect(sql(a.users.Deepak, 'select token_hash from public.trip_invitations')).rejects.toThrow(/permission denied/);
    expect(await sql(a.users.Deepak, 'select id from public.trip_invitations')).toHaveLength(1);
    expect(await sql(a.users.Arun, 'select id from public.trip_invitations')).toEqual([]);
  });

  test('profiles are private to their owner', async () => {
    expect(await sql(a.users.Arun, 'select id from public.profiles')).toEqual([{ id: a.users.Arun }]);
    await expect(sql(a.users.Arun, 'update public.profiles set id = $1', [outsider])).rejects.toThrow(/permission denied/);
  });

  test('an approved deletion removes the trip and everything in it', async () => {
    const t = await makeTrip(db, ['Zed', 'Yan']);
    await call(t.users.Zed, 'save_expense', expenseArgs(t, { payer: 'Zed', amount: 10, shares: { Yan: 10 } }));
    await call(t.users.Zed, 'record_settlement', { p_id: randomUUID(), p_trip: t.trip, p_from: t.members.Yan, p_to: t.members.Zed, p_amount_minor: 10, p_paid_on: '2026-01-12' });
    expect(await call(t.users.Yan, 'request_closure', { p_trip: t.trip, p_action: 'delete' })).toBe('pending');
    const { closure } = await call(t.users.Zed, 'trip_overview', { p_trip: t.trip });
    expect(await call(t.users.Zed, 'vote_closure', { p_trip: t.trip, p_closure: closure.id, p_approve: true })).toBe('deleted');
    for (const table of ['trip_members', 'expenses', 'expense_splits', 'settlements', 'trip_activity']) {
      expect(await db.admin(`select 1 from public.${table} where trip_id = $1`, [t.trip])).toEqual([]);
    }
  });
});
