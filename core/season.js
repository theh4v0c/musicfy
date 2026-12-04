'use strict';
/* A date-bounded season filter for a library.
 *
 * For a shop or a family room: for a window of dates the library answers with Christmas
 * music only, and playback of anything else is refused at the stream, not merely hidden in
 * the interface. Three things decide "allowed":
 *   - the track has audio on this server (a catalogue row cannot play);
 *   - its title, album or artist names Christmas, in English or Portuguese;
 *   - it is not on the block list (an explicit or otherwise unsuitable recording that still
 *     carries a Christmas name).
 * The lock is a setting, so the owner can turn it off; the dates make it expire by itself.
 */

/* Word boundaries matter: "Natalie" is not "Natal", and "Watermelon Sugar" is not Christmas
 * because a remixer is called Natalie. */
const TERMS = [
  /\bchristmas\b/i, /\bx-?mas\b/i, /\bnatal\b/i, /\bnavidad\b/i, /\bno[eë]l\b/i,
  /\bjingle\b/i, /\bsanta\b/i, /\brudolph\b/i, /\bfrosty\b/i, /\bsleigh\b/i,
  /\bbethlehem\b/i, /\bhark\b/i, /\badeste\b/i, /\bfeliz natal\b/i, /\bmerry\b/i,
  /\bsilent night\b/i, /\blet it snow\b/i, /\bwinter wonderland\b/i, /\blittle drummer\b/i,
  /\bo holy night\b/i, /\baway in a manger\b/i, /\bdeck the halls\b/i, /\btwelve days\b/i,
  /\bsilver bells\b/i, /\bwhite christmas\b/i, /\bblue christmas\b/i, /\bholiday season\b/i,
  /\bpapai noel\b/i, /\bbom velhinho\b/i, /\bpres[eé]pio\b/i, /\bceia\b/i,
  /\bnew year\b/i, /\bano novo\b/i, /\bréveillon\b/i, /\breveillon\b/i,
];

function isSeasonal(track) {
  if (!track) return false;
  const hay = `${track.title || ''} ${track.album || ''} ${track.artist || ''}`;
  return TERMS.some((re) => re.test(hay));
}

/* The filter is on when the setting says so and the clock has not passed its end date. An end
 * date at midnight local time: 2026-12-26 means the 26th is over. */
function lockUntil(lock) {
  const at = Date.parse(String(lock && lock.until || ''));
  return Number.isFinite(at) ? at + 86400000 : Infinity;
}

function active(lock, now = Date.now()) {
  if (!lock || !lock.on) return false;
  return now < lockUntil(lock);
}

/* A store does not want a remix, a sped-up edit or a nightcore version of a carol, whatever
 * the playlist says. */
const EDIT = /\b(remix|rmx|sped\s*up|slowed|nightcore|8d|bass\s*boosted|mashup|bootleg|flip)\b/i;

/* Genres that do not belong in a family-safe window, even when someone
 * filed the track in a Christmas playlist. */
const UNSAFE_FAMILY = new Set(['hip hop', 'metal']);

/* The one predicate the server applies everywhere: audio on disk, a Christmas name or a
 * Christmas playlist, no remix, and a family-safe genre. */
/* Audio on disk, a family-safe genre, and not an edit of a song. This is what "store safe"
 * means mechanically; the holiday name or playlist decides the rest. */
function usable(track) {
  if (!track) return false;
  if (!(track.owned || track.owned === 1)) return false;
  if (track.genre_family && UNSAFE_FAMILY.has(String(track.genre_family).toLowerCase())) return false;
  if (EDIT.test(String(track.title || '')) || EDIT.test(String(track.album || ''))) return false;
  return true;
}

function allows(lock, track) {
  if (!active(lock)) return true;
  if (!track) return false;
  // a computed set (owned + a playlist named for the season, minus the block list) wins
  if (lock._ids instanceof Set) return lock._ids.has(Number(track.id));
  if (!usable(track)) return false;
  if (new Set((lock.block || []).map(Number)).has(Number(track.id))) return false;
  return isSeasonal(track);
}

/* The same song recorded by six artists is six rows and one song. The filter keeps the
 * one played most, then the older row. Playlists are untouched; the others are simply not
 * offered while the filter is on. */
const titleKey = (s) => String(s || '')
  .toLowerCase()
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

module.exports = { TERMS, isSeasonal, active, allows, usable, lockUntil, titleKey };
