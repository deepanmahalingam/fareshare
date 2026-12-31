import { randomUUID } from 'node:crypto';
import { inject } from 'vitest';
import { createHandler } from '../../supabase/functions/_shared/http.ts';
import { cleanPhotos } from '../../supabase/functions/clean-photos/action.ts';
import { joinTrip } from '../../supabase/functions/join-trip/action.ts';
import { manageInvitation } from '../../supabase/functions/manage-invitation/action.ts';
import { createDatabase } from './postgres.mjs';

export const openDatabase = () =>
  createDatabase(inject('pgPort'), `t_${randomUUID().replaceAll('-', '')}`);

/** The real Edge Function handlers on top of a test database. The bearer token is the user id. */
export function edgeFunctions(db) {
  const deps = {
    getUserId: async (token) => (await db.admin('select id from auth.users where id::text = $1', [token]))[0]?.id ?? null,
    rpc: (fn, args) => db.rpc('service_role', null, fn, args),
    removeFiles: async (paths) => { await db.admin("delete from storage.objects where bucket_id = 'trip-photos' and name = any($1)", [paths]); },
    ipSecret: 'test-secret',
    allowedOrigins: [],
  };
  const handlers = { 'join-trip': createHandler(deps, joinTrip), 'manage-invitation': createHandler(deps, manageInvitation), 'clean-photos': createHandler(deps, cleanPhotos) };
  return async (name, user, body, ip = '10.0.0.1') => {
    const headers = { 'content-type': 'application/json', 'x-forwarded-for': ip };
    if (user) headers.authorization = `Bearer ${user}`;
    const response = await handlers[name](new Request('http://localhost', {
      method: 'POST', headers, body: JSON.stringify(body),
    }));
    return { status: response.status, body: await response.json() };
  };
}

/** A trip whose members all have their own user. Returns ids keyed by name. */
export async function makeTrip(db, names = ['Deepak', 'Arun', 'Karthik', 'Vijay', 'Rahul'], extra = {}) {
  const users = {};
  for (const name of names) users[name] = await db.createUser();
  const [creator, ...rest] = names;
  const trip = randomUUID();
  await db.rpc('authenticated', users[creator], 'create_trip', {
    p_id: trip, p_name: 'Goa', p_destination: 'Goa', p_start_date: '2026-01-10', p_end_date: '2026-01-14',
    p_currency: 'INR', p_description: '', p_my_name: creator, p_participants: rest, ...extra,
  });
  for (const name of rest) {
    await db.admin('insert into public.profiles (id, display_name) values ($1, $2)', [users[name], name]);
    await db.admin('update public.trip_members set user_id = $1 where trip_id = $2 and display_name = $3', [users[name], trip, name]);
  }
  const rows = await db.admin('select id, display_name from public.trip_members where trip_id = $1', [trip]);
  return { trip, users, members: Object.fromEntries(rows.map((r) => [r.display_name, r.id])) };
}

export function expenseArgs(t, { payer, amount, shares, ...overrides }) {
  return {
    p_id: randomUUID(), p_trip: t.trip, p_title: 'Dinner', p_description: '', p_amount_minor: amount,
    p_category: 'food', p_paid_by: t.members[payer], p_expense_at: '2026-01-11T14:00:00Z', p_split_method: 'custom',
    p_splits: Object.entries(shares).map(([name, share_minor]) => ({ member_id: t.members[name], share_minor })),
    ...overrides,
  };
}
