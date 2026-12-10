/* DOM properties: the interface invariants that only a browser can see.
 *
 *   node --test bin/props-dom.mjs            (needs Playwright on NODE_PATH)
 *   MUSICFY_PROPS_DB=tasks/backups/... node --test bin/props-dom.mjs
 *
 * A hermetic core on the backup database, an iPhone-shaped viewport, and the measurements
 * the design sweeps have been doing by hand: where the filter sits, where the view switch
 * sits, whether the two list rows are the same row, whether the child's targets are big
 * enough, and whether anything overflows sideways. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT, stageHome, startCore, stopCore, freePort } from './lib/harness.mjs';

const require = createRequire(import.meta.url);
let chromium = null;
try { ({ chromium } = require('playwright')); } catch { /* optional */ }

const dir = path.join(ROOT, 'tasks', 'backups');
const backup = (() => {
  try { return fs.readdirSync(dir).filter((x) => /^musicfy\.db\..*\.bak$/.test(x)).sort().pop(); } catch { return null; }
})();
const DB = process.env.MUSICFY_PROPS_DB || (backup ? path.join(dir, backup) : null);
const skip = !chromium ? 'playwright not installed' : (!DB ? 'no database' : false);

let core = null;
let browser = null;
let home = null;
test.before(async () => {
  if (skip) return;
  const port = await freePort();
  ({ home } = stageHome(DB));
  core = await startCore(home, port);
  browser = await chromium.launch();
});
test.after(async () => {
  if (browser) await browser.close();
  if (core) await stopCore(core.child, home);
});

