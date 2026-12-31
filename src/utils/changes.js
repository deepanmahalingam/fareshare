import { formatMoney } from './money.js';

/**
 * What other people did between two loads of a trip, as short sentences for a
 * notice. Your own actions are left out: you already saw them happen.
 */
export function describeChanges(before, after) {
  const { me, trip } = after;
  const name = Object.fromEntries(after.members.map((m) => [m.id, m.name]));
  const money = (n) => formatMoney(n, trip.currency);
  const lines = [];

  const joined = new Set(before.members.filter((m) => m.claimed).map((m) => m.id));
  for (const m of after.members) if (m.claimed && !joined.has(m.id) && m.id !== me) lines.push(`${m.name} joined the trip`);

  const known = new Map(before.recent.map((e) => [e.id, e]));
  // "recent" holds five rows: deleting one brings an older row into it, which is not news.
  const newest = Math.max(0, ...before.recent.map((e) => Date.parse(e.created_at)));
  for (const e of after.recent) {
    if (e.created_by === me || known.has(e.id) || Date.parse(e.created_at) <= newest) continue;
    lines.push(`${name[e.created_by]} added ${e.title}, ${money(e.amount_minor)}`);
  }

  const paid = new Map(before.settlements.map((s) => [s.id, s]));
  for (const s of after.settlements) {
    const old = paid.get(s.id);
    const to = s.to_member === me ? 'you' : name[s.to_member];
    const from = s.from_member === me ? 'you' : name[s.from_member];
    if (!old && !s.reversed_at && s.recorded_by !== me) lines.push(`${name[s.recorded_by]} recorded ${money(s.amount_minor)} from ${from} to ${to}`);
    else if (old && !old.reversed_at && s.reversed_at && s.reversed_by !== me) lines.push(`${name[s.reversed_by]} reversed a ${money(s.amount_minor)} payment`);
  }
  return lines;
}

/** Ids of rows that are new since the last load, by anyone. */
export function newIds(before, after) {
  const known = new Set([...before.recent, ...before.settlements].map((r) => r.id));
  return [...after.recent, ...after.settlements].map((r) => r.id).filter((id) => !known.has(id));
}
