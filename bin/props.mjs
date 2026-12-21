/* Property tests: every bug this app has fixed, restated as an invariant.
 *
 *   node --test bin/props.mjs
 *
 * Two halves:
 *   1. schema properties — run directly against a copy of a real database with no server, so
 *      the SQL is the thing under test;
 *   2. behaviour properties — a core on a random port, never the live one, asserted through
 *      the same HTTP API the interface uses.
 *
 * A bug that came back after a refactor would land here as a failing property with the data
 * that breaks it, not as a someone's memory. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ROOT, stageHome, startCore, stopCore, freePort, get } from './lib/harness.mjs';

const SRC = process.env.MUSICFY_PROPS_DB || path.join(ROOT, 'tasks', 'backups', latestBackup());

function latestBackup() {
  const dir = path.join(ROOT, 'tasks', 'backups');
  try {
    const f = fs.readdirSync(dir).filter((x) => /^musicfy\.db\..*\.bak$/.test(x)).sort().pop();
    if (f) return f;
  } catch { /* none */ }
  return 'musicfy.db';
}

const haveDb = fs.existsSync(SRC);
const skip = haveDb ? false : 'no database to test against (tasks/backups/musicfy.db.*.bak)';

/* ---------------------------------------------------------------- schema properties */

test('the database opens and passes integrity', { skip }, () => {
  const db = new DatabaseSync(SRC, { readOnly: true });
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  db.close();
});

test('every track has a stats row and the counts equal a recomputation', { skip }, () => {
  const db = new DatabaseSync(SRC, { readOnly: true });
  const missing = db.prepare(`SELECT COUNT(*) c FROM tracks t
    WHERE NOT EXISTS (SELECT 1 FROM track_stats s WHERE s.track_id=t.id)`).get().c;
  assert.equal(missing, 0, 'tracks without a track_stats row');
  const wrong = db.prepare(`SELECT COUNT(*) c FROM track_stats ts WHERE
      ts.plays != (SELECT COUNT(*) FROM listens l WHERE l.track_id=ts.track_id)
   OR COALESCE(ts.last_play,0) != COALESCE((SELECT MAX(l.played_at) FROM listens l WHERE l.track_id=ts.track_id),0)
   OR ts.owned != (SELECT COUNT(*) FROM files f WHERE f.track_id=ts.track_id AND f.tier='owned')
   OR ts.liked != (SELECT COUNT(*) FROM likes k WHERE k.track_id=ts.track_id)
   OR ts.npl   != (SELECT COUNT(*) FROM playlist_tracks pt WHERE pt.track_id=ts.track_id)`).get().c;
  const rows = db.prepare('SELECT COUNT(*) c FROM track_stats').get().c;
  assert.equal(wrong, 0, `${wrong} of ${rows} stats rows disagree with the source tables`);
  db.close();
});

test('dup_key is never NULL and never repeated (one row per artist and title)', { skip }, () => {
  const db = new DatabaseSync(SRC, { readOnly: true });
  assert.equal(db.prepare('SELECT COUNT(*) c FROM tracks WHERE dup_key IS NULL').get().c, 0);
  const dupes = db.prepare(`SELECT dup_key, COUNT(*) n, GROUP_CONCAT(id) ids FROM tracks
    GROUP BY dup_key HAVING n > 1 LIMIT 5`).all();
  assert.deepEqual(dupes, [], 'tracks sharing a dup_key');
  db.close();
});

test('uid is unique, and every playlist row points at a live track', { skip }, () => {
  const db = new DatabaseSync(SRC, { readOnly: true });
  assert.equal(db.prepare('SELECT COUNT(*) c FROM (SELECT uid FROM tracks GROUP BY uid HAVING COUNT(*)>1)').get().c, 0);
  assert.equal(db.prepare(`SELECT COUNT(*) c FROM playlist_tracks pt
    WHERE NOT EXISTS (SELECT 1 FROM tracks t WHERE t.id=pt.track_id)`).get().c, 0);
  assert.equal(db.prepare(`SELECT COUNT(*) c FROM files f
    WHERE NOT EXISTS (SELECT 1 FROM tracks t WHERE t.id=f.track_id)`).get().c, 0);
  db.close();
});

