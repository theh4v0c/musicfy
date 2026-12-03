'use strict';
/* What a track is called after it arrives from a web source.
 *
 * yt-dlp gives us a video title and an uploader. The uploader is often a username
 * ("music4life2009"), and the title is often "Artist - Song (Official Video)". Writing both
 * straight into the library produced exactly what the owner reported: artist and song
 * together in the title field, and a random username in the artist (and album) field.
 *
 * One function decides, in order of confidence:
 *   1. a channel that says it is the artist ("X - Topic", "XVEVO") wins;
 *   2. a title that reads "Artist - Song" is split, when the artist is missing or looks like
 *      a username;
 *   3. a real-looking artist field is kept, and only the title is cleaned.
 * A username is never promoted to artist: an empty artist is honest and repairable, a wrong
 * one is not.
 */

const NOISE = [
  /\((?:official\s*(?:music\s*|lyric\s*)?(?:video|audio)|lyrics?|lyric\s*video|visuali[sz]er|audio|hd|hq|4k|8k|mv|m\/v|explicit|clean|remastered\s*\d{4})\)/gi,
  /\[(?:official\s*(?:music\s*)?(?:video|audio)|lyrics?|lyric\s*video|visuali[sz]er|audio|hd|hq|4k|8k|mv|m\/v|explicit|clean)\]/gi,
  /\b(?:official\s*(?:music\s*)?video|official\s*audio|lyric\s*video|visuali[sz]er)\b/gi,
];

const fold = (v) => String(v || '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function cleanText(s) {
  let v = String(s || '');
  for (const re of NOISE) v = v.replace(re, ' ');
  v = v.replace(/\s*[-–—]\s*$/, '').replace(/^\s*[-–—]\s*/, '');
  v = v.replace(/\s{2,}/g, ' ').replace(/\s*([,;])\s*/g, '$1 ').trim();
  return v;
}

/* "Artist - Song", "Artist – Song", "Artist — Song". Not "Song - Radio Edit": when the whole
 * right side is a version marker there is no artist to split off. */
const VERSION_ONLY = /^(?:radio\s*edit|extended(?:\s*mix)?|original(?:\s*mix)?|instrumental|acapella|a\s?cappella|remix(?:\s*\d{4})?|mix|edit|version|live|remaster(?:ed)?(?:\s*\d{4})?|mono|stereo|demo|club\s*mix|dub(?:\s*mix)?)$/i;
function splitArtistTitle(title) {
  const m = String(title || '').match(/^(.{2,80}?)\s+[-–—]\s+(.{2,})$/);
  if (!m) return null;
  const left = m[1].trim();
  const right = m[2].trim();
  if (!left || !right) return null;
  if (VERSION_ONLY.test(right)) return null;
  return [left, right];
}

/* An artist field that is really an account name. A real name almost always has a space or
 * is a capitalised single word; a handle has digits, underscores, dots, or is all lowercase. */
function looksLikeHandle(s) {
  const v = String(s || '').trim();
  if (!v) return false;
  if (/\s/.test(v)) return false;
  if (/^[A-Z][a-z]+$/.test(v)) return false;         // "Raxon", "Burial"
  if (/^[A-Z][A-Za-z]+$/.test(v) && v.length <= 20) return false;
  return /[0-9_.]/.test(v) || /^[a-z]{4,}$/.test(v);
}

/* A channel that states it is the artist. */
function channelArtist(channel) {
  const v = String(channel || '').trim();
  let m = v.match(/^(.+?)\s*-\s*Topic$/i);
  if (m) return m[1].trim();
  m = v.match(/^(.+?)VEVO$/i);
  if (m) return m[1].trim();
  return null;
}

function deriveMeta({ title, artist, uploader, channel } = {}) {
  const rawTitle = String(title || '').trim();
  const sourceArtist = String(artist || '').trim();
  const uploaderName = String(uploader || channel || '').trim();
  const byChannel = channelArtist(channel || uploaderName);

  let name = sourceArtist && sourceArtist !== 'NA' ? sourceArtist : '';
  if (byChannel) name = byChannel;
  else if (!name) name = uploaderName;
  if (looksLikeHandle(name)) name = byChannel || '';

  const parts = splitArtistTitle(rawTitle);
  let outTitle = rawTitle;
  if (parts) {
    const [left, right] = parts;
    // the title already agrees with a real artist: keep the artist, drop the prefix
    if (name && fold(name) === fold(left)) outTitle = right;
    else if (!name || looksLikeHandle(name) || !fold(left).startsWith(fold(name))) {
      name = left;
      outTitle = right;
    } else outTitle = right;
  }

  outTitle = cleanText(outTitle);
  name = cleanText(name);
  if (looksLikeHandle(name)) name = '';
  return { title: outTitle || rawTitle, artist: name };
}

/* Pick the candidate that is actually this recording, from a search listing.
 *
 * The downloader's own "first result" is how a same-title video by another artist became
 * a track's audio: the title matched, nothing else was checked. Rules, cheapest first:
 *   - the track title must appear in the candidate title;
 *   - the artist must appear in the title or the channel, unless the channel is the label
 *     ("X - Topic", "XVEVO");
 *   - the length must be within 2% (or 3s) of the length the library knows;
 *   - a version marker the track did not ask for (cover, karaoke, sped up, live) is out.
 * Returns null when nothing qualifies; a track without audio beats a track with the wrong
 * audio, because the wrong one is invisible once it is in the library.
 */
const BAD_VERSION = /\b(?:cover|karaoke|instrumental|tribute|reaction|sped\s*up|slowed|nightcore|8d|bass\s*boosted|chipmunk|tiktok\s*version|lyrics?)\b/i;

function chooseSource(cands, { title, artist, duration } = {}) {
  const wantTitle = fold(title);
  if (!wantTitle) return null;
  const artists = String(artist || '').split(/\s*(?:,|&|\bfeat\.?|\bft\.?|\bx\b|\/)\s*/i)
    .map((a) => fold(a)).filter((a) => a.length > 1);
  const asked = String(title || '').toLowerCase();
  const expected = Number(duration) || 0;
  const tol = expected ? Math.max(3, expected * 0.02) : Infinity;
  const scored = [];
  for (const c of cands || []) {
    const t = String(c.title || '');
    const tf = fold(t);
    if (!tf.includes(wantTitle)) continue;
    const hay = fold(`${t} ${c.artist || ''} ${c.channel || ''} ${c.uploader || ''}`);
    const official = /-\s*topic$/i.test(String(c.channel || '').trim()) || /vevo$/i.test(String(c.channel || '').trim());
    const artistHit = artists.some((a) => hay.includes(a));
    if (artists.length && !artistHit && !official) continue;
    const d = Number(c.duration) || 0;
    if (expected && d && Math.abs(d - expected) > tol) continue;
    const noise = BAD_VERSION.test(t) && !BAD_VERSION.test(asked);
    if (noise) continue;
    scored.push({ c, official: official ? 1 : 0, delta: expected && d ? Math.abs(d - expected) : 999 });
  }
  scored.sort((a, b) => (b.official - a.official) || (a.delta - b.delta));
  return scored.length ? scored[0].c : null;
}

module.exports = { deriveMeta, splitArtistTitle, cleanText, looksLikeHandle, channelArtist, chooseSource };
