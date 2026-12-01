'use strict';
/* Move an installed checkout to the published branch.
 *
 * `git pull --ff-only` was the wrong tool for an installation:
 *   - install.sh clones with --depth 1, so the local history is a graft
 *   - a checkout from before a rewritten history has no common ancestor
 *   - an older installer left a detached HEAD
 * All three make a fast-forward impossible, which is not the owner's problem to solve.
 * Fetch the branch and move the pointer to it, which is what install.sh does.
 *
 * A tracked local edit is the owner's: it stops the update instead of being discarded.
 * Untracked files (a .DS_Store, a note) are left alone.
 */
const { execFile } = require('node:child_process');

function git(appRoot, args, timeout = 120000) {
  return new Promise((resolve, reject) => {
    execFile('git', ['-C', appRoot, ...args], { timeout }, (err, stdout, stderr) => {
      if (!err) return resolve(String(stdout || ''));
      // the reason is on stderr; the message alone is just "Command failed"
      const detail = String(stderr || err.stderr || '').trim().split('\n').filter(Boolean).slice(-3).join(' ');
      if (detail && !String(err.message || '').includes(detail)) err.message = `${err.message}: ${detail}`;
      reject(err);
    });
  });
}

async function gitUpdate(appRoot, branch = 'main') {
  const target = branch || 'main';
  let dirty = '';
  try { dirty = String(await git(appRoot, ['status', '--porcelain', '--untracked-files=no'], 10000)).trim(); } catch {}
  if (dirty) {
    const files = dirty.split('\n').slice(0, 5).map((l) => l.trim().split(/\s+/).pop()).join(', ');
    throw new Error(`the app folder has local changes (${files}); commit or discard them, then update again`);
  }
  // --force: a release tag can be moved (a re-tagged build), and without this the fetch
  // refuses with "would clobber existing tag" and the whole update stops for a reason that
  // has nothing to do with the code being installed
  await git(appRoot, ['fetch', '--depth', '1', '--force', '--tags', 'origin', target], 60000);
  // Keep the pre-update HEAD reachable. checkout -B moves the pointer, and a commit the
  // owner made in this folder would otherwise become unreachable and get garbage collected.
  const before = (await git(appRoot, ['rev-parse', 'HEAD'], 5000)).trim();
  const targetHead = (await git(appRoot, ['rev-parse', 'FETCH_HEAD'], 5000)).trim();
  let backup = null;
  if (before && targetHead && before !== targetHead) {
    backup = `refs/musicfy/update-${new Date().toISOString().replace(/[^0-9]/g, '').slice(0, 14)}`;
    try { await git(appRoot, ['update-ref', backup, before], 5000); } catch { backup = null; }
  }
  // -B is the same from a branch, a detached HEAD, a shallow root or a rewritten history
  await git(appRoot, ['checkout', '-q', '-B', target, 'FETCH_HEAD'], 20000);
  try { await git(appRoot, ['branch', '--set-upstream-to', `origin/${target}`, target], 5000); } catch {}
  const head = (await git(appRoot, ['rev-parse', '--short', 'HEAD'], 5000)).trim();
  return { mode: 'fetch and move the branch', branch: target, head, backup,
    output: `fetched origin/${target}, now on ${target} at ${head}${backup ? `; previous HEAD kept at ${backup}` : ''}` };
}

module.exports = { gitUpdate };