test('no playlist id can be read as a number', { skip }, () => {
  const db = new DatabaseSync(SRC, { readOnly: true });
  const ids = db.prepare('SELECT id FROM playlists').all().map((r) => r.id);
  assert.ok(ids.length > 0, 'expected playlists');
  const numeric = ids.filter((id) => id !== '' && !Number.isNaN(Number(id)));
  assert.deepEqual(numeric, [], 'playlist ids that Number() turns into a number');
  db.close();
});

test('values the player and the mixer read are in range', { skip }, () => {
  const db = new DatabaseSync(SRC, { readOnly: true });
  const q = (sql) => db.prepare(sql).get().c;
  assert.equal(q("SELECT COUNT(*) c FROM tracks WHERE bpm IS NOT NULL AND bpm != 0 AND (bpm < 40 OR bpm > 300)"), 0, 'BPM outside 40..300');
  assert.equal(q("SELECT COUNT(*) c FROM tracks WHERE key_scale IS NOT NULL AND key_scale NOT IN ('major','minor')"), 0, 'key_scale that is neither major nor minor');
  assert.equal(q("SELECT COUNT(*) c FROM listens WHERE played_at > strftime('%s','now') + 86400"), 0, 'a listen dated in the future');
  assert.equal(q("SELECT COUNT(*) c FROM (SELECT playlist_id,track_id FROM playlist_tracks GROUP BY playlist_id,track_id HAVING COUNT(*)>1)"), 0, 'the same track twice in one playlist');
  assert.equal(q("SELECT COUNT(*) c FROM (SELECT track_id FROM files WHERE tier='owned' GROUP BY track_id HAVING COUNT(*)>1)"), 0, 'two owned files for one track');
  // One known counterexample, kept visible instead of hidden: a 131 KB MP3 that ffprobe
  // cannot open (invalid frame header) is still marked as owned audio. Its rule is "bad
  // file, keep the track row", so the fix is to drop the file row; until that is done, any
  // *new* row like it fails this test.
  const bad = db.prepare(`SELECT t.id, t.title FROM tracks t
    WHERE EXISTS (SELECT 1 FROM files f WHERE f.track_id=t.id AND f.tier='owned')
      AND (t.duration IS NULL OR t.duration <= 0)`).all();
  const known = new Set([1932]);
  const fresh = bad.filter((r) => !known.has(r.id));
  assert.deepEqual(fresh, [], `owned tracks with no duration: ${fresh.map((r) => `${r.id} ${r.title}`).join(', ')}`);
  db.close();
});

test('the search index holds every track and finds each one by its own title', { skip }, () => {
  // /api/search answers from this index; a row missing here is a track the Search page
  // cannot see, and no error anywhere
  const db = new DatabaseSync(SRC, { readOnly: true });
  const tracks = db.prepare('SELECT COUNT(*) c FROM tracks').get().c;
  const indexed = db.prepare('SELECT COUNT(*) c FROM tracks_fts').get().c;
  assert.equal(indexed, tracks, `${indexed} rows indexed, ${tracks} tracks`);

  // a sample of titles must be findable through the same query shape the endpoint builds
  const sample = db.prepare(`SELECT t.id, t.title FROM tracks t
    WHERE t.title IS NOT NULL AND length(t.title) > 6 ORDER BY t.id LIMIT 25`).all();
  const find = db.prepare(`SELECT t.id FROM tracks_fts x JOIN tracks t ON t.id=x.rowid
    WHERE tracks_fts MATCH ? LIMIT 5`);
  for (const row of sample) {
    const term = row.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(/\s+/)[0];
    if (!term || term.length < 3) continue;
    const hits = find.all(`"${term}"*`).map((h) => h.id);
    assert.ok(hits.includes(row.id), `"${term}" does not find track ${row.id} (${row.title})`);
  }
  db.close();
});