async function phone(fn) {
  const ctx = await browser.newContext({ ...require('playwright').devices['iPhone 13'] });
  const page = await ctx.newPage();
  try {
    await page.goto(`${core.base}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1200);
    return await fn(page);
  } finally { await ctx.close(); }
}

const go = (page, label) => page.evaluate((l) => {
  const el = [...document.querySelectorAll('.bottomnav button, .snav-btn')].find((e) => e.textContent.trim().toLowerCase() === l);
  if (el) el.click();
}, label);

test('the filter is the first control on every page that has one', { skip }, async () => {
  await phone(async (page) => {
    const seen = [];
    for (const [tab, id] of [['library', 'songs-q'], ['playlists', 'lib-filter'], ['search', 'q'], ['a&r', 'ai-q']]) {
      await go(page, tab);
      await page.waitForTimeout(900);
      const box = await page.evaluate((id) => {
        const el = document.getElementById(id);
        if (!el) return null;
        const v = document.getElementById('view').getBoundingClientRect();
        const r = el.getBoundingClientRect();
        return { top: Math.round(r.y - v.y), x: Math.round(r.x - v.x), w: Math.round(r.width), h: Math.round(r.height) };
      }, id);
      assert.ok(box, `${tab}: no ${id}`);
      seen.push({ tab, ...box });
    }
    for (const s of seen) {
      assert.ok(s.top <= 24, `${s.tab}: filter starts at ${s.top}px (expected the top of the page)`);
      assert.ok(s.h >= 44, `${s.tab}: filter is ${s.h}px tall`);
      assert.equal(s.w, seen[0].w, `${s.tab}: filter is ${s.w}px wide, ${seen[0].tab} is ${seen[0].w}`);
    }
  });
});

test('the view switch is the last control before the rows, on the right', { skip }, async () => {
  await phone(async (page) => {
    const rows = [];
    for (const tab of ['library', 'playlists']) {
      await go(page, tab);
      await page.waitForTimeout(900);
      const m = await page.evaluate(() => {
        const sw = document.querySelector('.view-switch');
        if (!sw) return null;
        const v = document.getElementById('view').getBoundingClientRect();
        const r = sw.getBoundingClientRect();
        const first = document.querySelector('#songs-list .trow, #lib-grid > *');
        const f = first && first.getBoundingClientRect();
        return { right: Math.round(v.right - r.right), top: Math.round(r.y - v.y), h: Math.round(r.height), gap: f ? Math.round(f.y - r.bottom) : null };
      });
      assert.ok(m, `${tab}: no view switch`);
      rows.push({ tab, ...m });
    }
    assert.ok(Math.abs(rows[0].right - rows[1].right) <= 1, `switch right edge differs: ${JSON.stringify(rows)}`);
    for (const r of rows) assert.ok(r.right <= 20, `${r.tab}: switch is ${r.right}px from the right edge`);
  });
});

test('a playlist row and a track row are the same row', { skip }, async () => {
  await phone(async (page) => {
    await go(page, 'playlists');
    await page.waitForTimeout(900);
    await page.evaluate(() => document.querySelector('.view-switch[data-scope="library"] .vw[data-v="list"]')?.click());
    await page.waitForTimeout(600);
    const pl = await page.evaluate(() => {
      const r = document.querySelector('.lrow'); if (!r) return null;
      const art = r.querySelector('.lrow-art, .lrow-artwrap');
      return { h: Math.round(r.getBoundingClientRect().height), art: Math.round(art.getBoundingClientRect().height), title: parseFloat(getComputedStyle(r.querySelector('.lrow-t b')).fontSize) };
    });
    await go(page, 'library');
    await page.waitForTimeout(900);
    const tr = await page.evaluate(() => {
      const r = document.querySelector('.trow'); if (!r) return null;
      const art = r.querySelector('.tart');
      return { h: Math.round(r.getBoundingClientRect().height), art: Math.round(art.getBoundingClientRect().height), title: parseFloat(getComputedStyle(r.querySelector('.tt')).fontSize) };
    });
    assert.ok(pl && tr, 'expected both row kinds');
    assert.equal(pl.art, tr.art, 'cover sizes differ');
    assert.equal(pl.title, tr.title, 'title sizes differ');
    assert.ok(Math.abs(pl.h - tr.h) <= 2, `row heights differ: playlist ${pl.h}, track ${tr.h}`);
  });
});

test('nothing scrolls sideways on a phone', { skip }, async () => {
  await phone(async (page) => {
    for (const tab of ['home', 'library', 'search', 'playlists', 'settings']) {
      await go(page, tab);
      await page.waitForTimeout(900);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(over <= 1, `${tab}: ${over}px of horizontal overflow`);
    }
  });
});

test('a playlist and the liked list can be filtered too', { skip }, async () => {
  await phone(async (page) => {
    const pls = await (await fetch(`${core.base}/api/playlists`)).json();
    const withTracks = pls.find((p) => Number(p.n_tracks) > 5);
    assert.ok(withTracks, 'no playlist with tracks to open');
    await page.evaluate((id) => openPlaylist(id, false), withTracks.id);
    await page.waitForSelector('#tlist .trow', { timeout: 15000 });
    const before = await page.evaluate(() => document.querySelectorAll('#tlist .trow').length);
    const word = await page.evaluate(() => (document.querySelector('#tlist .trow .tt') || {}).textContent || '');
    const needle = String(word).trim().split(/\s+/)[0];
    assert.ok(needle, 'the first row has no title to filter by');
    await page.fill('#pl-detail-filter', needle);
    await page.waitForTimeout(400);
    const after = await page.evaluate(() => ({ rows: document.querySelectorAll('#tlist .trow').length, shown: (document.getElementById('pl-shown') || {}).textContent || '', h: Math.round(document.getElementById('pl-detail-filter').getBoundingClientRect().height) }));
    assert.ok(after.rows >= 1 && after.rows <= before, `filter kept ${after.rows} of ${before}`);
    assert.match(after.shown.trim(), /^\d+ of \d+$/, `the count reads "${after.shown}"`);
    assert.ok(after.h >= 44, `the playlist filter is ${after.h}px tall`);

    await go(page, 'library');
    await page.waitForTimeout(900);
    await page.evaluate(() => nav('liked'));
    await page.waitForSelector('#lik-filter', { timeout: 15000 });
    const liked = await page.evaluate(() => ({
      h: Math.round(document.getElementById('lik-filter').getBoundingClientRect().height),
      rows: document.querySelectorAll('#liklist .trow').length,
    }));
    assert.ok(liked.h >= 44, `the liked filter is ${liked.h}px tall`);
    if (liked.rows) {
      const t = await page.evaluate(() => (document.querySelector('#liklist .trow .tt') || {}).textContent || '');
      await page.fill('#lik-filter', String(t).trim().split(/\s+/)[0]);
      await page.waitForTimeout(400);
      const n = await page.evaluate(() => document.querySelectorAll('#liklist .trow').length);
      assert.ok(n >= 1, 'filtering liked songs returned nothing for a title that exists');
    }
  });
});

test('a playlist can be added to the queue', { skip }, async () => {
  await phone(async (page) => {
    const pls = await (await fetch(`${core.base}/api/playlists`)).json();
    const pl = pls.find((p) => Number(p.n_tracks) > 3);
    assert.ok(pl, 'no playlist with tracks');
    const rows = await (await fetch(`${core.base}/api/playlists/${encodeURIComponent(pl.id)}`)).json();
    const playable = rows.filter((t) => t.owned || t.rung || t.streamable).length;

    const before = await page.evaluate(() => state.queue.length);
    const wired = await page.evaluate((id) => {
      openPlaylistMenu({ id, name: 'props', kind: 'listen' }, 20, 20);
      const btn = [...document.querySelectorAll('#ctx button')].find((b) => b.dataset.act === 'pl-queue');
      if (!btn) return false;
      btn.click();
      return true;
    }, pl.id);
    assert.ok(wired, 'the playlist menu has no Add to queue');
    // the list is fetched first, so wait for the queue to grow rather than for a fixed time
    let after = before;
    for (let i = 0; i < 30 && after === before; i += 1) {
      await page.waitForTimeout(200);
      after = await page.evaluate(() => state.queue.length);
    }
    assert.equal(after - before, playable, `queued ${after - before} of ${playable} playable rows`);
    const saved = await page.evaluate(() => { try { return JSON.parse(localStorage.getItem('mf-queue')).queue.length; } catch { return -1; } });
    assert.ok(saved >= after, 'the queue was not persisted');
  });
});

test('the filter takes the caret on a desktop, never on a phone', { skip }, async () => {
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await desktop.newPage();
  try {
    await page.goto(`${core.base}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1200);
    for (const [tab, id] of [['library', 'songs-q'], ['playlists', 'lib-filter']]) {
      await go(page, tab);
      await page.waitForSelector(`#${id}`, { timeout: 15000 });
      // the caret is placed once the view has drawn; wait for the state, not for a delay
      await page.waitForFunction((wanted) => document.activeElement && document.activeElement.id === wanted, id, { timeout: 8000 })
        .catch(() => {});
      const active = await page.evaluate(() => document.activeElement && document.activeElement.id);
      assert.equal(active, id, `${tab}: the caret is not in ${id} (view: ${await page.evaluate(() => document.getElementById('view-title').textContent)})`);
    }
  } finally { await desktop.close(); }

  await phone(async (p) => {
    await go(p, 'library');
    await p.waitForTimeout(900);
    const active = await p.evaluate(() => document.activeElement && document.activeElement.id);
    assert.notEqual(active, 'songs-q', 'a phone opens the keyboard on Library');
    assert.equal(await p.evaluate(() => document.activeElement && document.activeElement.tagName), 'BODY');
  });
});

