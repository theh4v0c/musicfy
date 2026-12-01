'use strict';
/* Which kind of fact the mast leads with, on a given day.
 *
 * The greeting used to alternate two kinds and name the first row of an unordered query, so
 * the same sentence came back every other day for weeks. This is the rotation it should have
 * had, written as a pure function so it can be proven: one kind per day, in a fixed ring,
 * skipping whatever the library cannot offer.
 *
 * `available` is a Map or an object keyed by kind. Returns the chosen candidate (whatever was
 * stored under the key) or null when there is nothing to say.
 */
const RING = ['hour', 'stale', 'stranger', 'new'];

function ringPick(available, day) {
  if (!available) return null;
  const get = (k) => (typeof available.get === 'function' ? available.get(k) : available[k]) || null;
  const start = Math.abs(Math.trunc(Number(day) || 0)) % RING.length;
  for (let i = 0; i < RING.length; i += 1) {
    const hit = get(RING[(start + i) % RING.length]);
    if (hit) return hit;
  }
  return null;
}

module.exports = { ringPick, RING };
