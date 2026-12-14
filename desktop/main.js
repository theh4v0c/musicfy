'use strict';
/* MUSICFY desktop shell.
 *
 * The window is a BrowserWindow. The engine is the same core/core.js the server runs,
 * spawned as a child Node process with a data root of its own, so a friend who has never
 * opened a terminal gets a working library: no service file, no Python, no PATH.
 *
 * What lives where:
 *   ~/Library/Application Support/MUSICFY   database, covers, logs, the yt-dlp wrapper
 *   ~/Music/MUSICFY                         downloads and anything the app writes
 *   <their own folders>                     scanned in place, never copied
 */
const { app, BrowserWindow, Menu, dialog, ipcMain, shell, Notification, powerSaveBlocker, session, screen } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const dns = require('node:dns');
const path = require('node:path');
const usb = require('./usb');
const os = require('node:os');

const APP_ROOT = path.resolve(__dirname, '..');
const CORE = path.join(APP_ROOT, 'core', 'core.js');
const HOME = path.join(app.getPath('appData'), 'MUSICFY');
const DATA = path.join(HOME, 'data');
const MUSIC = path.join(os.homedir(), 'Music', 'MUSICFY');
const LOGS = path.join(HOME, 'logs');
const LOG = path.join(LOGS, 'desktop.log');

/* A window that never appears is indistinguishable from an app that never started. Each step
 * of the boot says so in the log, so "it did not even open" has an answer in a file. */
function uiLog(step) {
  try { fs.appendFileSync(LOG, `[ui] ${new Date().toISOString()} ${step}\n`); } catch {}
}
const CONFIG = path.join(HOME, 'desktop.json');
const BIN = app.isPackaged
  ? path.join(process.resourcesPath, 'bin')
  : path.join(APP_ROOT, 'desktop', 'vendor', 'bin');
const PT = String(app.getLocale() || '').toLowerCase().startsWith('pt');
const VERSION = (() => {
  try { return JSON.parse(fs.readFileSync(path.join(APP_ROOT, 'package.json'), 'utf8')).version || '0.0.0'; }
  catch { return '0.0.0'; }
})();

app.setName('MUSICFY');
app.setPath('userData', path.join(HOME, 'electron'));
if (!app.isPackaged && process.env.MUSICFY_DEVTOOLS_PORT) {
  app.commandLine.appendSwitch('remote-debugging-port', String(process.env.MUSICFY_DEVTOOLS_PORT));
}

if (!app.requestSingleInstanceLock()) {
  // another instance owns the lock. If that one started in a session nobody can see (an SSH
  // session, a service), the person clicking the icon gets nothing at all: say what happened.
  uiLog('another instance holds the lock; exiting');
  try {
    dialog.showErrorBox('MUSICFY', say(
      'O MUSICFY já está aberto.\n\nSe você não vê a janela, feche o processo no Gerenciador de Tarefas e abra de novo.',
      'MUSICFY is already running.\n\nIf you cannot see its window, end the process in Task Manager and open it again.',
    ));
  } catch {}
  app.quit();
} else {
  // boot() writes `base` when a remote library is configured, and `let base` is declared
  // below: at this point it is still in its dead zone, so client mode threw
  // "Cannot access 'base' before initialization" and the app started with no window at all.
  // whenReady also guarantees a window can be created, and a failure is reported instead of
  // leaving a process that has no window and never quits.
  app.whenReady().then(boot).catch((e) => {
    try { dialog.showErrorBox('MUSICFY', String((e && e.message) || e)); } catch { /* no ui */ }
    app.quit();
  });
}

let win = null;
let child = null;
let port = 0;
let base = '';
let quitting = false;
let stopping = false;
let switching = false;
let blocker = 0;

const say = (pt, en) => (PT ? pt : en);

function config() {
  try { return JSON.parse(fs.readFileSync(CONFIG, 'utf8')); } catch { return {}; }
}
function saveConfig(patch) {
  const next = { ...config(), ...patch };
  fs.mkdirSync(HOME, { recursive: true });
  fs.writeFileSync(CONFIG, JSON.stringify(next, null, 2), { mode: 0o600 });
}
function privateHost(host) {
  const h = String(host || '').toLowerCase().replace(/^\[|\]$/g, '');
  return h === 'localhost' || h === '::1' || /\.local$/.test(h)
    || /^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h)
    || /^172\.(1[6-9]|2\d|3[01])\./.test(h)
    // an IPv6 literal only, or fcp.example.com counts as private
    || (h.includes(':') && /^(fc|fd)[0-9a-f]{0,2}:/.test(h));
}

