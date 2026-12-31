/**
 * Derives each member's position from the raw records:
 * net = paid − share + sent − received. Positive: should receive money.
 * The database's trip_balances() does the same; an integration test compares them.
 */
export function computeBalances(members, expenses, settlements) {
  const rows = new Map(members.map((m) => [m.id, { ...m, paid: 0, share: 0, sent: 0, received: 0, net: 0 }]));
  for (const e of expenses) {
    rows.get(e.paid_by).paid += e.amount_minor;
    for (const s of e.splits) rows.get(s.member_id).share += s.share_minor;
  }
  for (const s of settlements) {
    if (s.reversed_at) continue;
    rows.get(s.from_member).sent += s.amount_minor;
    rows.get(s.to_member).received += s.amount_minor;
  }
  for (const r of rows.values()) r.net = r.paid - r.share + r.sent - r.received;
  return [...rows.values()];
}
