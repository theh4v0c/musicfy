/* Shared harness for tests that need a running core: they never touch the live library.
 *
 * A copy of a real database (or an empty one) in a temp home, the core on a random port,
 * torn down at the end. MUSICFY_HOME is what the core reads, so nothing here can reach
 * /opt/musicfy even by accident. */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function freePort() {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}

/** Copy a database into a temp home. VACUUM INTO reads a live file without locking it. */
export function stageHome(sourceDb) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'mfprops-'));
  for (const d of ['data', 'owned', 'cache', 'logs', 'backups']) fs.mkdirSync(path.join(home, d), { recursive: true });
  const dbPath = path.join(home, 'data', 'musicfy.db');
  if (sourceDb && fs.existsSync(sourceDb)) {
    const src = new DatabaseSync(sourceDb, { readOnly: true });
    src.exec(`VACUUM INTO '${dbPath.replace(/'/g, "''")}'`);
    src.close();
  }
  // settings live in data/settings.json, not in the database: a copy of the DB alone puts
  // a fresh install in front of the person (onboarding, default folders). A test instance
  // starts past the wizard.
  const settings = path.join(home, 'data', 'settings.json');
  if (!fs.existsSync(settings)) fs.writeFileSync(settings, JSON.stringify({ onboarding_done: true, onboarding_step: 99 }));
  return { home, dbPath };
}

export async function startCore(home, port) {
  const child = spawn(process.execPath, [path.join(ROOT, 'core', 'core.js')], {
    env: { ...process.env, MUSICFY_HOME: home, MUSICFY_PORT: String(port), MUSICFY_BIND: '127.0.0.1', MUSICFY_TOKEN: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', (c) => { log += c; });
  child.stderr.on('data', (c) => { log += c; });
  const end = Date.now() + 25000;
  while (Date.now() < end) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/api/stats`);
      if (r.ok) return { child, base: `http://127.0.0.1:${port}`, log: () => log };
    } catch { /* booting */ }
    await sleep(60);
  }
  child.kill('SIGKILL');
  throw new Error(`core did not start:\n${log.slice(0, 3000)}`);
}

export async function stopCore(child, home) {
  try { child.kill('SIGTERM'); } catch { /* gone */ }
  await sleep(250);
  try { fs.rmSync(home, { recursive: true, force: true }); } catch { /* best effort */ }
}

export const get = async (base, p, opts) => {
  const r = await fetch(base + p, opts);
  const type = r.headers.get('content-type') || '';
  const body = type.includes('application/json') ? await r.json() : await r.text();
  return { status: r.status, body, headers: r.headers };
};
