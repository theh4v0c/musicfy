'use strict';
// Recommendations that follow what is being played now.
// Inputs: recent listens (weighted heavily), the historical co-listening graph, and
// feature proximity (genre family, key, tempo). No model required, so it cannot drift.
const { camelotOf, harmonicScore } = require('./harmonic');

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
  const now = Math.floor(Date.now() / 1000);
  const since = now - days * 86400;

  // 1. what is playing now. Children's music is played for a child, not chosen: unless
  // the setting says otherwise it is not evidence about this listener's taste.
  const childClause = includeChildren ? '' : "AND COALESCE(t.genre_family,'') != 'children'";
  // ORDER BY last: the old query had no order, so the same arbitrary forty rows were the
  // seeds on every call, which is a recommendation that never moves
  const recent = db.prepare(`SELECT l.track_id id, COUNT(*) plays, MAX(l.played_at) last FROM listens l
    JOIN tracks t ON t.id=l.track_id
    WHERE l.played_at >= ? ${childClause} GROUP BY l.track_id ORDER BY last DESC`).all(since);
  const recentWeight = new Map(recent.map((r) => [r.id, r.plays]));
  const lastPlay = new Map(recent.map((r) => [r.id, r.last]));

  // the taste profile reads a longer window than "what is playing now", and no single track
  // counts more than three times: one track on repeat was deciding the whole page
  const profileSince = now - Math.max(days, 90) * 86400;
  const profileRows = db.prepare(`SELECT l.track_id id, COUNT(*) plays FROM listens l
    JOIN tracks t ON t.id=l.track_id
    WHERE l.played_at >= ? ${childClause} GROUP BY l.track_id`).all(profileSince);
  const profileWeight = new Map(profileRows.map((r) => [r.id, Math.min(3, r.plays)]));

  // 2. what used to play with it, from the historical co-listening graph
  const seeds = recent.slice(0, 40).map((r) => r.id);
  const neighbours = new Map();
  for (const id of seeds) {
    const t = db.prepare('SELECT artist FROM tracks WHERE id=?').get(id);
    if (!t || !t.artist) continue;
    const edges = db.prepare(`SELECT b, w FROM play_edges WHERE a=? ORDER BY w DESC LIMIT 12`).all(t.artist);
    for (const e of edges) {
      const w = Number(e.w) || 0;
      if (!w) continue;
      neighbours.set(e.b, Math.max(neighbours.get(e.b) || 0, w));
    }
  }
  const maxEdge = Math.max(1, ...neighbours.values());

  // 3. candidate pool: everything with audio, minus what has been played in the window
  const pool = db.prepare(`SELECT t.id, t.title, t.artist, t.genre_family, t.bpm, t.key, t.key_scale,
      (SELECT COUNT(*) FROM listens l WHERE l.track_id=t.id) plays,
      (SELECT MAX(l.played_at) FROM listens l WHERE l.track_id=t.id) last,
      (SELECT COUNT(*) FROM files f WHERE f.track_id=t.id AND f.tier='owned') owned
    FROM tracks t`).all();

  // taste profile: families and tempo over the longer window, each track capped at three
  const played = pool.filter((p) => profileWeight.has(p.id) && p.owned
    && (includeChildren || p.genre_family !== 'children'));
  const famCount = {};
  let bpmSum = 0, bpmW = 0;
  const keys = [];
  for (const p of played) {
    const w = profileWeight.get(p.id) || 1;
    if (p.genre_family) famCount[p.genre_family] = (famCount[p.genre_family] || 0) + w;
    if (p.bpm) { bpmSum += p.bpm * w; bpmW += w; }
    const c = camelotOf(p.key, p.key_scale);
    if (c) keys.push(c);
  }
  const famRanked = Object.entries(famCount).sort((a, b) => b[1] - a[1]);
  const topFamily = famRanked[0];
  // three families, scaled: a second family the listener actually plays is a recommendation,
  // not noise, and it stops one family from deciding every row
  const famTop = topFamily ? topFamily[1] : 0;
  const famScore = new Map(famRanked.slice(0, 3).map(([f, n]) => [f, famTop ? n / famTop : 0]));
  const avgBpm = bpmW ? bpmSum / bpmW : null;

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
  return {
    window: days,
    profile: { plays: recent.reduce((n, r) => n + r.plays, 0), topFamily: topFamily ? topFamily[0] : null, avgBpm: avgBpm ? Math.round(avgBpm) : null },
    picks: picked,
  };
}

module.exports = { build };