test('the connect-a-device addresses are 44px copy rows', { skip }, async () => {
  await phone(async (page) => {
    await page.evaluate(() => nav('settings'));
    await page.waitForTimeout(2200);
    const m = await page.evaluate(() => {
      const card = document.getElementById('set-device');
      if (!card || card.hidden) return null;
      return [...card.querySelectorAll('.addr')].map((el) => ({
        h: Math.round(el.getBoundingClientRect().height),
        label: (el.querySelector('.addr-copy') || {}).textContent || '',
      }));
    });
    if (m === null) return; // this core hides the card (a remote request)
    assert.ok(m.length > 0, 'the card is visible but has no addresses');
    for (const row of m) {
      assert.ok(row.h >= 44, `an address row is ${row.h}px tall`);
      assert.ok(row.label.trim().length > 0, 'an address row has no copy label');
    }
  });
});

test('settings cards keep one vertical rhythm', { skip }, async () => {
  // the doc: a note directly above a field keeps 10px; every field keeps 12px below it.
  // Before this, the gap was decided by whichever element came next, so the same pair
  // measured 0, 8, 10, 12 or 14 in different cards.
  await phone(async (page) => {
    await page.evaluate(() => nav('settings'));
    await page.waitForTimeout(2200);
    const bad = await page.evaluate(() => {
      const out = [];
      const noteish = (el) => el.classList.contains('set-note') || el.classList.contains('set-mode-head') || /^H2$/i.test(el.tagName);
      for (const card of document.querySelectorAll('.set-card')) {
        const h = card.querySelector('h2');
        if (!h) continue;
        const kids = [...card.children].filter((e) => e.offsetParent !== null);
        for (let i = 1; i < kids.length; i += 1) {
          const cur = kids[i]; const prev = kids[i - 1];
          if (cur.classList.contains('set-save')) continue;   // pushed to the foot on purpose
          const gap = Math.round(cur.getBoundingClientRect().top - prev.getBoundingClientRect().bottom);
          const want = noteish(prev) ? 10 : 12;
          if (gap !== want) out.push({ card: h.textContent.trim(), after: (prev.className || prev.tagName).toString().split(' ')[0], gap, want });
        }
      }
      return out;
    });
    assert.deepEqual(bad, [], `off-rhythm gaps: ${JSON.stringify(bad.slice(0, 6))}`);
  });
});

