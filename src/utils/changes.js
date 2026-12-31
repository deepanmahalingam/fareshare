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

  const photosKnown = new Set(before.recent_photos?.map((p) => p.id));
  const newestPhoto = Math.max(0, ...(before.recent_photos ?? []).map((p) => Date.parse(p.created_at)));
  const added = {};
  for (const p of after.recent_photos ?? []) {
    if (p.uploaded_by !== me && !photosKnown.has(p.id) && Date.parse(p.created_at) > newestPhoto) added[p.uploaded_by] = (added[p.uploaded_by] ?? 0) + 1;
  }
  for (const [id, n] of Object.entries(added)) lines.push(`${name[id]} added ${n === 1 ? 'a photo' : `${n} photos`}`);

  if (trip.album_url && trip.album_url !== before.trip.album_url && trip.album_by !== me) lines.push(`${name[trip.album_by]} shared a photo album`);

  const [was, is] = [before.closure, after.closure];
  if (is && is.id !== was?.id && is.requested_by !== me) lines.push(`${name[is.requested_by]} asked to ${is.action} this trip`);
  if (is && is.id === was?.id) for (const id of is.approved) if (id !== me && !was.approved.includes(id)) lines.push(`${name[id]} approved the request to ${is.action}`);
  if (was && !is) lines.push(trip.archived_at && !before.trip.archived_at ? 'Everyone approved. The trip is archived' : `The request to ${was.action} this trip was cancelled`);
  return lines;
}

/** Ids of rows that are new since the last load, by anyone. */
export function newIds(before, after) {
  const known = new Set([...before.recent, ...before.settlements].map((r) => r.id));
  return [...after.recent, ...after.settlements].map((r) => r.id).filter((id) => !known.has(id));
}
