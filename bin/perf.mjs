#!/usr/bin/env node
/* Performance gate. Seeds a database of N tracks and measures the queries the boot path and
 * the first screen depend on. It is deliberately SQL-only: a slow query is the cause, and
 * HTTP timing on a dev machine hides it behind loopback.
 *
 *   node bin/perf.mjs            seeds 100k (in a temp file) and prints the numbers
 *   node bin/perf.mjs 25000      a smaller run
 *
 * Fails when a query the boot path runs exceeds its budget.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const N = Number(process.argv[2] || 100000);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mf-perf-'));
const file = path.join(dir, 'perf.db');
const db = new DatabaseSync(file);

const time = (fn) => { const a = process.hrtime.bigint(); try { const r = fn(); return { ms: Number(process.hrtime.bigint() - a) / 1e6, r }; } catch (e) { console.log('  query threw:', e.message); throw e; } };
const fail = [];

db.exec(`
  CREATE TABLE tracks (id INTEGER PRIMARY KEY, title TEXT, artist TEXT, album TEXT, genre TEXT,
    genre_family TEXT, bpm REAL, key TEXT, key_scale TEXT, duration REAL, added_at INTEGER,
    has_art INTEGER, cover_checked_at INTEGER, dup_key TEXT);
  CREATE TABLE files (id INTEGER PRIMARY KEY, track_id INTEGER, tier TEXT, path TEXT, added_at INTEGER);
  CREATE TABLE listens (id INTEGER PRIMARY KEY, track_id INTEGER, played_at INTEGER);
`);
const e = Date.now();
db.exec('BEGIN');
const t = db.prepare('INSERT INTO tracks (id,title,artist,album,genre,genre_family,bpm,duration,added_at,has_art) VALUES (?,?,?,?,?,?,?,?,?,?)');
const f = db.prepare('INSERT INTO files (track_id,tier,path,added_at) VALUES (?,?,?,?)');
for (let i = 1; i <= N; i += 1) {
  const art = i % 20 === 0 ? 0 : 1;
  t.run(i, `Track ${i}`, `Artist ${i % 9000}`, `Album ${i % 4000}`, i % 3 ? 'house' : 'metal',
    i % 3 ? 'electronic' : 'metal', 118 + (i % 24), 180 + (i % 120), e - i * 60, art);
  f.run(i, 'owned', `/music/${i % 5000}/${i}.m4a`, e - i * 60);
}
db.exec('COMMIT');
console.log(`seeded ${N.toLocaleString()} tracks · ${(fs.statSync(file).size / 1048576).toFixed(0)} MB`);

// Only measured on a small seed: it is O(files x tracks), so at 100k it does not finish.
// That is the point of the rewrite, not something to wait for.
const oldWarm = N <= 20000
  ? time(() => db.prepare(`SELECT f.track_id, f.path FROM files f
      WHERE f.tier='owned' AND f.track_id NOT IN (SELECT track_id FROM tracks WHERE has_art=1)`).all())
  : { ms: null, r: null };
// the column does not exist in the real schema either; the subquery resolves to the outer
// files.track_id. Kept here only to show why it was wrong.

const newWarm = time(() => db.prepare(`SELECT t.id, (SELECT f.path FROM files f WHERE f.track_id=t.id AND f.tier='owned' LIMIT 1) p
  FROM tracks t WHERE COALESCE(t.has_art,0)=0 AND t.cover_checked_at IS NULL
    AND EXISTS (SELECT 1 FROM files f WHERE f.track_id=t.id AND f.tier='owned') LIMIT 100`).all());

const backfill = time(() => db.prepare('SELECT id, title, artist, dup_key FROM tracks').all());
const page = time(() => db.prepare(`SELECT id, title, artist, album, bpm FROM tracks
  WHERE title > ? ORDER BY title LIMIT 60`).all('Track 1'));

const rows = (x) => (x.r ? x.r.length : 0);
console.log(oldWarm.ms === null
  ? 'warm, old NOT IN         skipped at this size (O(files x tracks))'
  : `warm, old NOT IN         ${oldWarm.ms.toFixed(0)} ms  ${rows(oldWarm)} rows`);
console.log(`warm, new (batch 100)    ${newWarm.ms.toFixed(1)} ms  ${rows(newWarm)} rows`);
console.log(`dupkey full scan         ${backfill.ms.toFixed(0)} ms  ${rows(backfill)} rows`);
console.log(`page (60, keyset)        ${page.ms.toFixed(1)} ms  ${rows(page)} rows`);

/* recommend: track_stats in place, on 100k tracks and 40k plays */
db.exec(`CREATE TABLE IF NOT EXISTS track_stats (track_id INTEGER PRIMARY KEY, plays INTEGER NOT NULL DEFAULT 0,
  last_play INTEGER, owned INTEGER NOT NULL DEFAULT 0, liked INTEGER NOT NULL DEFAULT 0, npl INTEGER NOT NULL DEFAULT 0)`);
db.exec(`CREATE TABLE IF NOT EXISTS likes (id INTEGER PRIMARY KEY, track_id INTEGER, created_at INTEGER)`);
db.exec(`CREATE TABLE IF NOT EXISTS playlist_tracks (playlist_id TEXT, track_id INTEGER, position INTEGER, added_at INTEGER)`);
db.exec(`CREATE TABLE IF NOT EXISTS play_edges (a TEXT, b TEXT, w REAL)`);
db.exec('BEGIN');
const ins = db.prepare('INSERT INTO listens (track_id, played_at) VALUES (?,?)');
for (let i = 0; i < 40000; i += 1) ins.run((i % 3000) + 1, e - (i % 300) * 3600);
db.exec('COMMIT');
db.exec(`INSERT OR REPLACE INTO track_stats (track_id, plays, last_play, owned, liked, npl)
  SELECT t.id, COALESCE(p.n,0), p.m, COALESCE(o.n,0), COALESCE(k.n,0), COALESCE(l.n,0)
  FROM tracks t
  LEFT JOIN (SELECT track_id, COUNT(*) n, MAX(played_at) m FROM listens GROUP BY track_id) p ON p.track_id=t.id
  LEFT JOIN (SELECT track_id, COUNT(*) n FROM files WHERE tier='owned' GROUP BY track_id) o ON o.track_id=t.id
  LEFT JOIN (SELECT track_id, COUNT(*) n FROM likes GROUP BY track_id) k ON k.track_id=t.id
  LEFT JOIN (SELECT track_id, COUNT(*) n FROM playlist_tracks GROUP BY track_id) l ON l.track_id=t.id`);
const recommend = await import('../core/recommend.js');
const rec = time(() => recommend.build(db, { days: 30, limit: 40, seed: 1 }));
console.log(`recommend (100k, stats)  ${rec.ms.toFixed(1)} ms  ${rec.r && rec.r.picks ? rec.r.picks.length : 0} picks`);
if (rec.r && rec.r.timing) console.log('  phases:', JSON.stringify(rec.r.timing));

if (newWarm.ms > 50) fail.push(`warm batch took ${newWarm.ms.toFixed(0)}ms (budget 50)`);
if (rec.ms > 30) fail.push(`recommend took ${rec.ms.toFixed(0)}ms (budget 30)`);
if (page.ms > 50) fail.push(`page took ${page.ms.toFixed(0)}ms (budget 50)`);
if (backfill.ms > 400) fail.push(`dupkey scan took ${backfill.ms.toFixed(0)}ms (budget 400)`);

db.close();
fs.rmSync(dir, { recursive: true, force: true });
if (fail.length) { console.error('\nover budget: ' + fail.join('; ')); process.exit(1); }
console.log('\nperf: within budget');
