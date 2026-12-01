#!/usr/bin/env node
/* Bench: boot and read paths against a copy of a real library, never the live one.
 *
 *   node bin/bench.mjs [path/to/musicfy.db] [--json]
 *
 * Boots the core on a random port with MUSICFY_HOME pointed at a temp directory that holds
 * the given database, waits for "listening", then times each read path. p50/p95 over 20
 * runs, plus the response size, because a 1 MB JSON body on a phone is also a cost. */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const jsonOut = args.includes('--json');
const dbArg = args.find((a) => !a.startsWith('-'));

const freePort = () => new Promise((resolve) => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(port, ms = 20000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/api/stats`);
      if (r.ok) return true;
    } catch { /* not yet */ }
    await sleep(50);
  }
  return false;
}

function pct(sorted, p) {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))];
}

async function main() {
  const src = dbArg || process.env.MUSICFY_BENCH_DB;
  if (!src || !fs.existsSync(src)) {
    console.error('bench: pass a database path (a copy, not the live one)');
    process.exit(2);
  }
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'mfbench-'));
  fs.mkdirSync(path.join(home, 'data'), { recursive: true });
  fs.mkdirSync(path.join(home, 'owned'), { recursive: true });
  fs.mkdirSync(path.join(home, 'cache'), { recursive: true });
  fs.mkdirSync(path.join(home, 'logs'), { recursive: true });
  fs.copyFileSync(src, path.join(home, 'data', 'musicfy.db'));

  const port = await freePort();
  const bootAt = process.hrtime.bigint();
  const child = spawn(process.execPath, [path.join(ROOT, 'core', 'core.js')], {
    env: { ...process.env, MUSICFY_HOME: home, MUSICFY_PORT: String(port), MUSICFY_BIND: '127.0.0.1', MUSICFY_TOKEN: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  child.stdout.on('data', (c) => { out += c; });
  child.stderr.on('data', (c) => { out += c; });

  const ok = await waitFor(port);
  const bootMs = Number(process.hrtime.bigint() - bootAt) / 1e6;
  if (!ok) {
    console.error(out.slice(0, 2000));
    child.kill('SIGKILL');
    process.exit(1);
  }

  const base = `http://127.0.0.1:${port}`;
  const paths = [
    '/api/stats',
    '/api/tracks',
    '/api/playlists',
    '/api/greeting',
    '/api/discover',
    '/api/recent',
    '/api/likes/full',
    '/api/search?q=love',
    '/api/recommend?limit=40&days=30',
    '/api/docs',
  ];
  // one real playlist and one real track, by id, so the detail paths are measured too
  try {
    const pls = await (await fetch(`${base}/api/playlists`)).json();
    if (pls.length) paths.push(`/api/playlists/${encodeURIComponent(pls[0].id)}`);
    const tr = await (await fetch(`${base}/api/tracks?limit=1`)).json();
    const first = (tr.tracks || tr)[0];
    if (first) { paths.push(`/api/stream/${first.id}`); paths.push(`/api/cover/${first.id}?s=300`); }
  } catch { /* optional */ }

  const results = [];
  for (const p of paths) {
    const times = [];
    let size = 0;
    let code = 0;
    for (let i = 0; i < 21; i += 1) {
      const t = process.hrtime.bigint();
      const r = await fetch(base + p, { headers: { 'accept-encoding': 'identity' } });
      const body = await r.arrayBuffer();
      const ms = Number(process.hrtime.bigint() - t) / 1e6;
      if (i === 0) { code = r.status; size = body.byteLength; continue; } // warm-up discarded
      times.push(ms);
      if (!size) size = body.byteLength;
    }
    times.sort((a, b) => a - b);
    results.push({ path: p, code, p50: +pct(times, 0.5).toFixed(2), p95: +pct(times, 0.95).toFixed(2), bytes: size });
  }

  child.kill('SIGTERM');
  await sleep(200);
  fs.rmSync(home, { recursive: true, force: true });

  const report = { bootMs: +bootMs.toFixed(0), results };
  if (jsonOut) { console.log(JSON.stringify(report, null, 1)); return; }
  console.log(`boot -> listening   ${report.bootMs} ms`);
  for (const r of results) {
    console.log(`${r.path.padEnd(38)} ${String(r.code).padEnd(4)} p50 ${String(r.p50).padStart(7)} ms  p95 ${String(r.p95).padStart(7)} ms  ${(r.bytes / 1024).toFixed(0)} KB`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
