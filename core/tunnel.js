'use strict';
/* "Access from anywhere" without asking anyone to learn a network.
 *
 * The app downloads Cloudflare's tunnel client once, runs it as a child, and gets a public
 * https address for this server. That address is what the pairing QR carries, so a phone on
 * any network scans it and is in. It is a quick tunnel: no account, no domain, and a new
 * address every time it starts, which is the honest trade for zero setup.
 *
 * The binary is pinned to one release and verified against a baked-in sha256 before it runs.
 */
const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
const crypto = require('node:crypto');
const { spawn, execFileSync } = require('node:child_process');

const VERSION = '2026.12.0';
const BASE = `https://github.com/cloudflare/cloudflared/releases/download/${VERSION}`;
const ASSETS = {
  'linux-x64': { file: 'cloudflared-linux-amd64', sha: '55a73f40dfac9bee4a3bde83d8e8ff9364ba35816c4921adca949dc4fb9ba3ef', ext: '' },
  'linux-arm64': { file: 'cloudflared-linux-arm64', sha: '113022beb797eb4bb1fa4a32f451aac7ea013dbfad1a55ee22b59c424bf2d373', ext: '' },
  'darwin-x64': { file: 'cloudflared-darwin-amd64.tgz', sha: '09d1bf18ac1659e14d008e4111be2e312b0227173ace39f96219c8e1fa3bf5a7', ext: '', tgz: true },
  'darwin-arm64': { file: 'cloudflared-darwin-arm64.tgz', sha: '898c3fbb9660b56c1badc03e9cb978e9c503c206dc9ce611126da681de726d60', ext: '', tgz: true },
  'win32-x64': { file: 'cloudflared-windows-amd64.exe', sha: 'd0e5ea55d46d0d28e5b55029f5a960b08751594634eb75e43652aeeb0082bcba', ext: '.exe' },
};

function asset(platform = process.platform, arch = process.arch) {
  return ASSETS[`${platform}-${arch}`] || null;
}

/* cloudflared prints the address on stderr among the rest of its log. */
function parseUrl(text) {
  const m = String(text || '').match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
  return m ? m[0] : null;
}

const sha256File = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

function download(url, dest, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 6) return reject(new Error('too many redirects'));
    https.get(url, { headers: { 'user-agent': 'MUSICFY/tunnel' }, timeout: 120000 }, (r) => {
      if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) {
        r.resume();
        return resolve(download(new URL(r.headers.location, url).toString(), dest, redirects + 1));
      }
      if (r.statusCode !== 200) { r.resume(); return reject(new Error(`download answered ${r.statusCode}`)); }
      const out = fs.createWriteStream(dest + '.part');
      r.pipe(out);
      out.on('finish', () => {
        try { fs.renameSync(dest + '.part', dest); } catch (e) { return reject(e); }
        resolve();
      });
      out.on('error', reject);
    }).on('timeout', () => reject(new Error('download timed out'))).on('error', reject);
  });
}

async function ensureBinary(home) {
  const a = asset();
  if (!a) throw new Error(`no tunnel client for ${process.platform}-${process.arch}`);
  const dir = path.join(home, 'bin');
  fs.mkdirSync(dir, { recursive: true });
  const bin = path.join(dir, 'cloudflared' + a.ext);
  if (fs.existsSync(bin) && sha256File(bin) === a.sha) return bin;

  const tmp = bin + '.download';
  try { fs.rmSync(tmp, { force: true }); } catch {}
  await download(`${BASE}/${a.file}`, tmp);
  if (a.tgz) {
    const out = path.join(dir, 'cloudflared-unpack');
    fs.rmSync(out, { recursive: true, force: true });
    fs.mkdirSync(out, { recursive: true });
    execFileSync('tar', ['-xzf', tmp, '-C', out]);
    fs.renameSync(path.join(out, 'cloudflared'), bin);
    fs.rmSync(tmp, { force: true });
    fs.rmSync(out, { recursive: true, force: true });
  } else {
    fs.renameSync(tmp, bin);
  }
  const got = sha256File(bin);
  if (got !== a.sha) {
    try { fs.rmSync(bin, { force: true }); } catch {}
    throw new Error('the tunnel client failed its checksum, so it was not run');
  }
  fs.chmodSync(bin, 0o755);
  return bin;
}

let state = { wanted: false, enabled: false, url: '', error: null, since: 0, proc: null };
const info = () => ({ enabled: state.enabled, url: state.url, error: state.error, since: state.since, version: VERSION });

function start({ port, home, token = '', onChange }) {
  state.wanted = true;
  state.error = null;
  return ensureBinary(home).then((bin) => new Promise((resolve, reject) => {
    /* A named tunnel needs only its token: the hostname and the ingress live in the Cloudflare
     * dashboard, so the address is stable and a device keeps its cookie across restarts. */
    const named = String(token || '').trim();
    if (named) {
      const child = spawn(bin, ['tunnel', '--no-autoupdate', 'run', '--token', named], { stdio: ['ignore', 'pipe', 'pipe'] });
      state.proc = child;
      // no address is printed in this mode; the caller supplies the public hostname
      const timer = setTimeout(() => { if (state.proc === child) resolve(info()); }, 8000);
      child.on('exit', (code) => {
        clearTimeout(timer);
        state.proc = null;
        state.enabled = false;
        state.error = `the tunnel exited (${code})`;
        state.wanted = false;
        onChange && onChange(info());
      });
      state.enabled = true;
      state.since = Date.now();
      return resolve(info());
    }
    /* A machine may already run a named tunnel for something else: /etc/cloudflared/config.yml
     * on the reference host routes ssh/portainer hostnames and ends in http_status:404. Starting
     * the client with only --url still loads that file, so the quick tunnel answered 404 for
     * every request. A private config makes this process independent of whatever else the host
     * has configured. */
    const conf = path.join(home, 'tunnel.yml');
    fs.writeFileSync(conf, `url: http://127.0.0.1:${port}\nno-autoupdate: true\n`);
    const child = spawn(bin, ['--config', conf], { stdio: ['ignore', 'pipe', 'pipe'] });
    state.proc = child;
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill('SIGTERM'); } catch {}
      state.wanted = false;
      state.error = 'the tunnel did not answer in 45 seconds';
      reject(new Error(state.error));
    }, 45000);
    const onText = (buf) => {
      const url = parseUrl(buf.toString('utf8'));
      if (!url || settled) return;
      settled = true;
      clearTimeout(timer);
      state.url = url;
      state.enabled = true;
      state.since = Date.now();
      onChange && onChange(info());
      resolve(info());
    };
    child.stdout.on('data', onText);
    child.stderr.on('data', onText);
    child.on('exit', (code) => {
      state.proc = null;
      state.enabled = false;
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        state.wanted = false;
        state.error = `the tunnel exited (${code})`;
        return reject(new Error(state.error));
      }
      // a quick tunnel has no restart guarantee; stop claiming an address that is gone
      state.url = '';
      state.error = 'the tunnel stopped';
      state.wanted = false;
      onChange && onChange(info());
    });
  }));
}

function stop() {
  state.wanted = false;
  state.enabled = false;
  state.url = '';
  state.error = null;
  state.since = 0;
  const p = state.proc;
  state.proc = null;
  if (p) { try { p.kill('SIGTERM'); } catch {} }
  return info();
}

module.exports = { start, stop, info, parseUrl, asset, ensureBinary, VERSION };
