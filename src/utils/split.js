// Turns an amount into integer shares that always add up exactly.

/**
 * Divides by integer weights using the largest-remainder method. Equal
 * remainders go to earlier people, so every device gets the same answer.
 * BigInt keeps amount × weight exact.
 */
function splitByWeight(amount, people) {
  const total = people.reduce((sum, p) => sum + BigInt(p.weight), 0n);
  const rows = people.map((p, index) => {
    const product = BigInt(amount) * BigInt(p.weight);
    return { id: p.id, index, share: Number(product / total), remainder: product % total };
  });
  let left = amount - rows.reduce((sum, r) => sum + r.share, 0);
  const order = rows.toSorted((a, b) =>
    a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1);
  for (const row of order) {
    if (left === 0) break;
    row.share += 1;
    left -= 1;
  }
  return rows.map(({ id, share }) => ({ id, share }));
}

export function splitEqually(amount, ids) {
  return ids.length ? splitByWeight(amount, ids.map((id) => ({ id, weight: 1 }))) : [];
}

/** people: [{ id, bp }] in basis points (100% = 10000). Null unless they total 100%. */
export function splitByPercent(amount, people) {
  if (people.reduce((sum, p) => sum + p.bp, 0) !== 10000) return null;
  return splitByWeight(amount, people.map((p) => ({ id: p.id, weight: p.bp })));
}

/** Amount still to assign in a custom split: 0 = exact, negative = over. */
export function remainingToAssign(amount, shares) {
  return amount - shares.reduce((sum, share) => sum + share, 0);
}

/** "33.33" → 3333 basis points, or null. */
export function parsePercent(text) {
  const match = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(String(text).trim());
  if (!match) return null;
  const bp = Number(match[1] + (match[2] ?? '').padEnd(2, '0'));
  return bp <= 10000 ? bp : null;
}