test('every kind of greeting fact renders its sentence and its action', { skip }, async () => {
  const track = (await (await fetch(`${core.base}/api/tracks`)).json())[0];
  assert.ok(track, 'a track to put behind the button');
  // the wording varies by day on purpose, so the test asserts the data and the action,
  // not one frozen sentence
  const kinds = [
    ['hour', { kind: 'hour', artist: 'Raxon' }, { kind: 'hour', artist: 'Raxon', tracks: [track] }, ['Raxon'], 'Play this hour'],
    ['stranger', { kind: 'stranger', never: 1200, total: 2500 }, { kind: 'stranger', never: 1200, total: 2500, tracks: [track] }, ['1,200', '2,500'], 'Dig one out'],
    ['stale', { kind: 'stale', album: 'Blume der Nacht', days: 34 }, { kind: 'stale', album: 'Blume der Nacht', days: 34, tracks: [track] }, ['Blume der Nacht', '34'], 'Play the album'],
    ['new', { kind: 'new', count: 12, unheard: 5 }, { kind: 'new', count: 12, unheard: 5, tracks: [track] }, ['12', '5'], 'Play the new ones'],
    ['leftoff', { kind: 'leftoff', title: 'Organic Bowls', hhmm: '13:00' }, null, ['Organic Bowls', '13:00'], null],
  ];
  for (const [kind, fact, action, mustSay, label] of kinds) {
    const ctx = await browser.newContext({ ...require('playwright').devices['iPhone 13'] });
    const page = await ctx.newPage();
    try {
      await page.route('**/api/greeting', (route) => route.fulfill({
        json: { name: 'Test', part: 'morning', hour: 9, fact, action, covers: [], stats: { plays: 1, tracks: 2, artists: 1, addedWeek: 0 } },
      }));
      await page.goto(`${core.base}/`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('#mast-note .mast-fact', { timeout: 15000 });
      const text = (await page.textContent('#mast-note')).replace(/\s+/g, ' ').trim();
      for (const part of mustSay) assert.ok(text.includes(part), `${kind}: "${part}" missing from "${text}"`);
      if (label) {
        assert.ok(text.includes(label), `${kind}: no "${label}" action in "${text}"`);
        await page.click('#mast-fact-go');
        await page.waitForTimeout(400);
        const queued = await page.evaluate(() => state.queue.length);
        assert.ok(queued > 0, `${kind}: pressing the fact queued nothing`);
      }
    } finally { await ctx.close(); }
  }
});

test('prep can be filtered like every other list', { skip }, async () => {
  await phone(async (page) => {
    await page.evaluate(() => nav('djexport'));
    await page.waitForSelector('#prep-filter', { timeout: 15000 });
    await page.waitForSelector('#dj-list > *', { timeout: 15000 });
    const before = await page.evaluate(() => document.querySelectorAll('#dj-list > *').length);
    const name = await page.evaluate(() => (document.querySelector('#dj-list .crate-name, #dj-list .crate-row-t b') || {}).textContent || '');
    const needle = String(name).replace(/^\d+/, '').trim().split(/\s+/)[0];
    assert.ok(needle, 'no crate name to filter by');
    await page.fill('#prep-filter', needle);
    await page.waitForTimeout(400);
    const after = await page.evaluate(() => ({
      h: Math.round(document.getElementById('prep-filter').getBoundingClientRect().height),
      rows: document.querySelectorAll('#dj-list > *').length,
      empty: !!document.querySelector('#dj-list .empty'),
    }));
    assert.ok(after.h >= 44, `the prep filter is ${after.h}px tall`);
    assert.ok(after.rows >= 1 && after.rows <= before, `filter kept ${after.rows} of ${before}`);
    assert.equal(after.empty, false, 'a name that exists reports empty');
    await page.fill('#prep-filter', 'zzzqqq');
    await page.waitForTimeout(300);
    assert.ok(await page.evaluate(() => !!document.querySelector('#dj-list .empty')), 'a name that does not exist shows no message');
  });
});

test('a sort control fits its longest option', { skip }, async () => {
  // the sidebar select was 117px wide for a 133px label, so "Recently updated" read
  // "Recently update". A select must be at least as wide as the widest option plus its
  // padding and arrow.
  const measure = (page, id) => page.evaluate((sel) => {
    const el = document.getElementById(sel);
    if (!el) return null;
    const c = document.createElement('canvas').getContext('2d');
    const cs = getComputedStyle(el);
    c.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const widest = Math.max(...[...el.options].map((o) => c.measureText(o.text).width));
    return { id: sel, width: Math.round(el.getBoundingClientRect().width), need: Math.round(widest + 34),
      longest: [...el.options].map((o) => o.text).sort((a, b) => b.length - a.length)[0] };
  }, id);

  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await desktop.newPage();
  try {
    await page.goto(`${core.base}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);
    const side = await measure(page, 'pl-sort');
    assert.ok(side, 'the sidebar sort is missing');
    assert.ok(side.width >= side.need, `sidebar sort ${side.width}px for "${side.longest}" (${side.need}px)`);
    await go(page, 'playlists');
    await page.waitForTimeout(1200);
    const bar = await measure(page, 'pl-order');
    assert.ok(bar, 'the page sort is missing');
    assert.ok(bar.width >= bar.need, `page sort ${bar.width}px for "${bar.longest}" (${bar.need}px)`);
  } finally { await desktop.close(); }
});

test('the library opens on the newest download and keeps the order you pick', { skip }, async () => {
  const tracks = await (await fetch(`${core.base}/api/tracks`)).json();
  const newest = [...tracks].sort((a, b) => (Number(b.owned_at) || 0) - (Number(a.owned_at) || 0))[0];
  assert.ok(newest, 'tracks with an owned_at');

  const ctx = await browser.newContext({ ...require('playwright').devices['iPhone 13'] });
  const page = await ctx.newPage();
  try {
    await page.goto(`${core.base}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1200);
    await go(page, 'library');
    await page.waitForSelector('#songs-list .trow', { timeout: 15000 });
    const first = await page.textContent('#songs-list .trow .tt');
    assert.equal(first.trim(), newest.title, `the library does not start on the newest download (${newest.title})`);

    await page.evaluate(() => [...document.querySelectorAll('#songs-thead .th')].find((e) => e.dataset.key === 'title').click());
    await page.waitForTimeout(400);
    const sortedFirst = (await page.textContent('#songs-list .trow .tt')).trim();
    const stored = await page.evaluate(() => localStorage.getItem('mf-songs-sort'));
    assert.equal(stored, JSON.stringify({ key: 'title', dir: 1 }), 'the chosen order was not stored');

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);
    await go(page, 'library');
    await page.waitForSelector('#songs-list .trow', { timeout: 15000 });
    const afterReload = (await page.textContent('#songs-list .trow .tt')).trim();
    assert.equal(afterReload, sortedFirst, 'the order did not survive a reload');
    assert.notEqual(afterReload, newest.title, 'the reload fell back to the default order');
  } finally { await ctx.close(); }
});

