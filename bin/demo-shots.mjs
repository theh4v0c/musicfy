#!/usr/bin/env node
/* Rebuild docs/screenshots from a small, fictional library.
 *
 *   NODE_PATH=/path/to/playwright node bin/demo-shots.mjs
 *
 * Why a demo library: the README says the screenshots are not the owner's library, and that
 * has to stay true. This script builds one from scratch in a temp home (fictional artists,
 * generated covers, silent audio), boots a core against it on its own port, and photographs
 * the real interface. Nothing here touches an installed library: it refuses to run when
 * MUSICFY_HOME is set.
 */
import { spawn, execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'docs', 'screenshots');
const PORT = Number(process.env.DEMO_PORT || 8799);

if (process.env.MUSICFY_HOME) {
  console.error('demo-shots: MUSICFY_HOME is set. This builds its own library; unset it first.');
  process.exit(2);
}

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'mf-demo-'));
for (const d of ['data', 'data/covers', 'owned/demo', 'cache', 'logs', 'backups']) fs.mkdirSync(path.join(home, d), { recursive: true });
fs.writeFileSync(path.join(home, 'data', 'settings.json'), JSON.stringify({
  display_name: 'Rui', email: '', country: 'BR', timezone: 'America/Sao_Paulo',
  taste_genres: 'techno, house, metal', taste_avoid: 'reggaeton',
  onboarding_done: true, onboarding_step: 99, ui_tier: 'dj', key_format: 'camelot',
  // a fictional name; the screenshots are public and must never carry a real child's name
  kids_name: 'Lia', kids_age: '7 to 10',
}));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const run = (cmd, args, opts = {}) => new Promise((resolve, reject) => {
  execFile(cmd, args, { timeout: 120000, maxBuffer: 8 * 1024 * 1024, ...opts }, (e, out) => (e ? reject(e) : resolve(String(out))));
});