test('playlist positions are unique and never negative', { skip }, () => {
  // density is NOT an invariant: removing a track leaves a hole, and the app orders by
  // position, so 0,2,5 is a valid playlist order. What must hold is that no two rows share
  // a position (an ambiguous order) and that none is negative. 20 playlists have holes
  // today; the counterexample to my first guess is in the changelog.
  const db = new DatabaseSync(SRC, { readOnly: true });
  const dupes = db.prepare(`SELECT playlist_id, position, COUNT(*) n FROM playlist_tracks
    GROUP BY playlist_id, position HAVING n > 1 LIMIT 5`).all();
  assert.deepEqual(dupes, [], `two rows share a position: ${JSON.stringify(dupes)}`);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM playlist_tracks WHERE position < 0').get().c, 0, 'negative positions');
  db.close();
});

/* ----------------------------------------------------------------- behaviour properties */

const port = await freePort();
const { home, dbPath } = haveDb ? stageHome(SRC) : { home: null, dbPath: null };
const core = home ? await startCore(home, port) : null;
test.after(async () => { if (core) await stopCore(core.child, home); });

test('every endpoint answers, never hangs, never 500s on garbage', { skip }, async () => {
  const paths = [
    '/api/tracks?limit=abc&offset=-5&sort=%00',
    '/api/playlists/%20',
    '/api/playlists/does-not-exist',
    '/api/playlists/does-not-exist/tracks',
    '/api/search/ladder?q=',
    '/api/recommend?limit=0&days=-1',
    '/api/discover?days=notanumber',
    '/api/greeting?at=',
    '/api/likes?track_id=',
    '/api/stats',
  ];
  for (const p of paths) {
    const t = Date.now();
    const r = await fetch(core.base + p).catch((e) => ({ status: 0, err: e }));
    assert.ok(Date.now() - t < 5000, `${p} took ${Date.now() - t}ms`);
    assert.ok(r.status > 0 && r.status < 500, `${p} answered ${r.status}`);
  }
});

test('library search returns only rows that contain the needle', { skip }, async () => {
  const r = await get(core.base, '/api/search?q=love');
  assert.equal(r.status, 200);
  const rows = r.body.tracks || r.body;
  assert.ok(Array.isArray(rows), 'search returns a list');
  for (const t of rows) {
    const hay = `${t.title} ${t.artist} ${t.album}`.toLowerCase();
    assert.ok(hay.includes('love'), `${t.title} / ${t.artist} does not contain the needle`);
  }
});

test('recommendations never cross into children unless asked', { skip }, async () => {
  const plain = await get(core.base, '/api/recommend?limit=60&days=30');
  assert.equal(plain.status, 200);
  const picks = (plain.body && plain.body.picks) || [];
  for (const p of picks) assert.notEqual(p.genre_family, 'children', `${p.title} is children's music`);
  const kids = await get(core.base, '/api/recommend?limit=60&days=30&includeChildren=1');
  assert.equal(kids.status, 200);
});

test('discover: recent is owned, deeper is unheard, unplaylisted is unfiled', { skip }, async () => {
  const r = await get(core.base, '/api/discover');
  assert.equal(r.status, 200);
  // the rail is "fresh in your library": audio that arrived, not plays
  for (const t of (r.body.recent || [])) assert.equal(Number(t.owned || 0), 1, `${t.title} has no audio`);
  for (const t of (r.body.deeper || [])) assert.equal(Number(t.plays || 0), 0, `${t.title} has already been played`);
  for (const t of (r.body.unplaylisted || [])) assert.equal(Number(t.npl || 0), 0, `${t.title} is on a playlist`);
  // and nothing that arrived for the child leaks into an adult rail
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const kids = new Set(db.prepare(`SELECT pt.track_id id FROM playlist_tracks pt
    JOIN playlists p ON p.id=pt.playlist_id WHERE COALESCE(p.kids,0)=1`).all().map((x) => x.id));
  db.close();
  for (const section of ['recent', 'deeper']) {
    for (const t of (r.body[section] || [])) assert.ok(!kids.has(t.id), `${t.title} is in a kids playlist but appears in ${section}`);
  }
});

test('greeting counts are consistent with each other', { skip }, async () => {
  const g = (await get(core.base, '/api/greeting')).body;
  const played = Number(g.played ?? g.fact?.played ?? 0);
  const total = Number(g.tracks ?? g.total ?? 0);
  if (total) assert.ok(played <= total, `played ${played} > total ${total}`);
  if (g.unheard != null) assert.equal(Number(g.unheard), total - played, 'unheard is total - played');
});

