'use strict';
/* A row's identity: artist + title, folded. It is a hint for matching a download to a row,
 * never a licence to delete one. Two rows can fold to the same string — a remaster, a live
 * take, the same song on two albums — and both belong to the owner.
 *
 * `planKeys` is deliberately pure: the boot path asks it which rows still need a key, and the
 * answer never gives two rows the same one. Nothing is written here, so a test can prove the
 * property without a database. */

function foldLower(s) {
  return String(s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function dupKeyOf(artist, title) {
  const norm = (s) => foldLower(s)
    .replace(/\((?:feat\.?|ft\.?|with)[^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\s+-\s+(?:remaster(?:ed)?|remastered \d+|single version|album version|radio edit)\b.*$/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return `${norm(artist)}|${norm(title)}`;
}

/* rows: [{ id, artist, title, key }] → [{ id, key }] for the rows that had no key.
 * - an existing key is never rewritten: a coarser re-fold can collide two different rows,
 *   and the merge that followed such a collision once deleted 94 rows of a live library;
 * - a new key that is already taken gets a suffix, so every row stays addressable. */
function planKeys(rows) {
  const taken = new Set((rows || []).map((r) => r && r.key).filter(Boolean));
  const out = [];
  for (const r of rows || []) {
    if (!r || r.key) continue;
    const base = dupKeyOf(r.artist, r.title);
    let key = base;
    for (let n = 2; taken.has(key); n += 1) key = `${base}#${n}`;
    taken.add(key);
    out.push({ id: r.id, key });
  }
  return out;
}

/* A year is four digits. Some sources hand back a float rendered as text ("2026.0") or a
 * full date ("2026-01-09"); both used to land in the column verbatim and then in the
 * interface and in the ID3 TDRC frame. One function, applied at every write. */
function cleanYear(v) {
  if (v === null || v === undefined || v === '') return null;
  const m = String(v).trim().match(/^([0-9]{4})/);
  const n = m ? Number(m[1]) : Math.trunc(Number(v));
  if (!Number.isFinite(n) || n < 1000 || n > 3000) return null;
  return String(n);
}

module.exports = { dupKeyOf, planKeys, cleanYear };