function remoteUrl() {
  const u = String(config().remoteUrl || '').trim().replace(/\/+$/, '');
  return /^https?:\/\//i.test(u) ? u : '';
}
// the port a MUSICFY server listens on; this app's own engine takes 8790 and up
const SERVER_PORT = 8710;

function probeOnce(url, ms = 4000) {
  return new Promise((resolve) => {
    let mod = http;
    try { mod = new URL(url).protocol === 'https:' ? https : http; } catch { return resolve(false); }
    const req = mod.get(`${url}/health`, { timeout: ms }, (res) => {
      res.resume();
      resolve(res.statusCode >= 200 && res.statusCode < 500);
    });
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.on('error', () => resolve(false));
  });
}

// A mDNS name carries every address the server has, including its docker bridges
// (172.17-172.22), which only exist inside it. macOS returns that list in a different order
// per query, so dialling the first answer is a coin toss that reads as "unreachable". Ask
// them at once and take the first that answers. Only for http: a certificate belongs to the
// name, not to an address.
function probe(url, ms = 4000) {
  let u; try { u = new URL(url); } catch { return Promise.resolve(false); }
  if (u.protocol !== 'http:' || net.isIP(u.hostname)) return probeOnce(url, ms);
  return dns.promises.lookup(u.hostname, { all: true }).then((list) => {
    if (!list || list.length < 2) return probeOnce(url, ms);
    return new Promise((resolve) => {
      let left = list.length;
      for (const a of list) {
        const alt = new URL(u.toString());
        alt.hostname = a.address;
        const settle = (ok) => {
          if (ok) { resolve(true); return; }
          left -= 1;
          if (left === 0) resolve(false);
        };
        probeOnce(alt.toString().replace(/\/+$/, ''), ms).then(settle, () => settle(false));
      }
    });
  }, () => probeOnce(url, ms));
}
async function waitRemote(url, ms = 10000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (await probe(url, 3000)) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

function ensureDirs() {
  for (const dir of [HOME, DATA, MUSIC, LOGS, path.join(HOME, 'backups'), path.join(HOME, 'bin')]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function rotateLog() {
  try { if (fs.statSync(LOG).size > 3 * 1024 * 1024) fs.renameSync(LOG, `${LOG}.1`); } catch { /* first run */ }
}

function tailLog(lines = 20) {
  try { return fs.readFileSync(LOG, 'utf8').trim().split(/\r?\n/).slice(-lines).join('\n'); }
  catch { return ''; }
}

/* yt-dlp needs a JavaScript runtime for YouTube signatures. The Electron binary is one,
 * behind ELECTRON_RUN_AS_NODE, so the app ships no second runtime just for this. */
function ytdlpWrapper() {
  // Windows ships the executable itself: there is no /bin/sh to write a wrapper for, and the
  // frozen yt-dlp.exe already finds node on PATH when it needs one
  if (process.platform === 'win32') {
    const exe = path.join(BIN, 'yt-dlp.exe');
    return fs.existsSync(exe) ? exe : null;
  }
  const real = path.join(BIN, 'yt-dlp');
  if (!fs.existsSync(real)) return null;
  const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
  const shim = path.join(HOME, 'bin', 'node');
  const wrapper = path.join(HOME, 'bin', 'yt-dlp');
  try {
    fs.writeFileSync(shim, `#!/bin/sh\nexport ELECTRON_RUN_AS_NODE=1\nexec ${q(process.execPath)} "$@"\n`, { mode: 0o755 });
    fs.writeFileSync(wrapper, `#!/bin/sh\nexec ${q(real)} --js-runtimes node:${q(shim)} --remote-components ejs:github "$@"\n`, { mode: 0o755 });
    return wrapper;
  } catch { return null; }
}

function coreEnv() {
  const env = {
    ...process.env,
    MUSICFY_HOME: HOME,
    MUSICFY_DATA: DATA,
    MUSICFY_OWNED: MUSIC,
    MUSICFY_BACKUP_DIR: path.join(HOME, 'backups'),
    MUSICFY_BIND: '127.0.0.1',
    MUSICFY_PORT: String(port),
    MUSICFY_MUSIC_ROOTS: [path.join(os.homedir(), 'Music'), MUSIC].join(path.delimiter),
    MUSICFY_DOWNLOAD_CONCURRENCY: process.env.MUSICFY_DOWNLOAD_CONCURRENCY || '4',
    PATH: [BIN, process.env.PATH || ''].join(path.delimiter),
    ELECTRON_RUN_AS_NODE: '1',
  };
  for (const [key, file] of [['MUSICFY_FFMPEG', 'ffmpeg'], ['MUSICFY_FFPROBE', 'ffprobe']]) {
    const full = path.join(BIN, file);
    if (fs.existsSync(full)) env[key] = full;
  }
  const yt = ytdlpWrapper();
  if (yt) env.MUSICFY_YTDLP = yt;
  return env;
}

function freePort(start = 8790) {
  const tryOne = (p) => new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.once('listening', () => srv.close(() => resolve(true)));
    srv.listen(p, '127.0.0.1');
  });
  return (async () => {
    for (let p = start; p < start + 20; p += 1) if (await tryOne(p)) return p;
    return 0;
  })();
}

function api(method, pathname, body, timeout = 4000) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const req = http.request({
      host: '127.0.0.1', port, path: pathname, method, timeout,
      headers: payload ? { 'content-type': 'application/json', 'content-length': payload.length } : {},
    }, (res) => {
      let text = '';
      res.on('data', (d) => { text += d; });
      res.on('end', () => {
        let data = null;
        try { data = JSON.parse(text); } catch { data = text; }
        if (res.statusCode >= 400) reject(new Error((data && data.error) || `HTTP ${res.statusCode}`));
        else resolve(data);
      });
    });
    req.on('timeout', () => req.destroy(new Error('timed out')));
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function startCore() {
  rotateLog();
  const out = fs.openSync(LOG, 'a');
  child = spawn(process.execPath, ['--no-warnings', CORE], {
    env: coreEnv(), stdio: ['ignore', out, out], cwd: HOME,
  });
  fs.closeSync(out);
  child.on('exit', (code) => {
    child = null;
    if (quitting) return;
    engineDown(code);
  });
}

function engineDown(code) {
  const buttons = [say('Reiniciar', 'Restart'), say('Sair', 'Quit'), say('Mostrar log', 'Show log')];
  dialog.showMessageBox({
    type: 'error',
    message: say('O MUSICFY parou.', 'MUSICFY stopped.'),
    detail: `${say('Código', 'Exit code')} ${code == null ? '?' : code}\n\n${tailLog(12) || say('Sem log.', 'No log yet.')}`,
    buttons,
    defaultId: 0,
    cancelId: 1,
  }).then(({ response }) => {
    if (response === 0) {
      startCore();
      if (win) win.webContents.reload();
    } else if (response === 2) {
      shell.openPath(LOG);
    } else {
      app.quit();
    }
  }).catch(() => app.quit());
}

function waitHealthy(ms = 30000) {
  const until = Date.now() + ms;
  return (async () => {
    while (Date.now() < until) {
      if (!child) return false;
      try { await api('GET', '/health', undefined, 1500); return true; } catch { /* keep waiting */ }
      await new Promise((r) => setTimeout(r, 400));
    }
    return false;
  })();
}

async function stopCore() {
  const dying = child;
  child = null;
  if (!dying) return;
  await new Promise((resolve) => {
    const t = setTimeout(resolve, 2500);
    dying.once('exit', () => { clearTimeout(t); resolve(); });
    try { dying.kill('SIGTERM'); } catch { clearTimeout(t); resolve(); }
  });
  try { dying.kill('SIGKILL'); } catch { /* gone */ }
}

async function openLocal() {
  port = await freePort();
  if (!port) throw new Error(say('Nenhuma porta livre entre 8790 e 8809.', 'No free port between 8790 and 8809.'));
  base = `http://127.0.0.1:${port}`;
  startCore();
  if (!(await waitHealthy())) throw new Error(say('O motor local não iniciou.', 'The local engine did not start.'));
}

/* Swap the window between this Mac and a remote library without relaunching: a relaunch
   raced the single-instance lock and the new process quit against the old one. */
async function switchMode(remote) {
  switching = true;
  try {
    if (remote) {
      // ask the new library before destroying the window that is working: a typo or a
      // server that is asleep must not cost the user the page they were on
      if (!(await waitRemote(remote))) {
        switching = false;
        dialog.showMessageBox(win || undefined, {
          type: 'error',
          message: say('Não consegui alcançar essa biblioteca.', 'Could not reach that library.'),
          detail: `${remote}\n\n${say('O servidor está ligado e na mesma rede?', 'Is the server running and on the same network?')}`,
        }).catch(() => {});
        return;
      }
      base = remote;
    }
  } catch { /* reported below */ }
  const old = win;
  win = null;
  if (old) { try { old.destroy(); } catch { /* already gone */ } }
  if (child) await stopCore();
  try {
    if (remote) {
      createWindow(false);
    } else {
      await openLocal();
      createWindow(true);
    }
    buildMenu();
  } catch (e) {
    // never leave the user without a window: fall back to the local library
    saveConfig({ remoteUrl: '' });
    try {
      await openLocal();
      createWindow(true);
      buildMenu();
    } catch { /* reported below */ }
    dialog.showErrorBox('MUSICFY', String(e.message || e));
  } finally {
    switching = false;
    if (!win) app.quit();
  }
}

function remoteFailed(url) {
  dialog.showMessageBox({
    type: 'error',
    message: say('Não consegui alcançar essa biblioteca.', 'Could not reach that library.'),
    detail: `${url}\n\n${say('O servidor está ligado e na mesma rede?', 'Is the server running and on the same network?')}`,
    buttons: [
      say('Tentar de novo', 'Try again'),
      say('Usar a biblioteca deste Mac', 'Use this Mac\'s library'),
      say('Abrir no navegador', 'Open in browser'),
      say('Sair', 'Quit'),
    ],
    defaultId: 0,
    cancelId: 3,
  }).then(({ response }) => {
    if (response === 0) {
      if (win) { try { win.destroy(); } catch { /* gone */ } win = null; }
      boot();
    }
    else if (response === 1) { saveConfig({ remoteUrl: '' }); setTimeout(() => { switchMode('').catch(() => {}); }, 150); }
    else if (response === 2) shell.openExternal(url);
    else app.quit();
  }).catch(() => app.quit());
}

function createWindow(withBridge = true) {
  // the default size has to fit the screen it opens on: 1360x900 on a 1080p display with the
  // menu bar and the Dock left the player bar under the Dock and the window off the bottom
  const wa = (() => { try { return screen.getPrimaryDisplay().workAreaSize; } catch { return { width: 1440, height: 900 }; } })();
  const width = Math.min(1360, Math.max(960, wa.width - 40));
  const height = Math.min(900, Math.max(620, wa.height - 40));
  win = new BrowserWindow({
    width,
    height,
    center: true,
    minWidth: 960,
    minHeight: 620,
    show: false,
    title: 'MUSICFY',
    backgroundColor: '#0b0b0d',
    webPreferences: {
      // client mode keeps a narrow preload: the page belongs to another MUSICFY, but the
      // stick is on this Mac, so "add to my USB stick" has to exist there too
      preload: path.join(__dirname, withBridge ? 'preload.js' : 'preload-remote.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  win.once('ready-to-show', () => { uiLog('ready-to-show; showing'); win.show(); });
  win.on('show', () => uiLog('window shown'));
  win.on('hide', () => uiLog('window hidden'));
  win.webContents.on('did-finish-load', () => uiLog('page loaded'));
  win.webContents.on('did-fail-load', (_e, code, desc, url) => uiLog(`page failed ${code} ${desc} ${url}`));
  win.webContents.on('render-process-gone', (_e, d) => uiLog(`renderer gone ${JSON.stringify(d)}`));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    // startsWith() let https://music.example.com.evil.com pass as the library
    let origin = '';
    try { origin = new URL(url).origin; } catch { origin = ''; }
    let baseOrigin = '';
    try { baseOrigin = new URL(base).origin; } catch { baseOrigin = base; }
    if (origin !== baseOrigin) { event.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url); }
  });
  win.on('closed', () => { win = null; });
  uiLog(`load ${base}`);
  win.loadURL(base);
}

async function scanFolder(folder) {
  await api('POST', '/api/library/scan', { path: folder });
  notify(say('Lendo a pasta', 'Reading the folder'), folder);
  const until = Date.now() + 40 * 60 * 1000;
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, 1500));
    let st = null;
    try { st = await api('GET', '/api/library/scan'); } catch { continue; }
    if (st && st.running) continue;
    const bits = [];
    if (st && st.added) bits.push(`${st.added} ${say('novas', 'new')}`);
    if (st && st.linked) bits.push(`${st.linked} ${say('já na biblioteca', 'already here')}`);
    if (st && st.playlists) bits.push(`${st.playlists} ${say('listas', 'playlists')}`);
    notify(
      say('Pasta adicionada', 'Folder added'),
      st && st.error ? st.error : (bits.join(' · ') || say('nada novo', 'nothing new')),
    );
    if (win) win.webContents.reload();
    return;
  }
}

