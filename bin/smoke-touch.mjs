#!/usr/bin/env node
/* Touch smoke. The desktop browser is not how this app is used: a tap is not a click, a
 * sheet lands under the finger, and a hit target that works with a mouse can be dead with a
 * thumb. Every bug that reached the owner as "nothing happens" in the last week was invisible
 * to a desktop test.
 *
 *   BASE=http://192.168.1.124:8710 node bin/smoke-touch.mjs
 *
 * Needs playwright installed. Mutates one playlist's kids flag and puts it back.
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let chromium;
for (const id of [process.env.PLAYWRIGHT_PATH, 'playwright'].filter(Boolean)) {
  try { ({ chromium } = require(id)); break; } catch { /* try next */ }
}
if (!chromium) {
  console.error('playwright not found: set PLAYWRIGHT_PATH or npm i -D playwright');
  process.exit(2);
}

const BASE = (process.env.BASE || 'http://127.0.0.1:8710').replace(/\/+$/, '');
const fail = [];
const ok = (name, cond, detail = '') => {
  if (cond) console.log(`  ok   ${name}`);
  else { console.log(`  FAIL ${name} ${detail}`); fail.push(name); }
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3000);

/* 1. a fast tap on a sheet item does something */
const target = await page.evaluate(async () => {
  const r = await api('/api/playlists', { nocache: true });
  const list = Array.isArray(r) ? r : r.playlists;
  const p = list.find((x) => !x.kids && x.kind === 'listen') || list[0];
  await loadPlaylists();
  openPlaylist(p.id);
  return { id: p.id, kids: !!p.kids };
});
await page.waitForTimeout(1800);
const patches = [];
page.on('request', (r) => { if (/\/api\/playlists\/[^/]+$/.test(r.url()) && r.method() === 'PATCH') patches.push(r.postData()); });
const dots = await page.evaluate(() => {
  const r = document.getElementById('pl-menu').getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
});
await page.touchscreen.tap(dots.x, dots.y);
await page.waitForTimeout(90);                    // a thumb, not a mouse
const item = await page.evaluate(() => {
  const b = document.querySelector('#ctx button[data-act="pl-kids"]');
  if (!b) return null;
  const r = b.getBoundingClientRect();
  return { x: r.left + 20, y: r.top + r.height / 2 };
});
ok('sheet opens on a tap', !!item);
if (item) await page.touchscreen.tap(item.x, item.y);
await page.waitForTimeout(1200);
ok('a tap 90ms after opening reaches the item', patches.length > 0, patches.join(' '));
ok('the change applied', await page.evaluate(async (id) => {
  const r = await api('/api/kids', { nocache: true });
  return (r.playlists || []).some((x) => x.id === id);
}, target.id));
/* put it back */
await page.evaluate(async (id) => {
  await api(`/api/playlists/${encodeURIComponent(id)}`, {
    method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kids: 0 }),
  });
}, target.id);

/* 1a. settings lives in the top bar, not in the rail */
ok('settings is a top-bar icon, not a rail row', await page.evaluate(() => {
  const top = document.getElementById('top-settings');
  const rail = [...document.querySelectorAll('.sidebar .snav-btn')].some((b) => /Settings/.test(b.textContent));
  const bottom = !!document.querySelector('.bottomnav [data-nav="settings"]');
  return !!top && top.dataset.tip === 'Settings' && !rail && bottom;
}));

/* 1b. the sidebar tools survive the list render */
ok('sidebar filter and sort are rendered', await page.evaluate(() => !!(document.getElementById('pl-filter') && document.getElementById('pl-sort'))));

/* 2. Settings opens on a control, not on a sentence */
await page.evaluate(() => nav('settings'));
await page.waitForTimeout(2000);
ok('settings has no filler subtitle', await page.evaluate(() => !document.querySelector('#view .page-sub')));
ok('settings is grouped', await page.evaluate(() => document.querySelectorAll('.set-group-title').length >= 4));
ok('the explainer is closed', await page.evaluate(() => {
  const d = document.querySelector('.set-more');
  return !d || d.open === false;
}));

/* 3. the mode switch stays inside its card */
ok('the group label clears the card below it', await page.evaluate(() => {
  const t = document.querySelector('.set-group-title');
  const card = document.querySelector('.set-mode');
  if (!t || !card) return false;
  return card.getBoundingClientRect().top - t.getBoundingClientRect().bottom >= 6;
}));

ok('mode switch inside the card', await page.evaluate(() => {
  const card = document.querySelector('.set-mode');
  const sw = card && card.querySelector('.kind-switch');
  if (!card || !sw) return false;
  const c = card.getBoundingClientRect();
  const s = sw.getBoundingClientRect();
  return s.left >= c.left + 8 && s.right <= c.right - 8;
}));

/* 4. a kids session never gets an adult track back from the radio */
const kidsRadio = await page.evaluate(async () => {
  const pls = await api('/api/playlists', { nocache: true });
  const list = Array.isArray(pls) ? pls : pls.playlists;
  const kids = list.filter((p) => p.kids);
  if (!kids.length) return { skip: true };
  const ids = new Set();
  for (const k of kids) {
    const rows = await api(`/api/playlists/${encodeURIComponent(k.id)}`, { nocache: true });
    for (const r of (Array.isArray(rows) ? rows : [])) ids.add(r.id);
  }
  if (!ids.size) return { skip: true };
  const all = await api('/api/tracks', { nocache: true });
  const adult = all.find((t) => !ids.has(t.id));
  if (!adult) return { skip: true };
  document.cookie = 'mf_kids=1; path=/';
  const radio = await api(`/api/radio/${adult.id}`, { nocache: true });
  document.cookie = 'mf_kids=; path=/; max-age=0';
  return { n: radio.length, outside: radio.filter((t) => !ids.has(t.id)).length };
});
ok('kids radio stays inside kids playlists', kidsRadio.skip || kidsRadio.outside === 0,
  JSON.stringify(kidsRadio));

/* 5. discovery rails do not show what belongs to a kids playlist */
const discover = await page.evaluate(async () => {
  const pls = await api('/api/playlists', { nocache: true });
  const kids = (Array.isArray(pls) ? pls : pls.playlists).filter((p) => p.kids);
  if (!kids.length) return { skip: true };
  const ids = new Set();
  for (const k of kids) {
    const rows = await api(`/api/playlists/${encodeURIComponent(k.id)}`, { nocache: true });
    for (const r of (Array.isArray(rows) ? rows : [])) ids.add(r.id);
  }
  const d = await api('/api/discover', { nocache: true });
  const all = [...(d.recent || []), ...(d.deeper || []), ...(d.unplaylisted || [])];
  return { n: all.length, fromKids: all.filter((t) => ids.has(t.id)).length };
});
ok('discovery hides kids playlists', discover.skip || discover.fromKids === 0, JSON.stringify(discover));

/* 6. the greeting's fact plays what it promises */
const fact = await page.evaluate(async () => {
  const btn = document.getElementById('mast-fact-go');
  if (!btn) return { skip: true };
  const text = btn.textContent.trim().slice(0, 60);
  btn.click();
  await new Promise((r) => setTimeout(r, 2500));
  const out = { text, queue: state.queue.length, current: state.current ? state.current.title : null };
  try { audio.pause(); } catch {}
  return out;
});
ok('the greeting plays what it promises', fact.skip || (fact.queue > 0 && !!fact.current), JSON.stringify(fact));

ok('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '));

await browser.close();
console.log(fail.length ? `\n${fail.length} failed` : '\ntouch smoke: all pass');
process.exit(fail.length ? 1 : 0);