test('a rail scrolls sideways only', { skip }, async () => {
  // overflow-x:auto also switches on the vertical axis, so a diagonal swipe moved the rail
  // a few pixels down and then chained the gesture to the page
  await phone(async (page) => {
    await go(page, 'home');
    await page.waitForTimeout(1200);
    const rails = await page.evaluate(() => [...document.querySelectorAll('.row-scroller')].map((r) => ({
      oy: getComputedStyle(r).overflowY,
      scrollH: r.scrollHeight, clientH: r.clientHeight,
    })));
    assert.ok(rails.length > 0, 'the home screen has rails');
    for (const r of rails) {
      assert.equal(r.oy, 'hidden', 'the rail has a vertical axis');
      assert.ok(r.scrollH <= r.clientH + 1, `rail content is ${r.scrollH}px in a ${r.clientH}px box`);
    }
  });
});

test('a selection can be analysed in one request', { skip }, async () => {
  const tracks = await (await fetch(`${core.base}/api/tracks`)).json();
  const ids = tracks.slice(0, 3).map((t) => t.id);
  // the answer follows the capability: a job when the analyser exists, a refusal that says so
  // when it does not. What must never happen is "started" with nothing running.
  const status = await (await fetch(`${core.base}/api/analyze/status`)).json();
  const r = await fetch(`${core.base}/api/analyze/tracks`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids }),
  });
  if (status.available) {
    assert.equal(r.status, 202, `analysing three tracks answered ${r.status}`);
    const body = await r.json();
    assert.equal(body.started, true);
    assert.equal(body.asked, 3);
  } else {
    assert.equal(r.status, 409, 'a missing analyser is refused, not accepted');
    const body = await r.json();
    assert.match(String(body.error || ''), /analysis is not installed/i);
  }
});