function notify(title, body) {
  try { new Notification({ title, body: String(body).slice(0, 200) }).show(); } catch { /* notifications are optional */ }
}

async function addMusicFolder() {
  const { canceled, filePaths } = await dialog.showOpenDialog(win || undefined, {
    title: say('Escolha uma pasta de músicas', 'Choose a music folder'),
    buttonLabel: say('Adicionar', 'Add'),
    properties: ['openDirectory', 'multiSelections'],
  });
  if (canceled || !filePaths.length) return;
  for (const folder of filePaths) await scanFolder(folder).catch((e) => notify('MUSICFY', e.message));
}

/* Menu items drive the page: nav() for views, the player for transport. Everything the menu
 * offers also has a web shortcut where a browser does not claim the combination. */
const runInPage = (js) => { try { if (win) win.webContents.executeJavaScript(js).catch(() => {}); } catch {} };
const go = (view) => runInPage(`nav(${JSON.stringify(view)})`);

function buildMenu() {
  const openData = () => shell.openPath(HOME);
  const openMusic = () => { fs.mkdirSync(MUSIC, { recursive: true }); shell.openPath(MUSIC); };
  const template = [
    ...(process.platform === 'darwin' ? [{
      label: 'MUSICFY',
      submenu: [
        { role: 'about', label: say('Sobre o MUSICFY', 'About MUSICFY') },
        { type: 'separator' },
        { label: say('Ajustes…', 'Settings…'), accelerator: 'CmdOrCtrl+,', click: () => go('settings') },
        { type: 'separator' },
        { role: 'hide', label: say('Ocultar', 'Hide MUSICFY') },
        { role: 'hideOthers', label: say('Ocultar outros', 'Hide Others') },
        { role: 'unhide', label: say('Mostrar tudo', 'Show All') },
        { type: 'separator' },
        { role: 'quit', label: say('Sair do MUSICFY', 'Quit MUSICFY') },
      ],
    }] : []),
    {
      label: say('Arquivo', 'File'),
      submenu: [
        ...(remoteUrl()
          ? [
            { label: say('Usar a biblioteca deste Mac', 'Use this Mac\'s library'), click: () => { saveConfig({ remoteUrl: '' }); setTimeout(() => { switchMode('').catch(() => {}); }, 150); } },
            { label: say('Abrir esta biblioteca no navegador', 'Open this library in a browser'), click: () => shell.openExternal(remoteUrl()) },
            { type: 'separator' },
          ]
          : [
            {
              label: say('Conectar a uma biblioteca…', 'Connect to a library…'),
              click: () => {
                if (!win) return;
                win.webContents.executeJavaScript("nav('settings'); setTimeout(() => document.getElementById('set-app')?.scrollIntoView({ block: 'center' }), 700)").catch(() => {});
              },
            },
            { type: 'separator' },
          ]),
        ...(remoteUrl() ? [] : [
        { label: say('Adicionar pasta de músicas…', 'Add music folder…'), accelerator: 'CmdOrCtrl+O', click: addMusicFolder },
        { label: say('Abrir pasta de músicas', 'Open music folder'), click: openMusic },
        { label: say('Abrir pasta de dados', 'Open data folder'), click: openData },
        { type: 'separator' },
        { label: say('Reiniciar o motor', 'Restart engine'), click: restartEngine },
        ]),
        ...(process.platform === 'darwin' ? [] : [
          { type: 'separator' },
          { label: say('Ajustes…', 'Settings…'), accelerator: 'CmdOrCtrl+,', click: () => go('settings') },
          { type: 'separator' },
          { role: 'quit' },
        ]),
      ],
    },
    { role: 'editMenu', label: say('Editar', 'Edit') },
    {
      label: say('Visualizar', 'View'),
      submenu: [
        { label: say('Início', 'Home'), accelerator: 'CmdOrCtrl+1', click: () => go('home') },
        { label: say('Buscar', 'Search'), accelerator: 'CmdOrCtrl+2', click: () => go('search') },
        { label: say('Biblioteca', 'Library'), accelerator: 'CmdOrCtrl+3', click: () => go('songs') },
        { label: say('Listas', 'Playlists'), accelerator: 'CmdOrCtrl+4', click: () => go('library') },
        { label: say('Preparar', 'Prep'), accelerator: 'CmdOrCtrl+5', click: () => go('djexport') },
        { label: say('A&R', 'A&R'), accelerator: 'CmdOrCtrl+6', click: () => go('askai') },
        { type: 'separator' },
        { label: say('Fila', 'Queue'), accelerator: 'CmdOrCtrl+U', click: () => runInPage("document.getElementById('queue-drawer').hidden=false; renderQueue()") },
        { label: say('Paleta de comandos', 'Command palette'), accelerator: 'CmdOrCtrl+K', click: () => runInPage("document.getElementById('palette').open ? closePalette() : openPalette()") },
        { type: 'separator' },
        { role: 'reload', label: say('Recarregar', 'Reload') },
        { role: 'togglefullscreen', label: say('Tela cheia', 'Toggle Full Screen') },
        ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' }]),
      ],
    },
    {
      label: say('Reprodução', 'Playback'),
      submenu: [
        { label: say('Reproduzir / pausar', 'Play / Pause'), accelerator: 'MediaPlayPause', click: () => runInPage('togglePlay()') },
        { label: say('Próxima', 'Next'), accelerator: 'MediaNextTrack', click: () => runInPage('nextTrack()') },
        { label: say('Anterior', 'Previous'), accelerator: 'MediaPreviousTrack', click: () => runInPage('prevTrack()') },
      ],
    },
    { role: 'windowMenu', label: say('Janela', 'Window') },
    {
      role: 'help',
      label: say('Ajuda', 'Help'),
      submenu: [
        { label: say('Atalhos do teclado', 'Keyboard shortcuts'), accelerator: 'CmdOrCtrl+/', click: () => runInPage('showShortcuts()') },
        { type: 'separator' },
        { label: say('Site do projeto', 'Project page'), click: () => shell.openExternal('https://github.com/theh4v0c/musicfy') },
        { label: say('Mostrar log', 'Show log'), click: () => shell.openPath(LOG) },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function restartEngine() {
  if (!child) return;
  child.kill('SIGTERM');
  await new Promise((r) => { const t = setTimeout(r, 3000); child && child.once('exit', () => { clearTimeout(t); r(); }); });
  if (child) { try { child.kill('SIGKILL'); } catch { /* already gone */ } child = null; }
  startCore();
  if (win) win.webContents.reload();
}

async function boot() {
  uiLog('boot start');
  ensureDirs();
  const remote = remoteUrl();
  if (remote) {
    base = remote;
    // Do not gate the window on a health check. Resolving a .local name can take seconds on
    // macOS (it asks unicast DNS before mDNS), and a probe that was merely slow read as
    // "unreachable": the app then showed nothing at all. Open the window, and treat only a
    // failed main-frame load as the error.
    createWindow(false);
    win.webContents.once('did-fail-load', (_e, _code, _desc, _url, isMainFrame) => {
      if (!isMainFrame) return;
      remoteFailed(remote);
    });
    buildMenu();
    app.setAboutPanelOptions({
      applicationName: 'MUSICFY',
      applicationVersion: VERSION,
      version: VERSION,
      copyright: 'AGPL-3.0-or-later',
      credits: base,
    });
    return;
  }
  port = await freePort();
  uiLog(`free port ${port}`);
  if (!port) {
    dialog.showErrorBox('MUSICFY', say('Nenhuma porta livre entre 8790 e 8809.', 'No free port between 8790 and 8809.'));
    app.quit();
    return;
  }
  base = `http://127.0.0.1:${port}`;
  startCore();
  uiLog(`core spawned pid ${child && child.pid}`);
  const up = await waitHealthy();
  uiLog(`health ${up ? 'ok' : 'failed'}`);
  if (!up) {
    dialog.showMessageBox({
      type: 'error',
      message: say('O MUSICFY não iniciou.', 'MUSICFY did not start.'),
      detail: tailLog(20) || say('Sem log.', 'No log yet.'),
      buttons: [say('Tentar de novo', 'Try again'), say('Sair', 'Quit'), say('Mostrar log', 'Show log')],
      defaultId: 0, cancelId: 1,
    }).then(({ response }) => {
      if (response === 0) boot();
      else if (response === 2) shell.openPath(LOG);
      else app.quit();
    });
    return;
  }
  createWindow();
  buildMenu();

  app.setAboutPanelOptions({
    applicationName: 'MUSICFY',
    applicationVersion: VERSION,
    version: VERSION,
    copyright: 'AGPL-3.0-or-later',
    credits: 'github.com/theh4v0c/musicfy',
  });
}

ipcMain.handle('musicfy:pick-folder', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(win || undefined, {
    title: say('Escolha uma pasta de músicas', 'Choose a music folder'),
    buttonLabel: say('Escolher', 'Choose'),
    properties: ['openDirectory'],
  });
  return canceled || !filePaths.length ? null : filePaths[0];
});

ipcMain.handle('musicfy:reveal', (_e, which) => shell.openPath(which === 'music' ? MUSIC : HOME));

/* The page knows where the core keeps a file, not where this machine keeps it. A library on
 * a Linux host lives under /media/<user>/<share>/...; that share is usually mounted here at
 * /Volumes/<share>, which is the one translation worth making. Nothing is revealed unless the
 * path exists on this machine. */
function resolveLocalFile(raw) {
  const p = String(raw || '');
  if (!p || !path.isAbsolute(p)) return null;
  const tries = [p];
  const m = p.match(/^\/media\/[^/]+\/([^/]+)\/(.+)$/);
  if (m) tries.push(path.join('/Volumes', m[1], m[2]));
  for (const t of tries) {
    try { if (fs.existsSync(t)) return t; } catch {}
  }
  return null;
}
ipcMain.handle('musicfy:reveal-path', (_e, p) => {
  const found = resolveLocalFile(p);
  if (!found) return { ok: false };
  // the page may only ask for a file inside the places a library can live on this machine
  const allowed = found.startsWith(HOME + path.sep) || found.startsWith('/Volumes/');
  if (!allowed) return { ok: false };
  try { shell.showItemInFolder(found); } catch { return { ok: false }; }
  return { ok: true, path: found };
});

ipcMain.handle('musicfy:info', () => ({ home: HOME, music: MUSIC, version: VERSION }));

ipcMain.handle('musicfy:mode', () => ({ remote: remoteUrl() }));

ipcMain.handle('musicfy:connect', async (_e, url) => {
  const target = String(url || '').trim().replace(/\/+$/, '');
  let parsed = null;
  try { parsed = new URL(target); } catch { parsed = null; }
  if (!parsed || !/^https?:$/.test(parsed.protocol)) {
    return { ok: false, error: say('O endereço precisa começar com http:// ou https://', 'The address must start with http:// or https://') };
  }
  if (parsed.protocol === 'http:' && !privateHost(parsed.hostname)) {
    return { ok: false, error: say('Fora da sua rede, use https://: http envia a senha em claro.', 'Outside your network use https://; http sends the password in the clear.') };
  }
  if (!(await probe(target, 5000))) {
    // The port is the usual mistake: this app runs its own engine on 8790, while a MUSICFY
    // server answers on 8710. Ask the same host on 8710 before giving up, and say the
    // address instead of "unreachable".
    const shownPort = parsed.port || (parsed.protocol === 'https:' ? '443' : '80');
    if (parsed.port !== String(SERVER_PORT)) {
      const alt = new URL(parsed.toString());
      alt.port = String(SERVER_PORT);
      const guess = alt.toString().replace(/\/+$/, '');
      if (guess !== target && (await probe(guess, 4000))) {
        return { ok: false, suggest: guess, error: say(
          `Nada respondeu na porta ${shownPort} de ${parsed.hostname}. O MUSICFY daquele computador responde na porta ${SERVER_PORT} — use ${guess}`,
          `Nothing answered on ${parsed.hostname}:${shownPort}. MUSICFY on that machine answers on port ${SERVER_PORT} — use ${guess}`) };
      }
    }
    return { ok: false, error: say('Não consegui alcançar esse endereço. O MUSICFY está rodando naquele computador?', 'Could not reach that address. Is MUSICFY running on that computer?') };
  }
  saveConfig({ remoteUrl: target });
  setTimeout(() => { switchMode(target).catch(() => {}); }, 150);
  return { ok: true };
});

// add one set to a drive MUSICFY wrote: the picker chooses the drive root, usb.addSet does
// the backup, the download and the extraction, and returns what the drive holds afterwards
// a token-protected server answers the USB request with 401 unless it carries the session
// cookie the window already holds
const cookieFor = async (url) => {
  try {
    const list = await session.defaultSession.cookies.get({ url });
    return list.map((c) => `${c.name}=${c.value}`).join('; ');
  } catch { return ''; }
};

// only the library the window is showing may ask for a drive write
const sameOrigin = (e) => {
  try {
    const from = (e && e.senderFrame && e.senderFrame.url) || '';
    if (!from || !base) return true;
    return new URL(from).origin === new URL(base).origin;
  } catch { return true; }
};

const pickDrive = async () => {
  const pick = await dialog.showOpenDialog(win || undefined, {
    title: say('Escolha a raiz do pendrive MUSICFY', 'Choose the root of the MUSICFY drive'),
    buttonLabel: say('Usar este pendrive', 'Use this drive'),
    properties: ['openDirectory', 'createDirectory'],
  });
  return pick.canceled || !pick.filePaths.length ? null : pick.filePaths[0];
};

ipcMain.handle('musicfy:usb-add', async (e, playlistId) => {
  if (!sameOrigin(e)) return { ok: false, code: 'origin', message: 'that page may not write this drive' };
  // playlist ids are strings ('sp-...', 'wnl-...'); Number() turned them into NaN and the
  // picker never opened
  const id = playlistId == null ? '' : String(playlistId).trim();
  if (!id) return { ok: false, code: 'bad', message: 'no playlist' };
  const stickDir = await pickDrive();
  if (!stickDir) return { ok: false, canceled: true };
  const tell = (p) => { try { if (win && !win.isDestroyed()) win.webContents.send('musicfy:usb-progress', p); } catch { /* window gone */ } };
  const cookie = await cookieFor(base);
  try {
    const r = await usb.addSet({ base, stickDir, playlistId: id, cookie, onProgress: tell });
    if (r.ok || r.code !== 'not-musicfy') return r;
    // an empty drive: this set becomes the library, rather than the user being told to go
    // to another page first
    const ask = await dialog.showMessageBox(win || undefined, {
      type: 'question',
      message: say('Este pendrive ainda não tem uma biblioteca MUSICFY.', 'This drive has no MUSICFY library yet.'),
      detail: say('Gravar este set como a primeira biblioteca dele?', 'Write this set as its first library?'),
      buttons: [say('Gravar', 'Write'), say('Cancelar', 'Cancel')],
      defaultId: 0,
      cancelId: 1,
    });
    if (ask.response !== 0) return { ok: false, canceled: true };
    return await usb.writeLibrary({ base, stickDir, ids: [id], cookie, onProgress: tell });
  } catch (e) {
    return { ok: false, code: 'failed', message: String((e && e.message) || e) };
  }
});

// the first write: straight onto the drive, so nothing is wrapped in a folder by the
// system unarchiver and the tree lands where the player looks for it
ipcMain.handle('musicfy:usb-write', async (e, ids) => {
  if (!sameOrigin(e)) return { ok: false, code: 'origin', message: 'that page may not write this drive' };
  const stickDir = await pickDrive();
  if (!stickDir) return { ok: false, canceled: true };
  const tell = (p) => { try { if (win && !win.isDestroyed()) win.webContents.send('musicfy:usb-progress', p); } catch { /* window gone */ } };
  const cookie = await cookieFor(base);
  try {
    const list = Array.isArray(ids) ? ids.map(String).filter(Boolean) : [];
    return await usb.writeLibrary({ base, stickDir, ids: list, cookie, onProgress: tell });
  } catch (e) {
    return { ok: false, code: 'failed', message: String((e && e.message) || e) };
  }
});

ipcMain.handle('musicfy:disconnect', () => {
  saveConfig({ remoteUrl: '' });
  setTimeout(() => { switchMode('').catch(() => {}); }, 150);
  return { ok: true };
});

ipcMain.on('musicfy:playing', (_e, playing) => {
  if (playing && !blocker) blocker = powerSaveBlocker.start('prevent-app-suspension');
  else if (!playing && blocker) { try { powerSaveBlocker.stop(blocker); } catch { /* already stopped */ } blocker = 0; }
});

app.on('second-instance', () => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
});

app.on('activate', () => { if (!win && base) createWindow(!remoteUrl()); });

app.on('window-all-closed', () => { if (!switching) app.quit(); });

app.on('before-quit', (event) => {
  quitting = true;
  if (stopping || !child) return;
  event.preventDefault();
  stopping = true;
  const dying = child;
  const timer = setTimeout(() => { try { dying.kill('SIGKILL'); } catch { /* gone */ } app.quit(); }, 2500);
  dying.once('exit', () => { clearTimeout(timer); app.quit(); });
  try { dying.kill('SIGTERM'); } catch { app.quit(); }
});