async function boot(port) {
  const child = spawn(process.execPath, [path.join(ROOT, 'core', 'core.js')], {
    env: { ...process.env, MUSICFY_HOME: home, MUSICFY_PORT: String(port), MUSICFY_BIND: '127.0.0.1', MUSICFY_TOKEN: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', (c) => { log += c; });
  child.stderr.on('data', (c) => { log += c; });
  const end = Date.now() + 25000;
  while (Date.now() < end) {
    try { const r = await fetch(`http://127.0.0.1:${port}/api/stats`); if (r.ok) return { child, base: `http://127.0.0.1:${port}` }; } catch { /* booting */ }
    await sleep(80);
  }
  child.kill('SIGKILL');
  throw new Error(`core did not start:\n${log.slice(0, 2000)}`);
}

/* ---------------------------------------------------------------- the library */

const ALBUMS = [
  { artist: 'Vela Nova', album: 'Night Ferry', year: '2024', genre: 'Techno', family: 'electronic', hue: '#2b3a55', tracks: [
    ['Harbour Lights', 128, '8A', 402], ['Cold Current', 130, '9A', 371], ['Night Ferry', 126, '8A', 388],
    ['Salt Air', 132, '9B', 356], ['Last Crossing', 128, '8A', 421]] },
  { artist: 'Kestrel', album: 'Paper Rites', year: '2023', genre: 'House', family: 'electronic', hue: '#4a2f3a', tracks: [
    ['Paper Rites', 124, '6A', 344], ['Slow Bloom', 122, '7A', 368], ['Loose Change', 126, '6A', 331],
    ['Corner Shop', 124, '6A', 359]] },
  { artist: 'Marrow', album: 'Trench', year: '2022', genre: 'Metal', family: 'metal', hue: '#3a3f45', tracks: [
    ['Trench', 96, '2A', 289], ['The Weight', 92, '3A', 312], ['Cold Iron', 98, '2A', 301], ['Ash Line', 94, '3A', 276]] },
  { artist: 'Halcyon Field', album: 'Long Grass', year: '2025', genre: 'Ambient', family: 'electronic', hue: '#3c4a3a', tracks: [
    ['Long Grass', 84, '4B', 512], ['No Wind', 82, '4B', 488], ['Bee Line', 86, '5B', 460]] },
  { artist: 'Static Bloom', album: 'Wet Season', year: '2024', genre: 'Hip Hop', family: 'hip hop', hue: '#503a2a', tracks: [
    ['Wet Season', 88, '11A', 221], ['Two Phones', 90, '11A', 198], ['Low Battery', 86, '12A', 209], ['Night Bus', 88, '11A', 232]] },
  { artist: 'Orfeo', album: 'Salt & Copper', year: '2021', genre: 'Downtempo', family: 'electronic', hue: '#2f2a44', tracks: [
    ['Salt & Copper', 100, '10A', 342], ['Riverbed', 102, '10A', 366], ['Old Walls', 98, '9A', 331]] },
];

function coverSvg(album) {
  const initials = album.artist.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  const hue2 = album.hue;
  return `<html><body style="margin:0">
    <div style="width:400px;height:400px;background:linear-gradient(145deg,${hue2},#111214 70%);display:flex;align-items:flex-end;padding:26px;box-sizing:border-box">
      <div style="font:700 120px/1 -apple-system,system-ui;color:rgba(245,244,240,.88);letter-spacing:-.04em">${initials}</div>
    </div></body></html>`;
}

async function makeCovers(browser) {
  const page = await browser.newPage({ viewport: { width: 400, height: 400 } });
  const files = {};
  for (const [i, al] of ALBUMS.entries()) {
    await page.setContent(coverSvg(al));
    const file = path.join(home, 'data', 'covers', `demo-${i}.jpg`);
    await page.screenshot({ path: file, type: 'jpeg', quality: 92 });
    files[al.album] = file;
  }
  await page.close();
  return files;
}

async function seed(covers) {
  const db = new DatabaseSync(path.join(home, 'data', 'musicfy.db'));
  const now = Math.floor(Date.now() / 1000);
  let id = 0;
  const trackIds = [];
  for (const [ai, al] of ALBUMS.entries()) {
    for (const [ti, [title, bpm, key, dur]] of al.tracks.entries()) {
      id += 1;
      const secs = dur;
      const audio = path.join(home, 'owned', 'demo', `${id} ${title.replace(/[^\w]+/g, '-')}.m4a`);
      await run('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `anullsrc=r=44100:cl=stereo`, '-t', String(secs), '-c:a', 'aac', '-b:a', '192k', audio]);
      const cover = path.join(home, 'data', 'covers', `demo-${ai}.jpg`);
      fs.copyFileSync(cover, path.join(home, 'data', 'covers', `${id}.jpg`));
      const beat = JSON.stringify(Array.from({ length: Math.min(64, Math.floor(secs / (60 / bpm))) }, (_, i2) => +(i2 * (60 / bpm)).toFixed(3)));
      db.prepare(`INSERT INTO tracks (uid, dup_key, title, artist, album, year, genre, genre_family, duration, format,
          bpm, key, key_scale, key_confidence, loudness, energy, beat_grid, sections, energy10, has_art,
          analyzed_at, analysis_version, added_at, updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
        `${al.artist.toLowerCase()}|${al.album.toLowerCase()}|${title.toLowerCase()}`,
        `${al.artist.toLowerCase()}|${title.toLowerCase()}`,
        title, al.artist, al.album, al.year, al.genre, al.family, secs, 'm4a',
        bpm, key.replace(/[AB]$/, ''), key.endsWith('A') ? 'minor' : 'major', 0.9, -9.2, 0.62,
        beat, JSON.stringify([{ at: 0, label: 'intro' }, { at: Math.floor(secs * 0.25), label: 'build' }, { at: Math.floor(secs * 0.55), label: 'drop' }]),
        JSON.stringify(Array.from({ length: 10 }, () => +(0.4 + Math.random() * 0.4).toFixed(2))),
        1, now - ai * 86400, ai * 86400, now - (ALBUMS.length - ai) * 86400, now - (ALBUMS.length - ai) * 86400);
      const tid = db.prepare('SELECT id FROM tracks WHERE uid=?').get(`${al.artist.toLowerCase()}|${al.album.toLowerCase()}|${title.toLowerCase()}`).id;
      db.prepare('INSERT INTO files (track_id,path,tier,bitrate,size,mtime,added_at) VALUES (?,?,?,?,?,?,?)')
        .run(tid, audio, 'owned', 192000, fs.statSync(audio).size, now, now - (ALBUMS.length - ai) * 86400);
      db.prepare('INSERT OR REPLACE INTO resolutions (track_id,rung,quality,resolved_at) VALUES (?,?,?,?)')
        .run(tid, 'local', '192k', now);
      trackIds.push({ id: tid, album: al.album, artist: al.artist, title, dur: secs });
    }
  }

  const mk = (pid, name, kind, rows) => {
    db.prepare('INSERT INTO playlists (id,name,source,kind,created_at,updated_at) VALUES (?,?,?,?,?,?)')
      .run(pid, name, 'manual', kind, now, now);
    rows.forEach((t, i) => db.prepare('INSERT INTO playlist_tracks (playlist_id,track_id,position,added_at) VALUES (?,?,?,?)').run(pid, t.id, i, now));
  };
  const pick = (album, n) => trackIds.filter((t) => t.album === album).slice(0, n);
  const dj = [...pick('Night Ferry', 5), ...pick('Paper Rites', 4), ...pick('Wet Season', 4)];
  mk('demo-dj', 'Friday at the club', 'dj', dj);
  mk('demo-listen', 'Sunday morning', 'listen', [...pick('Long Grass', 3), ...pick('Salt & Copper', 3)]);
  mk('demo-children', 'Bedtime', 'listen', [...pick('Long Grass', 3)]);
  db.prepare('UPDATE playlists SET kids=1 WHERE id=?').run('demo-children');
  mk('demo-children-2', 'Sprunki', 'listen', [...pick('Salt & Copper', 3)]);
  db.prepare('UPDATE playlists SET kids=1 WHERE id=?').run('demo-children-2');
  mk('demo-children-3', 'Car songs', 'listen', [...pick('Wet Season', 3)]);
  db.prepare('UPDATE playlists SET kids=1 WHERE id=?').run('demo-children-3');

  const week = now - 6 * 86400;
  for (let i = 0; i < 26; i += 1) {
    const t = dj[i % dj.length];
    db.prepare('INSERT INTO listens (track_id,played_at,ms_played,source,scrobbled) VALUES (?,?,?,?,0)').run(t.id, week + i * 5400, 180000, 'local');
  }
  for (const t of dj.slice(0, 6)) db.prepare('INSERT OR IGNORE INTO likes (track_id,created_at) VALUES (?,?)').run(t.id, now - 86400);
  db.close();
  return { dj, listen: pick('Long Grass', 3) };
}

/* ---------------------------------------------------------------- the shots */

async function shots(base, seeded) {
  const browser = await chromium.launch();
  fs.mkdirSync(OUT, { recursive: true });
  const desk = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });

  const nav = async (page, label) => {
    await page.evaluate((l) => {
      const el = [...document.querySelectorAll('.snav-btn, .bottomnav button')].find((e) => e.textContent.trim().toLowerCase() === l);
      if (el) el.click();
    }, label);
    await page.waitForTimeout(1400);
  };
  const shoot = async (page, name) => {
    // the filter takes the caret on arrival (by design); a screenshot does not need the ring
    await page.evaluate(() => { try { document.activeElement && document.activeElement.blur(); } catch {} });
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(OUT, `${name}.jpg`), type: 'jpeg', quality: 88 });
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (over > 1) throw new Error(`${name}: ${over}px horizontal overflow`);
    console.log('  wrote', name + '.jpg');
  };

  // home
  const d = await desk.newPage();
  await d.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
  await d.waitForSelector('#mast-greet', { timeout: 20000 });
  await d.waitForTimeout(2500);
  await shoot(d, 'home');

  await nav(d, 'library');
  await d.waitForSelector('#songs-list .trow', { timeout: 20000 });
  await d.waitForTimeout(800);
  await shoot(d, 'library');

  await nav(d, 'prep');
  await d.waitForSelector('#dj-list > *', { timeout: 20000 });
  await d.waitForTimeout(800);
  await shoot(d, 'prep');

  // album page: the first album in the DJ set
  await d.evaluate((album) => renderAlbum(album), 'Night Ferry');
  await d.waitForTimeout(1600);
  await shoot(d, 'album');

  await d.goto(`${base}/?kids=1`, { waitUntil: 'domcontentloaded' }).catch(() => {});
  await nav(d, 'kids');
  await d.waitForTimeout(1600);
  await shoot(d, 'kids');

  // phone: a playlist
  const p = await phone.newPage();
  await p.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
  await p.waitForTimeout(1500);
  await p.evaluate(() => openPlaylist('demo-dj', false));
  await p.waitForSelector('#tlist .trow', { timeout: 20000 });
  await p.waitForTimeout(900);
  await shoot(p, 'playlist-phone');

  await browser.close();
}

/* ---------------------------------------------------------------- main */

let core = null;
try {
  console.log('demo home:', home);
  core = await boot(PORT);                       // migrate
  core.child.kill('SIGTERM');
  await sleep(400);

  const browser = await chromium.launch();
  const covers = await makeCovers(browser);
  await browser.close();
  await seed(covers);

  core = await boot(PORT);
  await shots(core.base, null);
  console.log('done');
} finally {
  if (core) { try { core.child.kill('SIGTERM'); } catch {} }
  if (!process.env.KEEP_DEMO_HOME) { try { fs.rmSync(home, { recursive: true, force: true }); } catch {} }
}
