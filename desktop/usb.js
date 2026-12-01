/* Adding a set to a drive MUSICFY already wrote.
 *
 * The drive carries MUSICFY-SETS.json: the playlist ids that built its database, in order,
 * and the relative path of every track it wrote. An update sends that manifest plus the new
 * set; the server rebuilds one export.pdb and copies only the audio the drive does not
 * already have at the path the new database will use. A renamed set or track therefore
 * travels again instead of leaving the database pointing at a file that is not there.
 *
 * The database is the one file that can make a drive unreadable, so it is copied aside
 * before the archive is opened and restored if anything fails. After extraction every path
 * in the new manifest is checked on disk before the result is called good.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const https = require('node:https');
const { execFile } = require('node:child_process');

const MANIFEST = 'MUSICFY-SETS.json';
const PDB = path.join('PIONEER', 'rekordbox', 'export.pdb');

/* A drive rekordbox once managed still carries its own database files. Leaving them next to
 * ours is what rekordbox reads as a corrupt playlist: exportExt.pdb (Device Library Plus),
 * the encrypted exportLibrary.db and the two sync ledgers. They are moved aside, not
 * deleted, so nothing is lost. */
const FOREIGN = [
  path.join('PIONEER', 'rekordbox', 'exportExt.pdb'),
  path.join('PIONEER', 'rekordbox', 'exportLibrary.db'),
  path.join('PIONEER', 'rekordbox', 'exportLibrary.db-shm'),
  path.join('PIONEER', 'rekordbox', 'exportLibrary.db-wal'),
  path.join('PIONEER', 'rekordbox', 'playlists3.sync'),
  path.join('PIONEER', 'rekordbox', 'playlists3Plus.sync'),
];

const readJson = (file) => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
};

function quarantine(stickDir, stamp) {
  for (const rel of FOREIGN) {
    const from = path.join(stickDir, rel);
    if (!fs.existsSync(from)) continue;
    try { fs.renameSync(from, `${from}.bak-${stamp}`); } catch { /* locked */ }
  }
}

const freeBytes = (dir) => {
  try { const s = fs.statfsSync(dir); return s.bavail * s.bsize; } catch { return Infinity; }
};

