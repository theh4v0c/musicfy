/* Adding a set to a drive MUSICFY already wrote.
 *
 * The drive carries MUSICFY-SETS.json: the playlist ids that built its database, in order.
 * An update asks the server for that list plus the new set, and the server returns one
 * rebuilt export.pdb with only the new audio: the rest is already on the drive at paths
 * that do not change, and every track keeps its analysis.
 *
 * The database is the one file that can make a drive unreadable, so it is copied aside
 * before the archive is extracted, and the manifest is read back afterwards to prove the
 * set landed.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const https = require('node:https');
const { execFile } = require('node:child_process');

const MANIFEST = 'MUSICFY-SETS.json';
const PDB = path.join('PIONEER', 'rekordbox', 'export.pdb');

/* A drive that rekordbox once managed still carries its own database files. Leaving them
 * next to ours is what rekordbox reads as a corrupt playlist: exportExt.pdb (Device Library
 * Plus), the encrypted exportLibrary.db, and the two sync ledgers. They are moved aside, not
 * deleted, so nothing is lost. */
const FOREIGN = [
  path.join('PIONEER', 'rekordbox', 'exportExt.pdb'),
  path.join('PIONEER', 'rekordbox', 'exportLibrary.db'),
  path.join('PIONEER', 'rekordbox', 'exportLibrary.db-shm'),
  path.join('PIONEER', 'rekordbox', 'exportLibrary.db-wal'),
  path.join('PIONEER', 'rekordbox', 'playlists3.sync'),
  path.join('PIONEER', 'rekordbox', 'playlists3Plus.sync'),
];

function quarantine(stickDir, stamp) {
  const moved = [];
  for (const rel of FOREIGN) {
    const from = path.join(stickDir, rel);
    if (!fs.existsSync(from)) continue;
    try { fs.renameSync(from, `${from}.bak-${stamp}`); moved.push(rel); } catch { /* locked */ }
  }
  return moved;
}

const freeBytes = (dir) => {
  try { const s = fs.statfsSync(dir); return s.bavail * s.bsize; } catch { return Infinity; }
};

const readJson = (file) => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
};

function download(url, dest, onProgress) {
  return new Promise((resolve, reject) => {
    const mod = url.startsWith('https:') ? https : http;
    const req = mod.get(url, { timeout: 30 * 60 * 1000 }, (res) => {
      if (res.statusCode !== 200) {
        let body = '';
        res.on('data', (c) => { body += c; });
        res.on('end', () => {
          let message = `HTTP ${res.statusCode}`;
          try { message = JSON.parse(body).error || message; } catch { /* not json */ }
          reject(Object.assign(new Error(message), { code: 'http' }));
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
  });
}

const unzip = (zip, dir) => new Promise((resolve, reject) => {
  execFile('/usr/bin/unzip', ['-o', '-q', zip, '-d', dir], { timeout: 60 * 60 * 1000 },
    (err, stdout, stderr) => {
      if (err) reject(Object.assign(new Error(String(stderr || err.message).slice(0, 300)), { code: 'unzip' }));
      else resolve();
    });
});

/* Returns { ok, sets } or { ok: false, code, message }. */
async function addSet({ base, stickDir, playlistId, onProgress }) {
  const manifest = readJson(path.join(stickDir, MANIFEST));
  if (!manifest || !Array.isArray(manifest.ids) || !manifest.ids.length) {
    return { ok: false, code: 'not-musicfy', message: 'this drive has no MUSICFY library yet' };
  }
  if (manifest.ids.includes(playlistId)) {
    return { ok: false, code: 'already', message: 'this set is already on the drive' };
  }
  const url = `${base}/api/export/usb.zip?add=${encodeURIComponent(playlistId)}&have=${encodeURIComponent(manifest.ids.join(','))}`;
  const tmp = path.join(os.tmpdir(), `musicfy-usb-${Date.now()}.zip`);
  try {
    await download(url, tmp, onProgress);
    const size = fs.statSync(tmp).size;
    if (freeBytes(stickDir) < size * 1.05) {
      return { ok: false, code: 'space', message: 'not enough space on the drive' };
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const pdb = path.join(stickDir, PDB);
    const backup = fs.existsSync(pdb) ? `${pdb}.bak-${stamp}` : null;
    if (backup) fs.copyFileSync(pdb, backup);
    quarantine(stickDir, stamp);
    if (onProgress) onProgress({ phase: 'extract', pct: 0 });
    try {
      await unzip(tmp, stickDir);
    } catch (e) {
      // a half-written database is the one failure that leaves a drive unreadable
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
  return { ok: true, sets: after.ids.length, names: (after.sets || []).map((s) => s.name) };
}

/* The first write to a drive. Not a zip the user has to extract: Archive Utility wraps an
 * archive in a folder named after it, so the tree lands one level too deep and the player
 * sees no library. The app downloads to a temp file and extracts it into the drive root. */
async function writeLibrary({ base, stickDir, ids = [], onProgress }) {
  const tmp = path.join(os.tmpdir(), `musicfy-usb-full-${Date.now()}.zip`);
  try {
    const q = ids.length ? `?ids=${encodeURIComponent(ids.join(','))}` : '';
    await download(`${base}/api/export/usb.zip${q}`, tmp, onProgress);
    const size = fs.statSync(tmp).size;
    if (size < 1024) return { ok: false, code: 'empty', message: 'the export came back empty' };
    if (freeBytes(stickDir) < size * 1.05) {
      return { ok: false, code: 'space', message: 'not enough space on the drive' };
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const pdb = path.join(stickDir, PDB);
    const backup = fs.existsSync(pdb) ? `${pdb}.bak-${stamp}` : null;
    if (backup) fs.copyFileSync(pdb, backup);
    quarantine(stickDir, stamp);
    if (onProgress) onProgress({ phase: 'extract', pct: 0 });
    await unzip(tmp, stickDir);
  } catch (e) {
    return { ok: false, code: e.code || 'failed', message: String(e.message || e) };
  } finally {
    try { fs.unlinkSync(tmp); } catch { /* gone */ }
  }
  const after = readJson(path.join(stickDir, MANIFEST));
  if (!after || !Array.isArray(after.ids)) {
    return { ok: false, code: 'verify', message: 'the drive did not take the library' };
  }
  return { ok: true, sets: after.ids.length, names: (after.sets || []).map((s) => s.name) };
}

module.exports = { addSet, writeLibrary };
