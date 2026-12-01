'use strict';
// Recommendations that follow what is being played now.
// Inputs: recent listens (weighted heavily), the historical co-listening graph, and
// feature proximity (genre family, key, tempo). No model required, so it cannot drift.
const { camelotOf, harmonicScore } = require('./harmonic');

// The listens aggregate is the same answer for every request in a minute: a page renders the
// greeting, the rotation and A&R together, and each one walks the same plays.
let profileCache = { key: '', at: 0, rows: null };

/* Deterministic PRNG: the same seed gives the same list, so a weekly playlist is stable,
 * while a fresh seed on an explicit refresh gives a different cut of the same quality. */
function rng(seed) {
  let t = (Number(seed) || 1) >>> 0;
  return () => {
    t += 0x6D2B79F5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function build(db, { days = 30, limit = 40, excludePlaylisted = false, avoid = [], includeChildren = false, seed = 0 } = {}) {
  const mark = () => Number(process.hrtime.bigint() / 1000n) / 1000;
  const T = process.env.MF_PERF ? { at: mark() } : null;
  const lap = (k) => { if (!T) return; const n = mark(); T[k] = +(n - T.at).toFixed(1); T.at = n; };
  const now = Math.floor(Date.now() / 1000);
  const since = now - days * 86400;

  // 1. what is playing now. Children's music is played for a child, not chosen: unless
  // the setting says otherwise it is not evidence about this listener's taste.
  const childClause = includeChildren ? '' : "AND COALESCE(t.genre_family,'') != 'children'";
  // ORDER BY last: the old query had no order, so the same arbitrary forty rows were the
  // seeds on every call, which is a recommendation that never moves
  // One pass over the profile window. The 30-day seeds, the 90-day families, the tempo and
  // the keys all fall out of these rows; this used to walk listens twice.
  const profileSince = now - Math.max(days, 90) * 86400;
  const cacheKey = `${days}|${includeChildren ? 1 : 0}`;
  let windowRows;
  if (profileCache.key === cacheKey && Date.now() - profileCache.at < 60000) {
    windowRows = profileCache.rows;
  } else {
    windowRows = db.prepare(`SELECT l.track_id id, COUNT(*) plays, MAX(l.played_at) last,
        t.genre_family fam, t.bpm bpm, t.key k, t.key_scale ks
      FROM listens l JOIN tracks t ON t.id=l.track_id
      WHERE l.played_at >= ? ${childClause} GROUP BY l.track_id`).all(profileSince);
    profileCache = { key: cacheKey, at: Date.now(), rows: windowRows };
  }
  const recent = windowRows.filter((r) => r.last >= since).sort((a, b) => b.last - a.last);
  lap('recent');

  // 2. what used to play with it, from the historical co-listening graph
  const seeds = recent.slice(0, 24).map((r) => r.id);
  const neighbours = new Map();
  if (seeds.length) {
    // one query for the artists, one for their edges: this used to be 80 round trips
    const ph = seeds.map(() => '?').join(',');
    const artists = [...new Set(db.prepare(`SELECT artist FROM tracks WHERE id IN (${ph})`).all(...seeds)
      .map((r) => r.artist).filter(Boolean))];
    if (artists.length) {
      const ap = artists.map(() => '?').join(',');
      const edges = db.prepare(`SELECT CASE WHEN a IN (${ap}) THEN b ELSE a END rel, w FROM play_edges
        WHERE a IN (${ap}) OR b IN (${ap}) ORDER BY w DESC LIMIT ?`)
        .all(...artists, ...artists, ...artists, Math.min(600, artists.length * 12));
      for (const e of edges) {
        const w = Number(e.w) || 0;
        if (!w) continue;
        neighbours.set(e.rel, Math.max(neighbours.get(e.rel) || 0, w));
      }
    }
  }
  const maxEdge = Math.max(1, ...neighbours.values());
  lap('seeds');

  // 3. the profile comes from the rows already in memory: families and tempo, each track
  // counting at most three times, and the keys of the most recent forty
  const famCount = {};
  let bpmS = 0, bpmW = 0;
  for (const r of windowRows) {
    const w = Math.min(3, r.plays || 1);
    if (r.fam && (includeChildren || r.fam !== 'children')) famCount[r.fam] = (famCount[r.fam] || 0) + w;
    if (r.bpm) { bpmS += r.bpm * w; bpmW += w; }
  }
  const keys = [];
  for (const r of recent.slice(0, 40)) {
    const c = camelotOf(r.k, r.ks);
    if (c) keys.push(c);
  }
  const bpmRow = { s: bpmS, w: bpmW };
  const famRanked = Object.entries(famCount).sort((a, b) => b[1] - a[1]);
  const famTop = famRanked.length ? famRanked[0][1] : 0;
  const famScore = new Map(famRanked.slice(0, 3).map(([f, n]) => [f, famTop ? n / famTop : 0]));
  const topFamily = famRanked[0];
  const avgBpm = bpmRow && bpmRow.w ? bpmRow.s / bpmRow.w : null;

  // a candidate has audio, is not children's music, and was not heard in the last two weeks;
  // anything from a family this listener plays, or never played at all, is worth scoring
  lap('profile');
  const cutoff = now - 14 * 86400;
  const famIn = famRanked.slice(0, 3).map(([f]) => f);
  const famSql = famIn.length ? `AND (t.genre_family IN (${famIn.map(() => '?').join(',')}) OR COALESCE(s.plays,0) = 0)` : '';
  const poolSel = `SELECT t.id, t.title, t.artist, t.genre_family, t.bpm, t.key, t.key_scale,
      COALESCE(s.plays,0) plays, s.last_play last, COALESCE(s.owned,0) owned
    FROM track_stats s JOIN tracks t ON t.id=s.track_id
    WHERE s.owned > 0
      ${includeChildren ? '' : "AND COALESCE(t.genre_family,'') != 'children'"}`;
  // Two tiers: what has never been played (the index on last_play answers this without a
  // sort), then the ones heard long ago, only as many as the first tier left to fill.
  const pool = db.prepare(`${poolSel} AND s.last_play IS NULL ${famSql} LIMIT 2000`).all(...famIn);
  if (pool.length < 2000) {
    const need = 2000 - pool.length;
    pool.push(...db.prepare(`${poolSel} AND s.last_play IS NOT NULL AND s.last_play < ? ${famSql}
      ORDER BY (2000 - MIN(s.plays, 2000)) + (s.owned * 0) DESC, s.last_play ASC LIMIT ?`)
      .all(cutoff, ...famIn, need));
  }
  lap('pool');

  const playlisted = excludePlaylisted
    ? new Set(db.prepare('SELECT DISTINCT track_id id FROM playlist_tracks').all().map((r) => r.id))
    : null;

  const avoidList = avoid.map((w) => String(w).toLowerCase()).filter(Boolean);
  const exclude = require('./exclude');
  const scored = [];
  for (const p of pool) {
    if (!p.owned) continue;                                  // only recommend what can be played
    if (!includeChildren && p.genre_family === 'children') continue;
    if (playlisted && playlisted.has(p.id)) continue;         // weekly list must surface something new
    // artist, album, title, genre and family, so "reggaeton" in a genre column counts
    if (avoidList.length && exclude.matches(avoidList, p)) continue;
    // anything heard in the last two weeks is what is already in the ear: recommending it
    // back is the "too focused on the last few played" complaint
    if (p.last && now - p.last < 14 * 86400) continue;
    let score = 0;
    const reasons = [];

    const edge = p.artist ? neighbours.get(p.artist) : 0;
    if (edge) { const v = (edge / maxEdge) * 34; score += v; reasons.push('played alongside your recent tracks'); }

    const fam = p.genre_family ? famScore.get(p.genre_family) : 0;
    if (fam) { score += 18 * fam; reasons.push(`a family you play (${p.genre_family})`); }
    // a family you do not play is not a recommendation, it is a library row
    else if (p.genre_family && !famCount[p.genre_family]) score -= 22;
    if (avgBpm && p.bpm) {
      const delta = Math.abs(p.bpm - avgBpm);
      if (delta <= 3) { score += 16; reasons.push('tempo matches your current rotation'); }
      else if (delta <= 8) { score += 9; reasons.push('close tempo'); }
    }
    const pc = camelotOf(p.key, p.key_scale);
    if (pc && keys.length) {
      const best = Math.max(...keys.slice(-20).map((k) => harmonicScore(k, pc)));
      if (best >= 0.6) { score += 12; reasons.push('harmonically compatible'); }
      else if (best > 0) score += 5;
    }
    if (!p.last) { score += 8; reasons.push('never played'); }
    else if (now - p.last > 180 * 86400) { score += 5; reasons.push('not heard in months'); }

    if (score <= 0) continue;
    scored.push({ ...p, score: Math.round(score), reasons });
  }

  // a fresh seed varies the cut without lowering the bar: quality times a small random
  // factor, so a refresh gives a different list from the same good pool
  lap('score');
  const rand = rng(seed);
  for (const p of scored) p.key = p.score * (0.8 + 0.4 * rand());
  scored.sort((a, b) => b.key - a.key);
  /* A list of fifteen tracks by four artists is a playlist of those artists, not a
     recommendation. Keep the first ten to one track per artist, then allow a second
     only when the pool would otherwise run dry. */
  const picked = [];
  const perArtist = new Map();
  // "Minilogue, Dominik Eulberg" and "Minilogue" are the same act for the purpose of
  // variety: the first credited name is the one that repeats in a crate
  const nameOf = (p) => String(p.artist || '').split(/\s*(?:,|;|&|\bfeat\.?\b|\bft\.?\b|\bvs\.?\b|\bx\b)\s*/i)[0]
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  for (const p of scored) {
    if (picked.length >= limit) break;
    const a = nameOf(p);
    if (!a) { picked.push(p); continue; }
    const n = perArtist.get(a) || 0;
    const cap = picked.length < 10 ? 1 : 2;
    if (n >= cap) continue;
    perArtist.set(a, n + 1);
    picked.push(p);
  }
  // if the cap left the list short, fill with the best remaining tracks regardless
  if (picked.length < limit) {
    const have = new Set(picked.map((p) => p.id));
    for (const p of scored) { if (picked.length >= limit) break; if (!have.has(p.id)) picked.push(p); }
  }
  lap('sort');
  return {
    ...(T ? { timing: T } : {}),
    window: days,
    profile: { plays: recent.reduce((n, r) => n + r.plays, 0), topFamily: topFamily ? topFamily[0] : null, avgBpm: avgBpm ? Math.round(avgBpm) : null },
    picks: picked,
  };
}

module.exports = { build };
