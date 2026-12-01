#!/usr/bin/env node
/* Bench the paths a person waits for, in a browser.
 *
 *   BASE=http://127.0.0.1:8799 node bin/bench-ui.mjs
 *
 * Measures, on an iPhone-shaped viewport:
 *   home      cold load → the rotation rail has a card
 *   library   click Library → the first track row exists
 *   search    click Search → type "love" → the first result exists
 *   playlists click Playlists → the first card exists
 * and reports the transfer size of /api/tracks, which is what every library view pays. */
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { console.error('bench-ui: playwright not found (NODE_PATH)'); process.exit(2); }

const BASE = process.env.BASE || 'http://192.168.1.124:8710';
const ROUNDS = Number(process.env.ROUNDS || 3);

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...require('playwright').devices['iPhone 13'] });
  const page = await ctx.newPage();
  let trackBytes = 0;
  page.on('response', async (r) => {
    if (r.url().includes('/api/tracks')) {
      try { trackBytes = (await r.body()).length; } catch { /* body gone */ }
    }
  });

  const times = { home: [], library: [], search: [], playlists: [] };
  for (let i = 0; i < ROUNDS; i += 1) {
    const t0 = Date.now();
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#rotation-slot .tcard, #rotation-slot .pcard, .rotation-slot .tcard', { timeout: 20000 }).catch(() => {});
    times.home.push(Date.now() - t0);

    const tap = async (label) => {
      await page.evaluate((l) => {
        const el = [...document.querySelectorAll('.bottomnav button, .snav-btn')].find((e) => e.textContent.trim().toLowerCase() === l);
        if (el) el.click();
      }, label);
    };

    let t = Date.now();
    await tap('library');
    await page.waitForSelector('#songs-list .trow', { timeout: 20000 });
    times.library.push(Date.now() - t);

    t = Date.now();
    await tap('search');
    await page.waitForSelector('#q', { timeout: 20000 });
    await page.fill('#q', 'love');
    await page.waitForSelector('#qres .trow, #qres .tcard', { timeout: 20000 });
    times.search.push(Date.now() - t);

    t = Date.now();
    await tap('playlists');
    await page.waitForSelector('#lib-grid > *', { timeout: 20000 });
    times.playlists.push(Date.now() - t);
  }

  const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  console.log(`base ${BASE}`);
  for (const k of Object.keys(times)) console.log(`${k.padEnd(10)} median ${String(med(times[k])).padStart(6)} ms   ${times[k].map((v) => `${v}`).join(' / ')}`);
  console.log(`/api/tracks body: ${(trackBytes / 1024).toFixed(0)} KB`);
  await browser.close();
})();