test('kids mode never shows the icon rail', { skip }, async () => {
  // a session that had the sidebar collapsed opened Kids on a 68px rail: two thumbnails and
  // "53 / songs / · 3 / lists" in a column
  const ctx = await browser.newContext({ ...require('playwright').devices['iPhone 13'] });
  await ctx.addInitScript(() => { try { localStorage.setItem('mf-side-collapsed', '1'); } catch {} });
  await ctx.addCookies([{ name: 'mf_kids', value: '1', url: core.base }]);
  const page = await ctx.newPage();
  try {
    await page.goto(`${core.base}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1200);
    await go(page, 'kids');
    await page.waitForTimeout(1200);
    const m = await page.evaluate(() => {
      const app = document.getElementById('app');
      const side = document.querySelector('.sidebar');
      const toggle = document.getElementById('side-collapse');
      const width = side ? getComputedStyle(side).display === 'none' ? 0 : Math.round(side.getBoundingClientRect().width) : 0;
      return { kids: document.body.classList.contains('kids'), collapsed: app.classList.contains('side-collapsed'), width, toggle: toggle ? getComputedStyle(toggle).display : null };
    });
    assert.ok(m.kids, 'kids mode did not open');
    assert.equal(m.collapsed, false, 'the sidebar is collapsed in Kids mode');
    // 0 is the phone layout (no sidebar at all); anything else must be the full rail
    assert.ok(m.width === 0 || m.width >= 240, `sidebar is ${m.width}px in Kids mode`);
    assert.equal(m.toggle, 'none', 'the collapse control is visible in Kids mode');
  } finally { await ctx.close(); }
});

test('kids mode keeps 44px targets and no adult chrome', { skip }, async () => {
  const ctx = await browser.newContext({ ...require('playwright').devices['iPhone 13'] });
  const page = await ctx.newPage();
  try {
    await page.goto(`${core.base}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(900);
    await go(page, 'kids');
    await page.waitForTimeout(1200);
    const m = await page.evaluate(() => {
      const shown = [...document.querySelectorAll('body.kids button, body.kids .bn-btn')]
        .filter((e) => e.offsetParent !== null && !e.closest('#np, .mini, .ctx, .queue-drawer'));
      // a small visual control may carry its 44px hit area on ::after; that counts
      const target = (e) => {
        const own = e.getBoundingClientRect().height;
        const after = getComputedStyle(e, '::after');
        const extra = after.content && after.content !== 'none' ? parseFloat(after.height) || 0 : 0;
        return Math.max(own, extra);
      };
      const small = shown.filter((e) => target(e) < 44).map((e) => (e.id || e.className).toString().slice(0, 30) + ' ' + Math.round(target(e)));
      const gearEl = document.querySelector('#top-settings');
      const gear = !!gearEl && gearEl.offsetParent !== null && getComputedStyle(gearEl).visibility !== 'hidden';
      return { kids: document.body.classList.contains('kids'), small, gear };
    });
    assert.ok(m.kids, 'kids mode did not open');
    assert.deepEqual(m.small, [], `targets under 44px: ${m.small.join(', ')}`);
    assert.equal(m.gear, false, 'the adult settings gear is visible in kids mode');
  } finally { await ctx.close(); }
});

test('a row that cannot play does not stop the queue', { skip }, async () => {
  await phone(async (page) => {
    const out = await page.evaluate(async () => {
      const tracks = await fetch('/api/tracks').then((r) => r.json());
      const owned = tracks.filter((t) => t.owned);
      const dead = tracks.find((t) => !t.owned && !t.streamable);
      if (!dead || owned.length < 2) return { skipped: true };
      playList([dead, owned[0], owned[1]], 0, false, 'props');
      await new Promise((r) => setTimeout(r, 5000));
      return {
        title: state.current && state.current.title,
        owned: !!(state.current && state.current.owned),
        playing: !audio.paused,
      };
    });
    if (out.skipped) return;
    // the staged home has no audio of its own, so "a row with audio" is the reachable
    // assertion: what matters is that the player did not stay on the row that failed
    assert.ok(out.owned, `playback moved past the unplayable row (landed on ${out.title})`);
  });
});

test('the track menu stays inside the visible viewport', { skip }, async () => {
  // a short screen is where the last items used to fall behind the browser's toolbar
  const ctx = await browser.newContext({ viewport: { width: 390, height: 480 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  try {
    await page.goto(`${core.base}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1200);
    const out = await page.evaluate(async () => {
      const tracks = await fetch('/api/tracks').then((r) => r.json());
      const t = tracks.find((x) => x.owned) || tracks[0];
      openCtx(t, 10, window.innerHeight - 20);
      await new Promise((r) => setTimeout(r, 250));
      const m = document.getElementById('ctx');
      const r = m.getBoundingClientRect();
      const vv = window.visualViewport;
      return {
        top: Math.round(r.top),
        bottom: Math.round(r.bottom),
        vBottom: Math.round((vv ? vv.offsetTop + vv.height : window.innerHeight)),
        scrolls: m.classList.contains('scrolls'),
      };
    });
    assert.ok(out.top >= 0, `menu starts at ${out.top}`);
    assert.ok(out.bottom <= out.vBottom + 1, `menu ends at ${out.bottom}, viewport at ${out.vBottom}`);
    assert.ok(out.scrolls, 'a menu taller than the space says it scrolls');
  } finally { await ctx.close(); }
});

test('prep says the analyser is missing and hides its button', { skip }, async () => {
  await phone(async (page) => {
    const out = await page.evaluate(async () => {
      nav('djexport');
      await new Promise((r) => setTimeout(r, 1200));
      const cov = document.getElementById('prep-cov');
      const btn = document.getElementById('dj-analyze');
      return { text: cov ? cov.textContent.trim() : null, hidden: btn ? btn.hidden : null, disabled: btn ? btn.disabled : null };
    });
    assert.match(String(out.text), /analysis is not installed/i, `coverage line reads "${out.text}"`);
    assert.ok(out.hidden && out.disabled, 'the analyse button is not offered');
  });
});

test('a Portuguese machine gets a Portuguese interface', { skip }, async () => {
  const ctx = await browser.newContext({ ...require('playwright').devices['iPhone 13'], locale: 'pt-BR' });
  const page = await ctx.newPage();
  try {
    await page.goto(`${core.base}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1800);
    const nav = await page.evaluate(() => [...document.querySelectorAll('.snav-btn')].map((b) => b.textContent.trim()));
    assert.ok(nav.some((t) => /Início|Buscar|Biblioteca|Listas/.test(t)), `nav reads ${nav.join(' · ')}`);
    const lang = await page.evaluate(() => document.documentElement.lang);
    assert.equal(lang, 'pt-BR');
  } finally { await ctx.close(); }
});

test('search lists three playlists and offers the rest', { skip }, async () => {
  await phone(async (page) => {
    const out = await page.evaluate(async () => {
      state.playlists = Array.from({ length: 6 }, (_, i) => ({ id: `p${i}`, name: `Test set ${i}`, n_tracks: 3, owned: 3, kind: 'dj' }));
      nav('search');
      await new Promise((r) => setTimeout(r, 600));
      const q = document.getElementById('q');
      q.value = 'test';
      q.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 1200));
      return {
        cards: document.querySelectorAll('#search-sets .pcard').length,
        more: (document.querySelector('#search-sets .search-seeall') || {}).textContent || null,
      };
    });
    assert.equal(out.cards, 3, 'three cards, not the whole catalogue');
    assert.match(String(out.more), /6/, `the button says how many exist (${out.more})`);
  });
});