function download(url, dest, { onProgress, cookie, body, method = 'GET' } = {}) {
  return new Promise((resolve, reject) => {
    const mod = url.startsWith('https:') ? https : http;
    const headers = {};
    if (cookie) headers.cookie = cookie;
    if (body) {
      headers['content-type'] = 'application/json';
      headers['content-length'] = Buffer.byteLength(body);
    }
    const req = mod.request(url, { method, timeout: 60 * 60 * 1000, headers }, (res) => {
      if (res.statusCode !== 200) {
        let text = '';
        res.on('data', (c) => { text += c; });
        res.on('end', () => {
          let message = `HTTP ${res.statusCode}`;
          try { message = JSON.parse(text).error || message; } catch { /* not json */ }
          reject(Object.assign(new Error(message), { code: 'http', status: res.statusCode }));
        });
        return;
      }
      const total = Number(res.headers['content-length']) || 0;
      let got = 0;
      let last = 0;
      if (onProgress) {
        // a chunk is 64 KB: reporting each one is 20 000 IPC messages on a 5 GB write
        res.on('data', (chunk) => {
          got += chunk.length;
          const now = Date.now();
          if (now - last < 100) return;
          last = now;
          onProgress({ phase: 'download', pct: total ? Math.min(1, got / total) : 0, got, total });
        });
      }
      const out = fs.createWriteStream(dest);
      res.pipe(out);
      out.on('finish', () => out.close(() => resolve(dest)));
      out.on('error', reject);
    });
    req.on('timeout', () => { req.destroy(); reject(Object.assign(new Error('timed out'), { code: 'http' })); });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

/* An archive is a list of paths, and a path that escapes the drive is an attack, not a
 * typo. Refuse before extracting anything. */
const listZip = (zip) => new Promise((resolve, reject) => {
  execFile('/usr/bin/unzip', ['-Z1', zip], { timeout: 60000, maxBuffer: 8 * 1024 * 1024 },
    (err, stdout) => (err ? reject(Object.assign(new Error('could not read the archive'), { code: 'unzip' })) : resolve(String(stdout).split('\n').filter(Boolean))));
});

async function safeEntries(zip) {
  const names = await listZip(zip);
  for (const name of names) {
    if (name.startsWith('/') || name.startsWith('\\')) throw Object.assign(new Error('the archive has an absolute path'), { code: 'unzip' });
    if (name.split('/').includes('..')) throw Object.assign(new Error('the archive has a path outside the drive'), { code: 'unzip' });
  }
  return names;
}

const unzip = (zip, dir) => new Promise((resolve, reject) => {
  execFile('/usr/bin/unzip', ['-o', '-q', zip, '-d', dir], { timeout: 60 * 60 * 1000 },
    (err, stdout, stderr) => {
      if (err) reject(Object.assign(new Error(String(stderr || err.message).slice(0, 300)), { code: 'unzip' }));
      else resolve();
    });
});

/* Every path the database will reference has to exist on the drive. */
function missingFiles(stickDir, manifest) {
  const files = manifest && manifest.files ? manifest.files : null;
  if (!files) return [];
  const out = [];
  for (const rel of Object.values(files)) {
    if (!fs.existsSync(path.join(stickDir, String(rel)))) out.push(rel);
  }
  return out;
}

/* Returns { ok, sets } or { ok: false, code, message }. */
async function addSet({ base, stickDir, playlistId, cookie, onProgress }) {
  const manifest = readJson(path.join(stickDir, MANIFEST));
  if (!manifest || !Array.isArray(manifest.ids) || !manifest.ids.length) {
    return { ok: false, code: 'not-musicfy', message: 'this drive has no MUSICFY library yet' };
  }
  if (manifest.ids.includes(playlistId)) {
    return { ok: false, code: 'already', message: 'this set is already on the drive' };
  }
  if (!manifest.files || typeof manifest.files !== 'object') {
    // written before the manifest carried paths: we cannot tell whether a file moved, so
    // the honest answer is a full rewrite rather than a database pointing at nothing
    return { ok: false, code: 'old-drive', message: 'this drive was written by an older version' };
  }
  const tmp = path.join(os.tmpdir(), `musicfy-usb-${Date.now()}.zip`);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const pdb = path.join(stickDir, PDB);
  const backup = fs.existsSync(pdb) ? `${pdb}.bak-${stamp}` : null;
  try {
    const body = JSON.stringify({ add: playlistId, manifest: { ids: manifest.ids, files: manifest.files } });
    await download(`${base}/api/export/usb.zip`, tmp, { onProgress, cookie, body, method: 'POST' });
    const size = fs.statSync(tmp).size;
    if (size < 1024) return { ok: false, code: 'empty', message: 'the export came back empty' };
    if (freeBytes(stickDir) < size * 1.05) {
      return { ok: false, code: 'space', message: 'not enough space on the drive' };
    }
    if (backup) fs.copyFileSync(pdb, backup);
    quarantine(stickDir, stamp);
    await safeEntries(tmp);
    if (onProgress) onProgress({ phase: 'extract', pct: 0 });
    try {
      await unzip(tmp, stickDir);
    } catch (e) {
      if (backup) { try { fs.copyFileSync(backup, pdb); } catch { /* nothing more to do */ } }
      throw e;
    }
  } catch (e) {
    return { ok: false, code: e.code || 'failed', message: String(e.message || e) };
  } finally {
    try { fs.unlinkSync(tmp); } catch { /* gone */ }
  }
  const after = readJson(path.join(stickDir, MANIFEST));
  if (!after || !Array.isArray(after.ids) || !after.ids.includes(playlistId)) {
    return { ok: false, code: 'verify', message: 'the drive did not take the update' };
  }
  const missing = missingFiles(stickDir, after);
  if (missing.length) {
    if (backup) { try { fs.copyFileSync(backup, pdb); } catch { /* nothing more */ } }
    return {
      ok: false, code: 'verify',
      message: `${missing.length} file${missing.length === 1 ? '' : 's'} the database expects are not on the drive`,
    };
  }
  return { ok: true, sets: after.ids.length, names: (after.sets || []).map((s) => s.name) };
}

/* The first write to a drive. Not a zip the user has to extract: Archive Utility wraps an
 * archive in a folder named after it, so the tree lands one level too deep and the player
 * sees no library. The app downloads to a temp file and extracts it into the drive root. */
async function writeLibrary({ base, stickDir, ids = [], cookie, onProgress }) {
  const tmp = path.join(os.tmpdir(), `musicfy-usb-full-${Date.now()}.zip`);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const pdb = path.join(stickDir, PDB);
  const backup = fs.existsSync(pdb) ? `${pdb}.bak-${stamp}` : null;
  try {
    const q = ids.length ? `?ids=${encodeURIComponent(ids.join(','))}` : '';
    await download(`${base}/api/export/usb.zip${q}`, tmp, { onProgress, cookie });
    const size = fs.statSync(tmp).size;
    if (size < 1024) return { ok: false, code: 'empty', message: 'the export came back empty' };
    if (freeBytes(stickDir) < size * 1.05) {
      return { ok: false, code: 'space', message: 'not enough space on the drive' };
    }
    if (backup) fs.copyFileSync(pdb, backup);
    quarantine(stickDir, stamp);
    await safeEntries(tmp);
    if (onProgress) onProgress({ phase: 'extract', pct: 0 });
    try {
      await unzip(tmp, stickDir);
    } catch (e) {
      if (backup) { try { fs.copyFileSync(backup, pdb); } catch { /* nothing more */ } }
      throw e;
    }
  } catch (e) {
    return { ok: false, code: e.code || 'failed', message: String(e.message || e) };
  } finally {
    try { fs.unlinkSync(tmp); } catch { /* gone */ }
  }
  const after = readJson(path.join(stickDir, MANIFEST));
  if (!after || !Array.isArray(after.ids)) {
    return { ok: false, code: 'verify', message: 'the drive did not take the library' };
  }
  const missing = missingFiles(stickDir, after);
  if (missing.length) {
    if (backup) { try { fs.copyFileSync(backup, pdb); } catch { /* nothing more */ } }
    return {
      ok: false, code: 'verify',
      message: `${missing.length} file${missing.length === 1 ? '' : 's'} the database expects are not on the drive`,
    };
  }
  return { ok: true, sets: after.ids.length, names: (after.sets || []).map((s) => s.name) };
}

module.exports = { addSet, writeLibrary };