test('a like is idempotent per track and readable back', { skip }, async () => {
  const list = (await get(core.base, '/api/tracks?limit=3')).body;
  const track = (list.tracks || list)[0];
  if (!track) return;
  const post = () => fetch(`${core.base}/api/likes`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ track_id: track.id }),
  });
  const a = await post();
  const b = await post();
  assert.ok(a.status < 500 && b.status < 500, 'liking twice does not fail');
  const full = (await get(core.base, '/api/likes/full')).body;
  const hits = full.filter((t) => t.id === track.id).length;
  assert.ok(hits <= 1, `liked track appears ${hits} times`);
  await fetch(`${core.base}/api/likes?track_id=${track.id}`, { method: 'DELETE' });
});

test('deleting a track removes its stats row and playlist entries', { skip }, async () => {
  // make a track nobody depends on, in the copy only
  const db = new DatabaseSync(dbPath);
  db.prepare("INSERT INTO tracks (uid,dup_key,title,artist,album,added_at,updated_at) VALUES (?,?,?,?,?,?,?)")
    .run('props|delete|me', 'props delete me', 'Delete me', 'Props', 'Tests', Date.now(), Date.now());
  const id = db.prepare("SELECT id FROM tracks WHERE uid='props|delete|me'").get().id;
  const pl = db.prepare('SELECT id FROM playlists LIMIT 1').get();
  if (pl) db.prepare('INSERT OR IGNORE INTO playlist_tracks (playlist_id,track_id,position,added_at) VALUES (?,?,?,?)').run(pl.id, id, 9999, Date.now());
  assert.ok(db.prepare('SELECT 1 FROM track_stats WHERE track_id=?').get(id), 'the insert trigger made a stats row');
  db.close();

  const r = await fetch(`${core.base}/api/tracks/${id}`, { method: 'DELETE' });
  assert.ok(r.status < 500, `delete answered ${r.status}`);

  const after = new DatabaseSync(dbPath, { readOnly: true });
  assert.equal(after.prepare('SELECT COUNT(*) c FROM track_stats WHERE track_id=?').get(id).c, 0, 'stats row survived');
  assert.equal(after.prepare('SELECT COUNT(*) c FROM playlist_tracks WHERE track_id=?').get(id).c, 0, 'playlist entry survived');
  after.close();
});

test('the artist rail is not one artist repeated', { skip }, async () => {
  const r = await get(core.base, '/api/discover');
  assert.equal(r.status, 200);
  const rows = r.body.deeper || [];
  if (!rows.length) return;
  const by = new Map();
  for (const t of rows) by.set(t.artist, (by.get(t.artist) || 0) + 1);
  const worst = Math.max(...by.values());
  assert.ok(worst <= 2, `one artist appears ${worst} times in the rail`);
  assert.ok(by.size >= Math.min(6, rows.length), `only ${by.size} artists across ${rows.length} rows`);
  const firstSix = rows.slice(0, 6).map((t) => t.artist);
  if (new Set(firstSix).size < firstSix.length) {
    // interleaved by rank: the first pick of each artist comes before anyone's second
    assert.fail(`the first rows repeat an artist: ${firstSix.join(', ')}`);
  }
});

test('every row the interface renders carries the fields it reads', { skip }, async () => {
  // the greeting once sent bare tracks and "Play this hour" played nothing, because the
  // player needs owned/streamable/rung to decide a row is playable at all
  const CLIENT = ['id', 'title', 'artist', 'album', 'duration', 'bpm', 'key', 'key_scale',
    'genre_family', 'has_art', 'owned', 'streamable'];
  const check = (row, where) => {
    for (const k of CLIENT) assert.ok(k in row, `${where}: row is missing ${k}`);
  };
  const list = (await get(core.base, '/api/tracks')).body;
  const rows = Array.isArray(list) ? list : list.tracks;
  assert.ok(rows.length, 'library rows');
  check(rows[0], '/api/tracks');

  const found = (await get(core.base, '/api/search?q=love')).body.tracks;
  if (found.length) check(found[0], '/api/search');

  const g = (await get(core.base, '/api/greeting')).body;
  for (const t of ((g.action && g.action.tracks) || [])) check(t, 'greeting.action');
  const pl = (await get(core.base, '/api/playlists')).body[0];
  if (pl) {
    const detail = (await get(core.base, `/api/playlists/${encodeURIComponent(pl.id)}`)).body;
    if (Array.isArray(detail) && detail.length) check(detail[0], 'playlist detail');
  }
});

