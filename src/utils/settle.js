/**
 * Finds the transfers that clear all balances.
 *
 * A group of k people whose balances sum to zero settles in k − 1 transfers, so
 * the fewest transfers come from splitting everyone into as many zero-sum groups
 * as possible. Finding those groups takes 2^n steps, so it is done exactly up to
 * EXACT_LIMIT people with a balance. Beyond that, a greedy pass gives a correct
 * plan of at most n − 1 transfers that may not be the shortest.
 */
export const EXACT_LIMIT = 16;

/** @param {{id: string, net: number}[]} balances @returns {{from, to, amount}[]} */
export function settleUp(balances) {
  const open = balances.filter((b) => b.net !== 0).map(({ id, net }) => ({ id, net }));
  if (open.some((b) => !Number.isSafeInteger(b.net))) throw new Error('Balances must be integers');
  if (open.reduce((sum, b) => sum + b.net, 0) !== 0) throw new Error('Balances must add up to zero');
  const groups = open.length <= EXACT_LIMIT ? zeroSumGroups(open) : [open];
  return groups.flatMap(settleGroup);
}

function zeroSumGroups(people) {
  const n = people.length;
  if (n === 0) return [];
  const size = 1 << n;
  const sum = new Float64Array(size); // holds exact integers up to 2^53
  const best = new Uint8Array(size); // most zero-sum prefixes when people are added one by one
  const last = new Int8Array(size); // person added last on that best path
  for (let mask = 1; mask < size; mask++) {
    const low = 31 - Math.clz32(mask & -mask);
    sum[mask] = sum[mask & (mask - 1)] + people[low].net;
    let top = -1;
    for (let i = 0; i < n; i++) {
      if (mask & (1 << i) && best[mask ^ (1 << i)] > top) {
        top = best[mask ^ (1 << i)];
        last[mask] = i;
      }
    }
    best[mask] = top + (sum[mask] === 0 ? 1 : 0);
  }
  // Walk back from "everyone"; each zero-sum mask on the way ends a group.
  const groups = [];
  for (let mask = size - 1; mask; mask ^= 1 << last[mask]) {
    if (sum[mask] === 0) groups.push([]);
    groups.at(-1).push(last[mask]);
  }
  return groups.map((g) => g.sort((a, b) => a - b).map((i) => people[i])).reverse();
}

/** Largest debtor pays largest creditor; ties keep the original order. */
function settleGroup(group) {
  const bySize = (a, b) => b.left - a.left;
  const debtors = group.filter((p) => p.net < 0).map((p) => ({ id: p.id, left: -p.net })).sort(bySize);
  const creditors = group.filter((p) => p.net > 0).map((p) => ({ id: p.id, left: p.net })).sort(bySize);
  const transfers = [];
  let d = 0;
  let c = 0;
  while (d < debtors.length) {
    const amount = Math.min(debtors[d].left, creditors[c].left);
    transfers.push({ from: debtors[d].id, to: creditors[c].id, amount });
    if ((debtors[d].left -= amount) === 0) d++;
    if ((creditors[c].left -= amount) === 0) c++;
  }
  return transfers;
}