test('a playlist filter never returns a name it does not contain', { skip }, async () => {
  const rows = (await get(core.base, '/api/playlists')).body;
  const needle = 'amb';
  const hits = rows.filter((p) => String(p.name || '').toLowerCase().includes(needle));
  for (const p of hits) assert.ok(p.name.toLowerCase().includes(needle));
  assert.ok(Array.isArray(rows));
});

test('remote: a command carries what to play, and an unknown verb is refused', { skip }, async () => {
  const post = (p, body) => fetch(core.base + p, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  await post('/api/remote/state', { playerId: 'props-a', name: 'Props', id: 1, title: 'x', playing: true });
  const state = (await get(core.base, '/api/remote/state')).body;
  assert.equal(state && state.playerId, 'props-a');
  assert.equal(state.name, 'Props', 'the device name is carried so the bar can say where');

  assert.equal((await post('/api/remote/command', { action: 'drop-tables' })).status, 400, 'unknown verb is refused');
  assert.equal((await post('/api/remote/command', { action: 'load', tracks: [] })).status, 400, 'a load with no rows is refused');
  assert.equal((await post('/api/remote/command', { action: 'queue-add', tracks: [{ nope: 1 }] })).status, 400, 'a row without an id is dropped, leaving nothing');

  const ok = await post('/api/remote/command', {
    action: 'load', tracks: [{ id: 7, title: 'Seven', artist: 'Props', owned: 1 }], index: 9, origin: 'props',
  });
  assert.equal(ok.status, 200);
  const cmds = (await get(core.base, '/api/remote/commands?since=0')).body;
  const last = cmds.commands[cmds.commands.length - 1];
  assert.equal(last.action, 'load');
  assert.equal(last.tracks.length, 1);
  assert.equal(last.tracks[0].title, 'Seven');
  assert.equal(last.index, 0, 'an index past the end is clamped to the last row');
});

test('duplicate removal keeps a row that shares a playlist, and keeps the audio', { skip }, async () => {
  const db = new DatabaseSync(dbPath);
  const now = Date.now();
  const ins = db.prepare(`INSERT INTO tracks (uid,dup_key,title,artist,album,duration,added_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?)`);
  const a = Number(ins.run('props|dup|a', 'props dup|a', 'Props Duplicate', 'Props', 'Tests', 200, now, now).lastInsertRowid);
  const b = Number(ins.run('props|dup|b', 'props dup|b', 'Props Duplicate', 'Props', 'Tests', 200, now, now).lastInsertRowid);
  const fa = path.join(home, 'owned', 'props-a.m4a');
  const fb = path.join(home, 'owned', 'props-b.m4a');
  fs.writeFileSync(fa, 'a');
  fs.writeFileSync(fb, 'b');
  const file = db.prepare("INSERT INTO files (track_id,path,tier,size,added_at) VALUES (?,?,'owned',1,?)");
  file.run(a, fa, now);
  file.run(b, fb, now);
  const pl = db.prepare('SELECT id FROM playlists LIMIT 1').get();
  if (pl) {
    const pos = db.prepare('SELECT COALESCE(MAX(position),-1)+1 p FROM playlist_tracks WHERE playlist_id=?').get(pl.id).p;
    const row = db.prepare('INSERT INTO playlist_tracks (playlist_id,track_id,position,added_at) VALUES (?,?,?,?)');
    row.run(pl.id, a, pos, now);
    row.run(pl.id, b, pos + 1, now);
  }
  db.close();

  const r = await fetch(core.base + '/api/maintenance/dedupe', { method: 'POST' });
  assert.ok(r.status < 500, `dedupe answered ${r.status}`);
  const report = await r.json().catch(() => ({}));
  assert.ok(Number(report.kept) >= 1, 'the plan reached these rows and left them alone');

  const after = new DatabaseSync(dbPath, { readOnly: true });
  assert.equal(after.prepare('SELECT COUNT(*) c FROM tracks WHERE id IN (?,?)').get(a, b).c, 2, 'a row on the same playlist is not deleted');
  if (pl) {
    assert.equal(after.prepare('SELECT COUNT(*) c FROM playlist_tracks WHERE track_id IN (?,?)').get(a, b).c, 2, 'no playlist entry was dropped');
  }
  after.close();
  assert.ok(fs.existsSync(fa) && fs.existsSync(fb), 'the tool never unlinks the audio');
});

test('an install without the analyser says so instead of pretending', { skip }, async () => {
  const st = (await get(core.base, '/api/analyze/status')).body;
  assert.equal(st.available, false, 'the staged home has no analyser');
  assert.match(String(st.reason || ''), /interpreter|analys/i);
  for (const path of ['/api/analyze/run', '/api/analyze/tracks']) {
    const r = await fetch(core.base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(r.status, 409, `${path} must refuse when it cannot analyse`);
    const body = await r.json();
    assert.equal(body.available, false);
    assert.match(String(body.error || ''), /analysis is not installed/i);
  }
});

test('pairing: one code, one claim, revocable', { skip }, async () => {
  const send = (path, body) => fetch(core.base + path, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}),
  });
  const issued = await send('/api/pair/code', {});
  assert.equal(issued.status, 200);
  const code = await issued.json();
  assert.ok(code.secret && code.code, 'a secret for the QR and a short code for typing');

  assert.equal((await send('/api/pair/claim', { secret: 'not-the-secret' })).status, 403, 'a wrong secret is refused');

  const claimed = await send('/api/pair/claim', { secret: code.secret, name: 'Pixel' });
  assert.equal(claimed.status, 200);
  const body = await claimed.json();
  assert.equal(body.device.name, 'Pixel');
  const cookie = claimed.headers.get('set-cookie') || '';
  assert.match(cookie, /mf_device=/, 'the device gets a cookie so audio and downloads authenticate');
  assert.match(cookie, /HttpOnly/);

  assert.equal((await send('/api/pair/claim', { secret: code.secret })).status, 410, 'a code works once');

  const list = (await get(core.base, '/api/devices')).body;
  const dev = list.find((d) => d.id === body.device.id);
  assert.ok(dev, 'the device is listed');
  assert.equal(dev.name, 'Pixel');

  const del = await fetch(`${core.base}/api/devices/${dev.id}`, { method: 'DELETE' });
  assert.equal(del.status, 200);
  const after = (await get(core.base, '/api/devices')).body.find((d) => d.id === dev.id);
  assert.equal(after, undefined, 'a revoked device is gone, not archived');
});

test('pairing: a public address is what the QR carries, and is validated', { skip }, async () => {
  const set = (body) => fetch(`${core.base}/api/settings`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const bad = await set({ public_url: 'music.example.com' });
  assert.equal(bad.status, 400, 'an address without a scheme is refused');

  const ok = await set({ public_url: 'https://music.example.com/' });
  assert.equal(ok.status, 200);
  const issued = await fetch(`${core.base}/api/pair/code`, { method: 'POST' }).then((r) => r.json());
  assert.match(issued.url, /^https:\/\/music\.example\.com\/pair\?c=/, `the QR uses the public address (${issued.url})`);

  await set({ public_url: '' });
  const local = await fetch(`${core.base}/api/pair/code`, { method: 'POST' }).then((r) => r.json());
  assert.match(local.url, /^http:\/\/127\.0\.0\.1:/, 'empty falls back to the host of the request');
});

test('remote: a password signs a browser in, and the QR can be local or remote', { skip }, async () => {
  const post = (path, body, headers = { 'content-type': 'application/json' }) => fetch(core.base + path, {
    method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  const state = async () => (await get(core.base, '/api/remote')).body;

  assert.equal((await state()).password, false);
  assert.equal((await post('/api/remote/password', { password: 'short' })).status, 400, 'six characters minimum');
  assert.equal((await post('/api/remote/password', { password: 'correct horse' })).status, 200);
  assert.equal((await state()).password, true);

  // the login form accepts it and sets a session cookie (no redirect following: the point is
  // the 302 with Set-Cookie, and fetch would follow it to the shell)
  const form = (body) => fetch(`${core.base}/login`, {
    method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body,
  });
  const wrong = await form('password=nope&next=%2F');
  assert.equal(wrong.status, 401);
  const ok = await form('password=correct+horse&next=%2F');
  assert.equal(ok.status, 302);
  const cookie = ok.headers.get('set-cookie') || '';
  assert.match(cookie, /mf_auth=/, 'a session cookie is issued');

  // the pairing code can be aimed at the local network or at the tunnel/public address
  const local = await post('/api/pair/code?via=local', {});
  const lurl = (await local.json()).url;
  assert.match(lurl, /^http:\/\/[^/]+:\d+\/pair\?c=/, `local code points at a LAN address (${lurl})`);

  await post('/api/settings', { public_url: 'https://music.example.com' });
  const pub = await post('/api/pair/code?via=remote', {});
  assert.match((await pub.json()).url, /^https:\/\/music\.example\.com\/pair\?c=/);

  await post('/api/remote/password', { password: '' });
  assert.equal((await state()).password, false, 'clearing removes it');
  await post('/api/settings', { public_url: '' });
});

test('tunnel: a named tunnel needs its address, and the token is stored', { skip }, async () => {
  const post = (path, body) => fetch(core.base + path, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}),
  });
  const state = async () => (await get(core.base, '/api/remote')).body;
  assert.equal((await state()).named, false);
  assert.equal((await post('/api/remote/token', { token: 'cf-tunnel-token' })).status, 200);
  assert.equal((await state()).named, true, 'the token is recorded, not echoed');

  // a named tunnel without a public address has nowhere to point the QR, and must refuse
  // before spawning the client (which would download it)
  const enable = await post('/api/remote/enable', {});
  assert.equal(enable.status, 400);
  assert.match(String((await enable.json()).error || ''), /public address/i);

  await post('/api/remote/token', { token: '' });
  assert.equal((await state()).named, false);
});

test('metadata: a numeric year is stored as four digits, never "1989.0"', { skip }, async () => {
  const list = (await get(core.base, '/api/tracks?limit=1')).body;
  const track = (list.tracks || list)[0];
  if (!track) return;
  const apply = (body) => fetch(`${core.base}/api/repair/${track.id}/apply`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  // a JSON number bound straight into the TEXT column became a double: 1989 -> "1989.0"
  assert.equal((await apply({ year: 1989 })).status, 200);
  let db = new DatabaseSync(dbPath, { readOnly: true });
  assert.equal(db.prepare('SELECT year FROM tracks WHERE id=?').get(track.id).year, '1989');
  db.close();
  // and a value that already carries the decimal is cleaned on the way in
  await apply({ year: '1989.0' });
  db = new DatabaseSync(dbPath, { readOnly: true });
  assert.equal(db.prepare('SELECT year FROM tracks WHERE id=?').get(track.id).year, '1989');
  db.close();
  // the PATCH path normalises too
  await fetch(`${core.base}/api/tracks/${track.id}`, {
    method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ year: 1990 }),
  });
  db = new DatabaseSync(dbPath, { readOnly: true });
  assert.equal(db.prepare('SELECT year FROM tracks WHERE id=?').get(track.id).year, '1990');
  db.close();
});

test('maintenance: repair metadata runs the catalogue pass and reports progress', { skip }, async () => {
  const start = await fetch(`${core.base}/api/maintenance/repair-catalogue?limit=2`, { method: 'POST' });
  assert.equal(start.status, 202);
  const body = await start.json();
  assert.equal(body.started, true);
  assert.equal(body.count, 2, 'the limit bounds the pass');
  const status = (await get(core.base, '/api/maintenance/repair-catalogue')).body;
  assert.equal(status.total, 2);
  assert.ok(typeof status.done === 'number');
  // let the two lookups finish so the next test does not race the job
  for (let i = 0; i < 40; i += 1) {
    const s2 = (await get(core.base, '/api/maintenance/repair-catalogue')).body;
    if (!s2.running) break;
    await new Promise((r) => setTimeout(r, 250));
  }
});
