# Changelog

## 0.8.97 — 2026-12-21

- **"Repair metadata" now does what it says.** The Maintenance button only ran local clean-up
  (years, placeholder albums, whitespace) and then reported "nothing to fix", while its
  description promised catalogue corrections. It now runs that clean-up and then a **catalogue
  pass over the whole library**: every track is compared with iTunes and gains title, artist,
  album, year or genre when the match is better, with a progress line and a summary
  (`N fixed (30 album, 20 genre…), M already right`). Fields edited by hand stay untouched.
  - New `POST/GET /api/maintenance/repair-catalogue`, a job with `fixed / same / failed` and the
    changed fields; `?limit=` bounds a partial pass.
  - Verified on the reference library: 60 tracks → 44 fixed, 15 already right, 1 failed
    (album 30, genre 20, artist 11, title 5, year 7).
  - The Settings copy no longer claims MusicBrainz; the catalogue is iTunes.

## 0.8.96 — 2026-12-21

- **Fix metadata no longer writes `1989.0`.** `repair.apply` bound the proposal's year (a
  JSON number) straight into the TEXT column; node:sqlite binds it as a double, and SQLite
  renders a double in a TEXT column with a decimal. The year now goes through the same
  four-digit rule as every other write path, and `PATCH /api/tracks/:id` normalises a value a
  prefilled form sends back.
  - Reproduced end to end: propose `{"year":1989}` → apply → stored `"1989.0"`. After the fix
    the same call stores `"1989"`.
  - The 44 rows already affected (the Terrorizer albums among them) were rewritten to four
    digits: `2012.0 → 2012`, `1989.0 → 1989`, `2006.0 → 2006`.
  - `bin/props.mjs` asserts both paths store four digits.

## 0.8.95 — 2026-12-16

- **"On" now means reachable.** Starting remote access probes `${url}/health` for up to 40 s and
  reports failure instead of claiming a tunnel that no address answers. On the reference host a
  quick tunnel printed a name for which Cloudflare never created a DNS record; the panel said On
  and the link was dead, which is exactly the "can't reach it when I am far" report.
- **A named tunnel, for an address that does not move.** *Public address (optional)* gained a
  **Named tunnel token** field. With a token and a hostname, Start runs
  `cloudflared tunnel run --token …`; the address is the one configured in Cloudflare, stable
  across restarts, so a paired phone keeps its cookie. A token without a public address is
  refused with `400` before anything is downloaded.
- Quick tunnels remain the zero-setup option, with the limits stated in DOCS: new address per
  start, no uptime guarantee, and names that can fail to resolve.

## 0.8.94 — 2026-12-14

- **An optional remote password.** Settings → Remote & LAN → **Set password** stores an
  `scrypt(salt, hash)` in settings; a browser outside signs in through the login page and gets
  an `mf_auth` cookie holding `sha256(hash)`. It is an alternative to scanning a code: paired
  devices keep working, the local network never asks, and changing or clearing it is only
  accepted from this machine or the LAN.
- **The pairing code can be local or remote.** When the tunnel is up the dialog shows
  **Local network | Remote access** and opens on the local one, so the QR no longer silently
  uses the tunnel. `POST /api/pair/code?via=local|remote` picks the origin, and the panel now
  shows this machine's LAN address with Copy and QR buttons.
- Verified: password set (6+ characters), wrong password 401, right one 302 with a session
  cookie, clearing works; dialog chips switch the copied link between
  `http://192.168.1.124:8710` and the tunnel hostname. `bin/props.mjs` covers the password and
  both QR origins.

## 0.8.93 — 2026-12-14

- **Copy link copies the link, not the button's label.** The fallback textarea was appended to
  `document.body`, but a modal `<dialog>` keeps focus inside itself: the textarea could not be
  focused, `select()` selected nothing, and `execCommand('copy')` copied whatever was selected
  before, which was the text of the button that was just clicked ("Pair a device"). The
  textarea now lives inside the open dialog, with an explicit selection range. Verified: the
  copied selection is `http://…/pair?c=…`.

## 0.8.92 — 2026-12-14

- **"Copy link" copies on plain http.** `navigator.clipboard` only exists in a secure context, and
  this app is served over `http://` on a LAN, where the async API is a silent no-op: the button
  said nothing and the clipboard stayed empty. A hidden textarea with `execCommand('copy')` is
  the fallback, used by the pairing dialog and by the network-address buttons. If even that is
  refused, the link appears in a field already selected, to copy by hand.
- **Remote and LAN are one panel.** Settings → **Remote & LAN** holds both steps where a person
  looks for them: *Remote access* with a Start/Stop button and an On/Off chip, and *Pair a
  device* whose chip shows the tunnel host when remote access is on and "Local network" when it
  is not. The optional public address moved under a disclosure, and the paired devices sit
  under the same heading. Verified in the browser: Start → chip shows the tunnel host, Stop →
  back to Local network; Copy link → "Link copied" on http.

## 0.8.91 — 2026-12-14

- **Docs catch up with pairing, the tunnel and the auth model.** README gained the "access from
  anywhere is a button" feature; INSTALL leads with that button and keeps Tailscale, Cloudflare
  Tunnel and the VPS recipes for a stable hostname.
- DOCS gained **Who can reach the API**, the table of loopback / private LAN / tunnel access for
  token and pairing installs, the `x-musicfy-auth` contract, and the rule that static shell files
  are public while `/api/` is not. The pairing section was stale: it still said revoking sets
  `revoked=1`; it now says the row and the hash are removed.

## 0.8.90 — 2026-12-14

- **Turning on "Access from anywhere" no longer locks out the house.** With the tunnel up and no
  password, every request not from loopback needed a paired device, which included the Mac app
  talking to the Pi over the LAN: it dropped to the "this device is not paired" screen the
  moment the tunnel started. A private address (10/8, 172.16/12, 192.168/16, ULA, link-local) is
  now treated as the house and stays open; only traffic arriving through the tunnel (loopback on
  the socket, `x-forwarded-for` set) needs a paired device.
- The "not paired" screen no longer appears on a password install: the boot probe reads
  `x-musicfy-auth` and sends the window to `/login` instead of explaining a QR the install does
  not use.

## 0.8.89 — 2026-12-14

- **"unauthorized" is now a screen, not a toast.** Any refused credential says which door the
  install has (a password or a pairing code) in an `x-musicfy-auth` header. The client acts on
  it: a token install sends the window to `/login`, a pairing install shows the "this device is
  not paired" explanation, and every other toast is silenced so one clear message wins.
  - "Copy link" with no code yet says so instead of copying an empty string.
  - Found while testing the tunnel: an unauthenticated click on any button produced a stack of
    red toasts ending in "unauthorized", which told the person nothing.

## 0.8.88 — 2026-12-14

- **Access from anywhere is a button, not a setting.** Settings → **Access from anywhere**
  downloads Cloudflare's tunnel client once (pinned release, sha256 verified), runs it with a
  private config, and takes the public address it prints. The pairing QR uses that address, so
  a phone on any network scans one code and is in. Nothing to install, no account, no router.
  - `GET /api/remote`, `POST /api/remote/enable|disable`. The child is killed with the server;
    the address is new on each start (quick tunnel, no uptime guarantee). A named tunnel on your
    own domain can still be used through **Public address**.
  - Security: with the tunnel on and no `MUSICFY_TOKEN`, only loopback is open; every other
    request needs a paired device. The shell files stay public so a phone can load the page and
    claim its code, and an unpaired phone gets a single screen explaining the scan instead of an
    empty app.
  - Fixed on the way: a host that already runs a named tunnel (`/etc/cloudflared/config.yml`
    ending in `http_status:404`) made the quick tunnel answer 404 for everything, because the
    client loads that file even with `--url`; the child now gets its own config. Also fixed:
    `/app.js` was 401 for unpaired visitors, and non-token installs redirected phones to a
    password page that cannot work.
  - Verified end to end through a real tunnel: health 200, unpaired phone sees the explanation,
    the QR link claims the code and lands on the library with `/api/tracks` 200.

## 0.8.87 — 2026-12-14

- **Pairing works from anywhere through an address you can reach.** Settings → Pair a device
  gained **Public address**: the QR is built from it instead of the host the request happened
  to arrive on, so a Tailscale name, a Cloudflare Tunnel hostname or your own reverse proxy is
  what the phone scans. Empty keeps the local-network behaviour. The address is validated on
  save (scheme required, trailing slash trimmed).
  - DOCS and INSTALL describe the three routes (Tailscale, Cloudflare Tunnel, own VPS) and the
    two rules that apply to all of them: `MUSICFY_TOKEN` before it is reachable, HTTPS through
    the tunnel.
- **Revoking a device deletes it.** The list was keeping revoked devices as history; it now
  removes the row and the token hash, so it holds only devices that still have access. Rows
  left revoked by an older build are dropped at startup. Tests updated: after DELETE the id is
  absent, and a public address changes the QR while an invalid one is refused with `400`.

## 0.8.86 — 2026-12-14

- **Keyboard shortcuts, in the menu and in the page.** `Cmd/Ctrl ,` opens Settings (app menu on
  macOS, File elsewhere), `Cmd/Ctrl 1…6` go to Home, Search, Library, Playlists, Prep and A&R,
  `Cmd/Ctrl K` opens the palette, `Cmd/Ctrl U` the queue, `Cmd/Ctrl O` adds a music folder, and
  the media keys drive play/pause, next and previous through a Playback menu.
- **Help → Keyboard shortcuts**, `?`, or `Cmd/Ctrl /` opens a sheet listing them, with `⌘` on a
  Mac and `Ctrl` elsewhere. Verified in the browser: 14 rows, centred, the `?` and `Cmd+/` paths
  both open it.

## 0.8.85 — 2026-12-14

- **Pairing a phone by QR.** Settings → **Pair a device** issues a five-minute, single-use code
  and draws it as a QR. Opening it on a phone claims the code and sets an HttpOnly `mf_device`
  cookie, which is what lets `<audio src>`, covers and downloads authenticate without headers.
  Paired devices are listed in Settings with last-seen and a **Revoke** button that takes effect
  on the next request.
  - Server: `POST /api/pair/code`, `POST /api/pair/claim` (rate limited, `403` wrong code,
    `410` expired or used), `GET /api/devices`, `DELETE /api/devices/:id`. Only `sha256(token)`
    is stored; the code lives in memory, so a restart invalidates an unused code and never a
    paired device.
  - With `MUSICFY_TOKEN` set, a paired device counts as authenticated; the claim path and `/pair`
    are the only exempt requests. Verified on the store after deploy.
  - The QR is drawn client-side from a vendored MIT encoder (`web/qrcode.js`), served only when
    the dialog opens.
  - Verified end to end on the Pi: dialog renders QR + code + countdown, a phone opens the link,
    lands home with "This device is paired", the HttpOnly cookie is set, and the device appears
    in the list. `bin/props.mjs` covers issue → wrong secret → claim → single use → revoke;
    `bin/unit.mjs` covers expiry, hashing and device names.

## 0.8.84 — 2026-12-14

- **A real Windows installer.** `desktop/win/install.nsi` wraps the staged Electron tree in a
  per-user NSIS installer: no admin prompt, `%LOCALAPPDATA%\Programs\MUSICFY`, Start Menu entry,
  uninstaller, and it opens the app when it finishes. Built and tested on Windows 10 19045:
  silent install (`/S`) returns 0, the app boots (four Electron processes), the bundled
  `ffmpeg`/`ffprobe`/`yt-dlp` are in `resources\bin`, and the uninstaller removes the tree.
  A portable `.zip` of the same folder is published beside it.
- README and INSTALL now point at the installer first, with the from-source route as an
  alternative and the SmartScreen note for an unsigned build.

## 0.8.83 — 2026-12-10

- **The interface follows the operating system's language, not just its first entry.**
  `navigator.languages` is read as a list and any `pt` selects Portuguese; before, only the
  first language counted, so an English browser on a Portuguese machine stayed English.
  Verified in a browser with `locale: pt-BR`: `html lang=pt-BR`, navigation reads Início /
  Buscar / Biblioteca.
- **Search shows three playlists, then "See all N".** A search for a common word no longer
  fills the page with the playlist catalogue; the button opens the Playlists view with the same
  filter already applied. Verified: six matching playlists render three cards and a button that
  says six.
- **The usual music folder is the default root, and store-locked files are counted.**
  With `MUSICFY_MUSIC_ROOTS` unset, the roots fall back to `~/Music`
  (`%USERPROFILE%\Music` on Windows), so a fresh install has somewhere to point. A scan now
  counts `.m4p`, `.aax` and `.aa` as **protected** and reports "N protected" instead of leaving
  them out silently or calling them missing. Nothing is imported without being chosen.

## 0.8.82 — 2026-12-10

- **The docs now say Windows runs.** README and INSTALL still claimed native Windows was
  unsupported while a staged build had been booting, downloading and exporting ZIPs on
  Windows 10. They now describe the native route that was actually tested (Node 22+,
  `ffmpeg.exe`/`ffprobe.exe`/`yt-dlp.exe`, `MUSICFY_HOME`, `node core/core.js`), with Docker
  and WSL2 as alternatives, and state what is still missing: no installer or desktop app for
  Windows yet, and no BPM/key analysis without a Python environment.
- DOCS.md gains a Windows section with the platform facts that cost time to find: the required
  home, the cp1252 output of the frozen yt-dlp, the streamed ZIP with no `zip` binary, the
  analyser capability flag, and the shell's direct use of `yt-dlp.exe`.

## 0.8.81 — 2026-12-10

- **Web search is 3–6× faster and stops lying about "no results".** Measured on the Pi:
  12.8–20.8 s before, **2.5–6 s** now, 9–15 ms when the query is warm.
  - The listing now comes from one YouTube search that carries the channel and the length in
    a single call (~2 s). The YouTube Music listing has neither, so it needed one extra
    `yt-dlp` call per row (4 s) before a row could be judged; it stays the rung for downloads.
  - Every rung has a budget (YouTube 8 s, SoundCloud 5 s, Archive 4 s, catalogue 1.5 s), so one
    slow source cannot hold the page. A rung that misses it is reported as `partial`.
  - Rows titled "(Official Video)", "(Lyrics)", "(Audio)" are **marked**, not dropped: a search
    for "love" is mostly those, and dropping them all returned an empty page. Clean rows still
    win when there are enough of them; the same rule applies to an artist-only query.
  - An empty answer is cached for 20 s instead of 5 minutes: a transient slow rung used to
    poison the query for the whole cache window.
  - An empty library now says so in the search view instead of showing nothing.
- **The analyser no longer leaves rows permanently outdated.** The background pass only filled
  rows that had *never* been analysed, so rows written by an older analyser stayed "outdated"
  for ever (812 of them on the reference library). It now does `never` first, then `outdated`,
  40 rows per pass; `nextScope()` is a pure function with a test.
- **The greeting varies by day.** One variant per calendar day (salutation and fact sentence),
  consecutive days never repeat, and no state is stored.

## 0.8.80 — 2026-12-09

- **The macOS locale trim looked in the wrong directory.** On macOS Electron keeps its
  translation bundles inside `Electron Framework.framework/Resources`, not in
  `Contents/Resources`, so 0.8.79 freed nothing there. It now removes all 220 bundles except
  English, Portuguese and Base: **350 MB → 342 MB installed, DMG 189 MB → 185 MB**.

## 0.8.79 — 2026-12-09

- **The desktop app says why a window does not appear.** Every boot now writes one line per
  stage to `desktop.log` — boot, port, core pid, health, load, page loaded, window shown — so
  "it did not even open" has a file to read. When another instance holds the single-instance
  lock (for example one started from a session nobody can see), the second launch says so
  instead of quitting in silence.
- **Smaller bundle.** Electron ships a translation bundle per locale and Chromium loads only
  the ones the system asks for; the build now keeps `en`, `pt` and `Base` and removes the other
  ~50. Measured on the staged Windows build: **592.1 MB → 544.5 MB installed, 47.6 MB freed**,
  `en-US.pak` and `pt-BR.pak` left.
- Verified on the Windows machine: the packaged app boots its core, loads the page and shows its
  window (`[ui] … ready-to-show; showing`, `window shown`), with `resources\bin` resolved.

## 0.8.78 — 2026-12-07

- **Accented names survive a Windows download.** yt-dlp is a frozen Python binary and writes
  its output in the Windows ANSI code page, not UTF-8, whatever `PYTHONIOENCODING` says: the
  byte `0xE9` for "é". Decoded as UTF-8 that is a replacement character, so a download became
  `Jos� Feliciano` — in the library, in the filename and in the tag written later.
  - `core/ytdlp.js` now reads raw bytes and decodes strictly as UTF-8 first, falling back to
    cp1252 only when the bytes are not valid UTF-8, so Cyrillic and CJK output still decode.
  - Verified on Windows 10 with the real downloader: `4a6f73 c3a9 20 46…` ("José F…"), no
    replacement character; the same round trip produced `4a6f73 efbfbd …` before the fix.
  - Unit test covers ASCII, UTF-8 é/Céu, single-byte cp1252, and valid UTF-8 outside latin1.
- Console messages use ASCII hyphens: an em dash became `?` in a Windows log.

## 0.8.77 — 2026-12-07

- **An installation without the analyser says so.** `POST /api/analyze/run` used to answer
  `202 {started:true}` whether or not the interpreter existed: the button said "Analyzing N
  tracks in the background" and nothing ever happened. That is the state of any install without
  the venv, and it is how a Windows build will ship.
  - `/api/analyze/status` now carries `available` and `reason`; `run`, `tracks` and the
    single-track endpoint answer `409` with that reason instead of pretending to start.
  - Prep prints **BPM/key analysis is not installed on this machine** and hides its Analyse
    button; the playlist list still renders (an early return in that renderer also hid it).
  - The generic API error now carries the server's sentence, not just the status code, so every
    toast says why instead of "409".
  - `bin/props.mjs` asserts the refusal contract; `bin/props-dom.mjs` asserts the Prep line and
    the hidden button, and that a selection is `202` or `409` — never "started" with nothing
    running. Installing the analyser later flips `available` with no other change.

## 0.8.76 — 2026-12-05

- **Download to device (zip) works on a phone.** Two faults, both silent:
  - the browser fetched the whole archive into the page's memory and clicked a blob URL after
    an `await` — iOS refuses a download with no gesture left, and a 1.3 GB set cannot be
    buffered on a phone at all, so nothing appeared: no dialog, no progress, no error;
  - the server staged a full copy of the set in `/tmp` and ran `zip` before sending a byte, so
    even a working client waited minutes with no sign of life.
  - The client now clicks a plain same-origin link inside the click (no fetch, no blob), and
    the browser owns the transfer: its own progress, straight to disk.
  - The server writes the ZIP into the response as it reads the files: stored entries, CRC in
    a data descriptor, no temp copy and no `zip` binary. First byte now arrives in **3 ms**
    instead of after the whole archive was built. `CLUBINHO 2`: 66 tracks, **1.33 GB**,
    `unzip -t` clean, entries and playlist.m3u intact.
  - A playlist with nothing downloaded says so instead of saving a file that contains an error.
  - `HEAD` answers without building: availability is checked before the browser starts.
  - `core/zipstream.js` holds the writer; `bin/unit.mjs` streams two files and an M3U into a
    fake response and unzips the result.

## 0.8.75 — 2026-12-04

- **Change cover works from an iPhone.** The picker handed over the photo as HEIC, and the
  server cannot decode HEIC: it answered `400 that image could not be read`, so the cover never
  changed. The input now asks for `image/jpeg,image/png` (iOS transcodes for the picker), an
  oversized or unusual image is re-encoded through a canvas first, and a failure shows the
  server's own reason instead of "Cover upload failed".
  - Proven against the server: PNG `200 {"ok":true}`, HEIC `400 that image could not be read`.
- **The track menu stays inside what the screen shows.** It was clamped to `innerHeight`, which
  on iOS includes the area behind the browser's bars, so its first and last items fell off a
  short screen — "Change cover" was above the visible list. It now clamps to `visualViewport`,
  re-places itself when the toolbar collapses or the phone rotates, and `dvh` is the CSS
  fallback. `bin/props-dom.mjs` opens it at the bottom of a 390×480 screen and asserts both
  edges are visible and that a taller menu says it scrolls.

## 0.8.74 — 2026-12-04

- **A year is four digits, not `2026.0`.** A source handed back a float rendered as text and
  nothing normalised it, so the row, the metadata editor and the ID3 `TDRC` frame carried
  `2026.0` (and a full date would have carried `2026-01-09`).
  - `cleanYear` in `core/rowkey.js` is applied at `upsertTrack` — the one place every ingest
    path shares — and in the bulk metadata edit.
  - A boot repair rewrites years already stored that way (`[0-9][0-9][0-9][0-9].[0-9]*` or a
    date) to their first four digits, and logs how many it fixed.
  - `tagwrite` writes `TDRC` from those four digits, so a bad value can no longer reach a file.
  - `bin/unit.mjs` covers `2026.0`, `2026.00`, `2026.4`, `2026-01-09`, ` 1999 `, `26`, `nope`
    and 0, and asserts the written frame contains `2026` and not `2026.0`.

## 0.8.73 — 2026-12-04

- **A track that cannot play no longer stops the queue.** Three things stopped it: a row with
  no stored audio (it queued a download and then sat there), a run of failures, and the player
  bar printing `error: …` while nothing played.
  - A missing file still queues its download, and now the queue moves to the next track.
  - Five failed tracks in a row is treated as the source being down: playback stops and says
    so, instead of spinning through the library.
  - The failure counter resets when audio actually plays, not when `play()` is merely called.
  - Verified in the browser: a queue of `[no audio, owned, owned]` ends on an owned row with
    the queue intact.
- **One tap when the browser refuses to start audio.** A page nobody has touched cannot start
  sound by itself, and a remote cannot lend it a click. When a play is refused with
  `NotAllowedError` the device shows **Tap to start playback**; one tap resumes the queue and
  the pill disappears as soon as audio is running. Verified by forcing the rejection.
- Kids mode hides the remote bar and that pill: adult chrome, and its 32 px transport buttons
  are below the 44 px the kids page keeps.

## 0.8.72 — 2026-12-04

- **Removing duplicates can no longer delete the owner's music.** The tool merged a row into
  its keeper and then **unlinked the duplicate's audio file**, which no database restore can
  undo; and when both rows sat on the same playlist the entry was silently dropped.
  - It now skips any duplicate that shares a playlist with its keeper, and never unlinks a
    file: the row goes, the bytes stay. The answer reports how many rows were left alone.
  - The button, the list item and both confirmations say exactly that.
  - `bin/props.mjs` builds two identical rows on one playlist and asserts the tool deletes
    neither row nor entry and leaves both files on disk; it also asserts the plan actually
    reached them (`kept ≥ 1`), so the guard cannot pass by being skipped.

## 0.8.71 — 2026-12-04

- **The boot pass no longer re-folds every identity.** `backfillDupKeys()` recomputed the
  identity (`artist|title`) of *every* row, so rows deliberately distinct — a remaster, the same
  song on another album, a new download beside an older catalogue row — collapsed onto one key,
  and the merge that followed such a collision could delete the surplus rows **and the playlist
  entries pointing at them**.
  - It now names only rows that have no key, never rewrites an existing one, and gives a taken
    key a suffix (`… #2`) instead of claiming it. Nothing is merged at startup.
  - `core/rowkey.js` holds the two pure functions; `bin/unit.mjs` asserts a keyed row is never
    renamed, that a plan never repeats a key, and that a second pass asks for nothing.

## 0.8.70 — 2026-12-04

- **Choose what plays on the other device.** The remote bar gained **Choose**: pressed, every
  Play in the app — a row, a playlist, the radio — plays on the device that has the audio, and
  Play next / Add to queue queue there. Starting audio here ends the mode, and so does the other
  device stopping (its state goes stale after 30 s).
  - `POST /api/remote/command` accepts `load`, `queue-add` and `queue-next` with the rows to
    play, trimmed server-side to the fields the player reads (300 rows), plus a clamped index
    and origin. Unknown verbs and payloads without an id are a `400`.
  - The bar names the player (`· Mac`, `· iPhone`) from the platform, with no configuration.
  - Verified live: a phone in Choose mode started a track on the Mac (origin `phone`) and
    queued another; both landed on the Mac.
- **A list that ends keeps playing similar tracks.** The continuation seeds from what actually
  played rather than the last row of the queue, tries the recent tracks if that seed has
  nothing new, and falls back to `/api/recommend`; only a library with nothing similar stops.
  Verified by firing `ended` on the last row: queue 2 → 17 and the next track started.
- **A reload no longer hands the transport away.** A device that played in the last ten
  minutes comes back as the player, paused, so a remote's Play starts its queue again.
- The queue is saved after Play next and Add to queue, which it previously was not.
- `bin/props.mjs` asserts the remote round-trip, the refusal of an unknown verb, and the
  trimming and index clamp of a `load`.

## 0.8.69 — 2026-12-04

- **A remote for the device that is playing.** When another device owns the audio, this one
  shows a bar with the track and previous/play/pause/next; the player applies them within two
  seconds. The server carries only the last state and a 40-entry command list, in memory.
  Verified with two browsers: remote pause stopped the player, remote next advanced it.

## 0.8.68 — 2026-12-04

- **A queue can be cleared.** **Clear** next to the queue count drops everything waiting, keeps
  the track that is playing, and stops at the end of it instead of letting the radio refill the
  queue. Verified: two queued → Clear → zero waiting, the current track still playing.
- **Listener mode keeps the Spotify playlist import.** Only the file import stays DJ-only.

## 0.8.66 — 2026-12-01

- **Screenshots are current again, from a demo library.** `bin/demo-shots.mjs` builds a
  fictional six-album library in a temp home (generated covers, silent audio, plays, likes,
  three kids lists), boots a core against it on its own port and photographs the real views:
  home, library, prep, album, kids and a playlist on a phone. The README shows all six. The
  script refuses to run when `MUSICFY_HOME` is set, so it cannot photograph a real library.
- **Sizes read in the unit that means something.** A 115 MB library said "0.0 GB"; it says
  "115 MB" now (B, KB, MB, GB, TB).
- **A phone track row is two lines.** Analysed tracks carried a BPM/key line that made those
  rows taller than unanalysed ones; the BPM line is desktop-only, next to the genre chip.

## 0.8.65 — 2026-12-01

**The art track, not the music video.**

- The automatic search asked plain YouTube, which buries the official art track under the
  music video: "Galopa" resolved to a 219 s video of the same song with an intro. The retry
  path now asks **YouTube Music first** and accepts a candidate only by the same rules
  (title, artist, length within 2% or 3 s), so the 150 s art track wins and the video never
  enters the library. Unit test: with both candidates present, the art track is chosen in
  either order.
- Verified on this track with chromaprint against the catalogue preview: the 149.7 s file
  scores **93.9%**, the 219 s video **83.6%**, an unrelated track **55.4%** — the file in the
  library is the single.
- The video file was left on disk as an orphan when it was replaced; it is removed, and the
  single is stored under the clean name. A hand-picked source still replaces the existing
  file even at equal quality (0.8.64).

## 0.8.64 — 2026-12-01

**A download is now this recording or nothing.**

- Reported: "Galopa" by Sam i, Baby Tate, Mc Rd kept arriving as the wrong audio. Measured:
  the file is **145.16s** while the single is **149.71s**, and its spectrum against the
  catalogue preview correlates at **0.47** (a different recording, not a different master).
  The download path asked the downloader for "the first result" of a search and checked only
  the length floor — so any same-title video by any uploader was accepted.
- The search is listed first and one candidate is chosen by rule (`chooseSource`, seven
  assertions): the title must match, the artist must appear in the title or channel unless the
  channel is the label ("X - Topic", "XVEVO"), the length must be within **2% or 3 s** of the
  catalogue, and an unrequested version marker (cover, karaoke, sped up, slowed, live,
  instrumental) is refused. Nothing qualifies means **no audio** and a job message that names
  the closest candidate, not a silent wrong track.
- The post-download gate matches: a file 69 s longer or 4.7 s shorter than the catalogue is
  rejected with "wrong length" instead of entering the library.

For this track the search finds one plausible source, **219 s "Galopa (with Baby Tate and Mc
Rd)" on Sam i's channel** — 69 s longer than the single, probably a video with an intro. The
app will not guess: if that is the right audio, pick it from Search and download the source
you choose.

## 0.8.63 — 2026-12-01

**The A&R shelves said "Because you play DAVI" and were all funk. Two separate causes.**

- **The seed was the wrong artist.** `artistSearch` took the best fuzzy match, and "DAVI" (the
  electronic producer, 4 tracks in the library) matched **"Mc Davi"**, a Brazilian funk MC.
  Every related artist and every track under that shelf came from him. An artist search now
  requires an exact normalised name match; no match means no shelf for that seed. Unit-tested
  with the exact failing pair.
- **The outside shelves never read "keep out of picks".** `/api/discover/outside` had no
  reference to `taste_avoid` at all: seeds, related artists and songs are filtered now. The
  same list also filters the mast's "this hour" artist and the "More from artists you play"
  rail, which had the same hole. When every seed is excluded the shelf is empty, which is the
  honest answer.
- One thing to say plainly: the saved exclusions on this library are
  `pop, reggaeton, latin, emo, EDM` — **funk is not in the file**. If it was typed and not
  saved, this release would have filtered seeds and songs matching it, but it would not have
  fixed the shelf on its own: "Mc Davi" tracks carry no metadata that says funk. The wrong
  seed was the reason.

## 0.8.62 — 2026-12-01

- **Rails scroll sideways only.** `overflow-x: auto` also turns on the vertical axis, so a
  diagonal swipe inside a card rail moved it a few pixels down and then chained the gesture
  to the page. The rails have `overflow-y: hidden` and contain their own overscroll; measured
  `scrollHeight == clientHeight` on the home rails. Property: a rail may not have a vertical
  axis.
- **Batch analysis.** A selection carries **Analyze** next to Edit album, a playlist's ⋯ menu
  carries **Analyze BPM & key**, and `POST /api/analyze/tracks { ids }` answers 202 at once
  and runs the pass in the background (the status endpoint already drives the meter).
  Property: three ids must be accepted in one request.
- **A downloaded track is named after the artist and the song.** yt-dlp hands over a video
  title and an uploader; the old path wrote both straight into the library, so titles read
  "Artist - Song (Official Video)" and the artist — and the album — could be an account name.
  One rule now decides (`core/meta.js`): a channel that states the artist wins ("X - Topic",
  "XVEVO"), then an "Artist - Song" title is split, a real artist is kept, and a handle is
  never promoted to artist (an empty artist is honest and repairable). The file is renamed
  `Artist - Title.ext`, which is what rekordbox and a CDJ display, and the album field is no
  longer the artist field. Five unit assertions cover the exact shapes that were reported.

## 0.8.61 — 2026-12-01

- **"More from artists you play" is no longer one artist five times.** The query returned the
  unheard tracks of every artist you play ordered by how recently the file arrived, so the
  artist with the most backlog filled the rail (five Meshu ggah covers in a row). The rows are
  ranked inside each artist now (`ROW_NUMBER() OVER (PARTITION BY artist)`) and the rail takes
  the first pick of every artist before anyone gets a second: measured on the live library,
  **24 rows, 24 artists, 6 different artists in the first 6 cards**.
- Property: no artist may appear more than twice, and the first rows must not repeat an artist.

## 0.8.60 — 2026-12-01

- **The library opens on the newest download, and remembers the order you choose.** The sort
  was a local variable reset to the load order on every visit, so nothing you picked ever
  survived. It defaults to `owned_at` descending — the moment the file arrived, not the
  moment the catalogue row was created — stored in `mf-songs-sort`, and a header click writes
  it. Playlist detail keeps its order the same way (`mf-pl-tracks-sort`, still defaulting to
  the playlist's own order).
- `/api/tracks` now carries `owned_at` (`files.added_at` of the owned copy, from the join it
  already had — no extra query). A mirrored track has none, and the comparator sinks empty
  dates instead of turning the column into text.
- The DATE ADDED header sorts by `owned_at`, which is what "most recently downloaded" means.
- Property: the library opens on the newest download, a header click is stored, and the order
  survives a reload.

## 0.8.59 — 2026-12-01

- **The sidebar's sort no longer clips its own label.** The filter and the sort shared one
  272px row, so the select was 117px wide for a 133px label and "Recently updated" read
  "Recently update". Each control takes the sidebar's width now; the longest option needs
  126px and gets 255px.
- New property: a sort control must be at least as wide as its longest option plus padding
  and arrow — measured on the sidebar select and the Playlists toolbar, so a longer label
  added later fails the build instead of clipping.

## 0.8.58 — 2026-12-01

- **Prep has the filter too.** Its crates are a list like any other, so the same 46px field
  sits under the hero; typing narrows the crates (accent- and case-insensitive), a name that
  matches nothing says so, and the caret lands in the field on a desktop. It filters what is
  **drawn**, never what an export contains: "Build USB library" still means every DJ set.
  Measured: `aurora` → 1 crate, `club` → 2, `zzz` → the empty line.
- Property: `prep can be filtered like every other list` (field ≥44px, narrows the rows, an
  existing name is not reported empty, a missing one is).

## 0.8.57 — 2026-12-01

**The mast fact rotates, the model can pick it, and the fallback is the real thing.**

- The fact used to alternate two kinds by day and name the first row of an unordered query.
  That row never moved, so "This hour sounds like Raxon" came back every other day for weeks.
  The kinds are typed now — what just played, this hour's artist, owned and never played, an
  album off for weeks, what arrived this week — and a fixed ring rotates one per day
  (`core/greeting.js`, two unit tests: no two days in a row repeat, four days cover all
  kinds, a kind the library cannot offer is skipped).
- **The model chooses, in the background.** When one is configured the server asks it to pick
  among those candidates for the current day and hour, and keeps the answer. The greeting
  never waits for it: the request is answered in ~70–185ms, and the pick is used from the next
  load in that hour. Any failure, timeout or nonsense answer falls through to the ring, which
  is already a good line. The model never writes the sentence — the page does, so the text
  stays in the interface language and the button can never promise something else.
  One property covers all five kinds: sentence and action render, and pressing the fact
  queues tracks.
- **The Kids playlist picker no longer scrolls sideways.** `overflow-y: auto` also switches on
  the other axis, and the grid column was sized to max-content, so a long name made the list
  wider than the card: names were scrolled off to the left, leaving a row of numbers. The
  column is `minmax(0, 1fr)` and the horizontal overflow is off. Measured: 324px of content in
  a 324px box.

## 0.8.56 — 2026-12-01

**Settings spacing is one rule, measured, and enforced by a test.**

- The gap under a paragraph was decided by whichever element came next: the same
  note-to-field pair measured **0px** under "Connect a device" (the address sat on the
  paragraph), 8px in Mode, 10px in a label, 12px before a row, 14px before a text field.
  Settings now owns space in one direction — heading 10, note 10, field or row 12, actions at
  the foot — so every card measures the same. Verified at 1440 and 390: **no gap outside
  10/12** in any card.
- The address rows are what exposed it: a paragraph pressed against the first URL. They are
  44px rows with a **COPY** label, and the standalone "Copy address" button is gone.
- New properties: `settings cards keep one vertical rhythm` (every sibling gap must be the
  one the doc declares), `the search index holds every track and finds each one by its own
  title`, `playlist positions are unique and never negative`.
- **Counterexample to one of my own assumptions:** I asserted playlist positions are dense
  (0..n-1). They are not — 20 playlists have holes because removing a track does not renumber
  the rest, and the app orders by position, so holes are harmless. The property now asserts
  what is actually required (unique, non-negative) and the guess is recorded here.

## 0.8.55 — 2026-12-01

- **The filter lights up when you arrive, like Search.** Library, Playlists, a playlist and
  Liked Songs put the caret in their field on a desktop, so the accent ring says where typing
  goes. On a phone they still do not: a keyboard that opens by itself covers the results, and
  that was a deliberate change earlier.
- **The addresses under "Connect a device" are rows, not text that happens to be a button.**
  Each one is a 44px target with a **COPY** label; the standalone "Copy address" button is
  gone (it was the same action as the first row). The focus ring a tap produces now sits on a
  visible control instead of around a line of text.
- Two properties: the caret lands in the field on a desktop and never on a phone; every
  address row is at least 44px with a copy label.

## 0.8.54 — 2026-12-01

- **A playlist can be added to the queue.** Its ⋯ menu has **Add to queue** next to Play: the
  rows are appended to the end of what is playing, the queue is persisted as usual, and the
  player prefetches the next one. Rows with no audio are not queued — they would be skipped
  one by one at play time and the count would be a lie. Measured on a 100-track playlist:
  **88 queued, 12 without audio**, toast says both numbers.
- New DOM property: the menu entry must exist, clicking it must append exactly the playable
  rows, and the queue must be written to storage.

## 0.8.53 — 2026-12-01

- **Every list of tracks can be filtered now, not just the library.** A playlist (98 tracks)
  and Liked Songs had no way to narrow; both carry the same field the library uses, 46px,
  same place and shape. The playlist shows "N of 98" beside the view switch; the field is
  accent- and case-insensitive, so "bjork" finds "Björk".
- **Playlists has its field on desktop too.** It existed only under 920px, because the
  sidebar had one; the page keeps its own at every width, as Library does. The two share one
  value, so filtering in the sidebar and filtering the page are the same action.
- New DOM property: a playlist and the liked list must carry a ≥44px filter, it must narrow
  the rows, and the playlist must report "N of M".

## 0.8.52 — 2026-12-01

- **Kids mode never opens on the icon rail.** A session that had the sidebar collapsed got
  Kids in 68px: the cover collage became two stacked thumbnails and "53 songs · 3 lists"
  wrapped one word per line. Entering Kids now expands the rail and hides the collapse
  control; leaving restores what you had. The 68px rail is an adult power feature, and the
  child's rail carries covers, a count and words.
- New DOM property: Kids mode must not be collapsed, must be either no sidebar (phone) or at
  least 240px, and must not show the collapse control.

## 0.8.51 — 2026-12-01

- **An update no longer dies on a moved release tag.** `git fetch --tags` refuses when a tag
  exists with a different value, so a re-tagged build left the VPS stuck on the previous
  version with "would clobber existing tag" — invisible, because the updater's output was
  swallowed by the deploy script. The fetch passes `--force` now, which is what a release
  that was rebuilt needs.

## 0.8.50 — 2026-12-01

**Search stopped paying for the library it was not using, and every fixed bug became a test.**

- **`GET /api/search?q=`** answers from the FTS index (prefix per term, same row shape as
  `/api/tracks`). The Search page calls it instead of downloading ~1 MB of library to scan
  in JavaScript: click Search → first result **812 ms → 104 ms** (measured in-page, 390px),
  and the payload for that page went from **999 KB to ~3 KB**. If Library already loaded the
  rows in the session, the in-memory scan is still used, so nothing got slower.
- The 350ms typing pause existed to protect an external call that is no longer on this path;
  it is 90ms now, and a late answer can never paint over a newer query.
- **`bin/props.mjs` — 14 property tests** over a copy of a real database (schema invariants
  with no server) and a hermetic core on a random port (behaviour through the same HTTP API
  the UI uses). They encode the bugs this app has already paid for: `track_stats` must equal
  a recomputation, `dup_key`/`uid` must be unique, a playlist id must never parse as a
  number, filters must fail closed, recommendations must not cross into children's music,
  discover rails must keep their contract, like is idempotent, deleting a track takes its
  stats and playlist rows with it, and no endpoint may hang or 500 on garbage.
- **`bin/props-dom.mjs` — 5 DOM properties** in a phone viewport: the filter is the first
  control and the same size on every page, the view switch is the last control on the right,
  a playlist row and a track row are the same row, nothing scrolls sideways, and Kids mode
  keeps 44px targets with no adult chrome. **It found a real one:** "See all" in the child's
  section headers was a 15px tap target — it is 44px now.
- **`bin/bench.mjs` / `bin/bench-ui.mjs`** — the numbers above are reproducible: server
  paths (boot, `/api/tracks`, greeting, discover, recommend) and the browser paths a person
  actually waits for.
- One counterexample found and left visible: track 1932 is a 131 KB MP3 that `ffprobe`
  cannot open, still marked as owned audio. The rule is "bad file, keep the track row", so
  the file row is the thing to drop — that is a decision for the owner, and the property
  fails if another one appears.

## 0.8.49 — 2026-12-01

A consistency sweep across the list pages. Every item below was measured on a phone (390px)
and a desktop (1440px), not eyeballed.

- **The view switch is in one place.** It had four homes: inside Library's filter row, next
  to Sort on Playlists, in Prep's hero tool row, and between a playlist's action buttons.
  Every page with a list now uses `.list-bar`: filters/sort left, count and view switch right.
  Measured: switch at 16px from the right edge and 46px above the first row on Library,
  Playlists and playlist detail. (On a playlist the ⋯ menu had also been pushed into the
  middle of the row by the "Download N" button; the menu is last again.)
- **The count moved next to the switch** (it was a separate line under the toolbar on
  Playlists, and inside the filter row on Library). One `.meta-line`, same position.
- **Two card grids, one geometry.** Library's grid was `minmax(150px)` with a 14px gap;
  Playlists' was `minmax(168px)` with 16px. In the same window they produced different column
  widths. Both are now `150/16` on desktop and `132/12` on a phone — measured 6 × 172px on
  both at 1440, 2 × 173px on both at 390.
- **A playlist filter that matches nothing says so.** It showed only the Liked Songs card,
  which read as an answer. The filter now applies to that card too, and an empty result gets
  the same `.empty` line Library has.
- The playlist ⋯ menu is the last control in its row again.

Left deliberately different, with the reason: a playlist card carries a surface and padding
while a song card is a bare cover (the playlist card is a container, the song card is
artwork); Playlists has a sort control because its order is a stored setting, while both
track tables sort from their column headers; each page's actions differ because the actions
differ.

## 0.8.48 — 2026-12-01

- **Re-sync a Spotify playlist.** A playlist imported from Spotify now has **Sync with
  Spotify** in its ⋯ menu: it re-reads the upstream list and appends the tracks that were
  added since the import. It never removes anything — a track that left the Spotify playlist
  may already be downloaded and in a crate, and deleting it is not a sync. Measured on a real
  playlist: 89 → 99 tracks, 10 added; a second run adds 0 and changes nothing.
  - The playlist remembers the URL it was imported from (`playlists.source_url`, schema 12),
    so an album id is not mistaken for a playlist id.
  - The sync runs in one transaction: a Spotify error leaves the playlist exactly as it was.
  - Found on the way: `upsertTrack` could hit `UNIQUE constraint failed: tracks.uid` when a
    row's `dup_key` had been recomputed by a metadata repair but its uid still matched the
    literal artist|album|title. It now resolves that row instead of failing.
- **Show in Finder.** A downloaded track has **Show in Finder** in its ⋯ menu (desktop app
  only). The core answers where the file is (`GET /api/tracks/:id/path`), and the app maps a
  host path (`/media/<user>/<share>/…`) to the same share mounted here (`/Volumes/<share>/…`).
  A remote file that is not reachable from this Mac says so instead of opening an empty
  folder; the bridge refuses anything outside the home folder or a mounted volume.
- **A page's filter is in one place.** It was after the browse chips on Library, before the
  actions on Playlists, and under a sentence on A&R. Every page with a filter now starts with
  it: full width, 46px, 14px radius, 18px under the bar — measured identical on Library,
  Playlists, Search and A&R. A&R's one sentence moved under the field as a hint.

## 0.8.47 — 2026-12-01

- **A playlist row and a track row are one row now.** They were built separately: the
  playlist list used a 40px cover, a 13px title, a 6px gutter and 8px padding, while the
  track list used 46px, 14.5px, a 12px gutter and 6px. Side by side they read as two
  products. Measured on a phone before and after: row 57 → 59px, cover 40 → 46px, title
  13 → 14.5px, play button x 22 → 28 — now identical to a track row down to the pixel.
- **The 6px that kept them apart was an empty column.** `.tno` had `min-height: 52px` on a
  phone to make the play button hittable, but the button already carries a 44px hit area
  through its own `::after`. The min-height only made every track row taller than every
  playlist row.
- **A phone row is two lines.** The genre chip was a third line on track rows only, so the
  two lists could never line up. It is desktop-only now; genres are still reachable from
  the Genres filter.
- Hairlines separate rows where there is no hover (a phone); on a desktop both lists
  separate rows with the hover wash instead.

## 0.8.46 — 2026-12-01

- **The keyboard no longer opens when you switch tabs.** Search, A&R and the child's search
  focused their field on render, so on a phone the keyboard covered the results you had just
  asked for. The field takes the caret only on a device with a fine pointer (a desktop);
  on a phone the keyboard is opened by tapping the field.
- **Playlists have a search on a phone.** The filter lived in the sidebar, which is hidden
  below 920px, so the Playlists page had no way to narrow a list of 59. The page now carries
  the same filter, and both fields write to one value: typing in either filters the grid and
  the sidebar together. It also fixes a desktop bug — the sidebar filter narrowed its own
  list but not the playlist grid.

## 0.8.45 — 2026-12-01

- **The greeting no longer collapses at middle widths.** The mast was a flex row with two
  fixed neighbours (the cover shelf and the Flow button), so the copy was squeezed to the
  width of one word at ~1100–1300px — the greeting stacked as "Late / one, / Røg3r" with the
  fact in five lines. It is a grid now: the greeting takes the width the type leaves, and
  below 1120 — where a 292 button no longer leaves the greeting 430 — they move under it as a
  row of buttons. Measured at 1512,
  1440, 1360, 1300, 1281, 1120, 940, 768 and 390px: one line for the greeting, no clipped
  text, no horizontal overflow.
- **The shelf asks the card, not the window.** It shows when the mast has 1020px inside
  (container query), four covers at 56px, so it can never be the reason the greeting is
  narrow. Hidden below that.
- **The child's name is accent-coloured in Kids mode**, as it is on Home and in the
  onboarding preview; it was the one greeting that set the name in plain white.
- The 1360px breakpoint is gone and the old 1120px one has a reason again: above it a 292
  button fits beside a 430 greeting; below it the actions move under the copy. With the
  container query on the shelf that is one rule per state instead of three overlapping ones.

## 0.8.44 — 2026-12-01

- **The mast has a shelf**: the five covers of what this listener actually plays, most played
  first, in the space the greeting and the buttons left empty. Hidden under 1000px, where
  there is no space to give.
- **Performance 1.3 is in.** `track_stats` (schema 11) is a materialised row per track —
  plays, last play, owned, liked, playlist count — kept true by triggers on `listens`,
  `likes`, `files` and `playlist_tracks`, so a bulk import and a future endpoint cannot drift
  it. Verified on the live library: 2,547 tracks, 2,547 rows, **0 rows disagreeing** with the
  source tables, 0 tracks without a row.
  - `recommend` reads it instead of three correlated subqueries per track, seeds its graph in
    two queries instead of eighty, derives the profile from one pass over the plays, and caps
    the candidate pool in SQL. **367 ms → 23 ms at 100k** (`bin/perf.mjs`, budget 30).
  - `mood.select` and `/api/discover` read the same stats: no more per-row counts on the
    Home path.
  - The profile aggregate is cached for 60 s — it changes at most once per play, and the
    greeting, rotation and A&R were each walking the same plays.
- The migration backfill uses four grouped scans, not four correlated subqueries per track
  (400,000 index lookups at 100k).

## 0.8.43 — 2026-12-01

- **The greeting's fact wraps instead of being cut.** On a phone the line was forced to
  `nowrap` with `overflow: hidden`, so "…Play this hour" was clipped mid-word. It is a flex
  row that wraps now: the sentence on one line, the action under it, nothing hidden.
- **The name in the greeting is accent-coloured**, matching the onboarding preview. It was
  the only place the name was set in plain white.

## 0.8.42 — 2026-11-30

Performance P0, measured on the live library and on a seeded 100k database.

- **Cover warming was not slow, it was dead.** The query named `tracks.track_id`, a column
  that does not exist; SQLite resolved it to the outer `files.track_id`, so `NOT IN` was always
  false. It scanned the whole table (923 ms at 2.5k tracks) and returned zero rows: no cover
  was ever warmed from a file. Rewritten with `NOT EXISTS` (1.3 ms at 2.5k, 22.9 ms per 100-row
  batch at 100k), batched, and off the boot path.
- **`cover_checked_at`** so a file with no embedded art is asked once, not on every boot. A
  re-registered or replaced file clears it. Verified: 13 tracks without art, all checked.
- **Boot no longer scans the library before answering.** `backfillDupKeys` and the genre
  passes moved after `listen`, each in one transaction, so a failure rolls back instead of
  leaving half-written rows.
- **SQLite tuned**: `synchronous=NORMAL` (WAL keeps a commit durable against a crash), 64 MB
  page cache, 256 MB mmap, in-memory temp store.
- **Indexes** on `has_art`, `genre_family`, `bpm`.
- **The mast does not wait for the weather.** `/api/greeting` was 1.3 s because it awaited
  `open-meteo`; it now serves the cached line (or none) and refreshes in the background.
- **`/api/greeting` 1.34 s → 0.05–0.12 s.** Beyond the weather await, `localHour()` built a new
  `Intl.DateTimeFormat` for every listen, twice per request. One formatter now.
- **Two invariants the rewrite exposed were repaired**: a swallowed failure in the cover
  UPDATE could re-select the same row for ever (it now stops and logs), and a duplicate merge
  cascaded away the child's `kids_listens` rows instead of moving them to the kept track.
- `bin/perf.mjs` seeds 100k tracks and measures the queries: warm batch 22.9 ms, keyset page
  8.2 ms, dupkey scan 61 ms. The old warm query does not finish at 100k, which is why it is
  skipped there.

## 0.8.41 — 2026-11-30

- **Kids home is not an empty page with a name on it.**
  - The rail no longer repeats the name the mast already says. It carries her music: four
    covers and `53 songs · 3 lists`, over the aurora.
  - **Your lists is three across** (`auto-fit minmax(300px, 1fr)`), so the third card sits in
    the first row instead of alone under a 500px hole.
  - **An album card says who it is**: `Bebefinn · 1 track`, not `1 track` five times in a row.

## 0.8.40 — 2026-11-30

- **Pressing the greeting plays.** "Dig one out" responded "Nothing playable in the queue.
  Download some tracks first." because the server handed the page bare `tracks` rows: the
  player decides what it can play from `owned`, `streamable` and `rung`, and those were
  missing. The greeting now returns the same row shape as every other list. Verified: the
  click builds a queue of 10 and starts `Polynation, Marlon Penn — Sufi Pt II`.
- `bin/smoke-touch.mjs` presses the greeting and asserts a queue and a current track, so a
  fact that cannot play fails the build instead of the owner.

## 0.8.39 — 2026-11-30

- **The kid's mast says something about her.** It read "You left off on 'Free'." — the adult
  line with a different name on it. It now leads with what she has been playing this week
  (`We Get Sprunki, 3 times this week`), falling back to how much she has not heard yet
  (`14 songs you have not heard yet`), then to a plain count.
- **The lucky song moved into the mast** instead of a card below it: a cover, the label and
  one accent play, next to Mix it up. The mast is the fun zone, not a header with a caption.

## 0.8.38 — 2026-11-30

- **The greeting's copy, and its language.** "Play a stranger" read like a dating app. The
  actionable facts now say:
  - `1,280 of your 2,529 tracks have never been played.` → **Dig one out**
  - `This hour sounds like Ness.` → **Play the hour**
  Both sentences are now written by the page, not by the server: they arrived in English on a
  Portuguese interface because the server composed them. The server ships numbers only
  (`kind`, `never`, `total`, `artist`), the page phrases them in the interface language.

## 0.8.37 — 2026-11-30

- **The greeting under the name is now a fact you can press.** The mast already rotated
  observations; the two that can be acted on now alternate by the day and become the control:
  - "At this hour you play {artist}." → plays the tracks you actually play at this hour.
  - "1,280 of 2,529 tracks never played." → plays ten of them you have never heard.
  A fact with no action still renders as text, and a session that just played something keeps
  the "you left off on" line. Measured payload: `kind: stranger`, 10 tracks starting with
  Polynation, Marlon Penn — Sufi Pt II" — and `1280 of 2529 tracks never played`.
- **Kids home has a lucky song of the day.** One track from her own lists, chosen by the date
  and preferring what she has not heard, with a cover and one 44px play. Same pick all day, so
  the household can all get it. Measured: unplayed track, 14 in the pool.
- **An update shows up by itself.** Six seconds after boot the app asks the update endpoint
  once; if the server is behind or waiting for a restart, the Settings gear gets a dot and the
  state stays in memory for the Settings page. No dialog, no banner, nothing that interrupts.

## 0.8.36 — 2026-11-30

The two adult leaks in Kids mode, and the kid scale, from the 0.8.35 audit.

- **Kids mode hides the adult playlist tools.** `body.kids` hid `.slib-label` and `.slib` but
  not `#slib-head`, `.slib-tools` or `.slib-add`: "New playlist", "Import Spotify playlist",
  the filter and the sort sat in the kid rail with no list under them.
- **Kids mode hides the Settings gear.** It was visible on desktop Kids and dead, because
  `nav()` forces the kids view; the rail's Grown-ups is the exit.
- **A kid's action is 44px, the primary 48**, and the back control is 44 instead of 13px text.
  Play all/Shuffle were smaller than the adult button while sitting on the biggest page.
- **The bottom bar keeps the tab that opened a detail**, instead of falling back to Home while
  the rail said Lists.
- **The queue's empty state speaks to the device it is on**: long-press or the ⋯ menu on a
  touch pointer, right click on a mouse.

## 0.8.35 — 2026-11-30

- **Settings moved to the top bar**, next to the queue icon, and out of the rail. It is one
  icon in the cluster you already use for search, downloads and the queue; the rail ends at
  the playlist list again. On a phone the bottom bar keeps its own Settings tab, so the top
  bar does not grow a fourth icon.
- **Top-bar icons say their name on hover**, in the app's own tooltip rather than the OS one
  (`Search everything ⌘K`, `Downloads`, `Queue`, `Settings`), and they still carry `title` and
  `aria-label`.

## 0.8.34 — 2026-11-30

- **The sidebar's playlist filter and sort are back.** They were never removed on purpose:
  `renderSidebar()` appended the filter, the sort and the two add buttons to `#slib`, and then
  `renderSlibItems()` cleared `#slib` to draw the list, destroying them a millisecond later.
  The tools now build into their own `#slib-head` above the list. The audit never asked for
  their removal; this was a bug, not a decision.

## 0.8.33 — 2026-11-30

- **Music that belongs to a kids playlist is out of the adult discovery rails.** "Fresh in
  your library" and "More from artists you play" are built from owned tracks; anything that
  arrived inside a playlist marked for kids showed up there. Measured on this library: 7 of
  the 12 newest owned tracks were hers, so most of the "fresh" row was her music. All three
  rails now return 0 of them.
  - `bin/smoke-touch.mjs` asserts it, and the playlist counts and "Your playlists" row already
    excluded kids playlists.

## 0.8.32 — 2026-11-30

- **A kids playlist no longer walks into adult songs when it ends.** `continueQueue` asks
  `/api/radio/<last track>` for more of the same, and that endpoint filled its queue to fifteen
  from the whole owned catalogue. When the child's list ran out, the next track came from the
  adult library. A kids session (`mf_kids=1`) now builds the radio from tracks that belong to
  kids playlists only: same family first, then the rest of the child's playlists, so the queue
  keeps going instead of stopping.
  - Measured with the kids cookie: a kids seed returns 18 picks, all of them in kids
    playlists; an adult seed with the kids cookie returns 15 picks, all kids; an adult session
    is unchanged.
  - `bin/smoke-touch.mjs` asserts that an adult seed under the kids cookie returns nothing
    from outside the kids playlists.

## 0.8.31 — 2026-11-30

- **The "THIS LIBRARY" label no longer collides with the Mode card.** The rule carried
  `margin: 6px 0 -2px`, so the label's line box ended 2px *inside* the card and the border
  was drawn across the last two pixels of the text. Measured `gap: -2px` at every width; it is
  `+10px` now, and `bin/smoke-touch.mjs` asserts the label clears the card by at least 6px so
  it cannot come back silently.

## 0.8.30 — 2026-11-30

- **"Use in Kids Mode" works on a phone.** The sheet had its own 350ms guard so the lift of a
  long press would not trigger an item that had just appeared under the finger. That guard
  also swallowed a deliberate tap 120ms after opening: measured on a touch context, tapping
  the dots and then the item produced no request at all. `longPress()` already suppresses the
  lift's click at its own element, so the second net is gone and a fast tap lands.

## 0.8.29 — 2026-11-30

- **Settings no longer opens with a sentence about itself.** "You, the library, the model
  endpoint and how downloads behave." restated the page title, the same filler the Playlists
  page had.
- **The model endpoint card is a control again, not an essay.** Five paragraphs of
  explanation sat between the heading and the first field; the card now opens with one line
  and the status, and the explanation is one collapsed line: "How this works".
- **The mode row stacks on a phone.** Title on its own line, Listener/DJ beneath it, instead
  of the switch being pushed to the far edge with a dead gap in the middle.
- **The window fits the screen it opens on.** It was created at a fixed 1360x900; on a 1080p
  display with the menu bar and Dock that put the player bar under the Dock and the window
  off the bottom edge. It is now clamped to the work area and centred.

## 0.8.28 — 2026-11-30

- **The Settings row in the rail spans the rail.** It was a 114px stub under a full-width
  rule while every other row is 247px wide, so it read as an object parked below the playlist
  list rather than the last entry of the sidebar. Same fix for the Grown-ups row in kids mode,
  and the rule above it is inset like the rows instead of running edge to edge.

## 0.8.27 — 2026-11-30

- **The recommendation stopped repeating itself.** Three causes, all in `recommend.build`:
  - The seed list had **no ORDER BY**, so the same arbitrary forty tracks seeded the
    co-listening graph on every call. It is ordered by most recently played now.
  - A track played **once** in the window was allowed back into the list; anything heard in
    the last 14 days is excluded now, not just repeated tracks.
  - The output was a pure sort, so identical input gave an identical list. A `seed` now
    multiplies each score by 0.8–1.2 and re-sorts: a refresh cuts a different list from the
    same quality pool, while a weekly playlist (no seed) stays stable.
- **The profile is no longer decided by the last few tracks.** Families and tempo now read a
  90-day window with each track capped at three plays, and the top **three** families are
  scored rather than only the dominant one. One track on repeat was setting the BPM and the
  family for the whole page.

## 0.8.26 — 2026-11-30

- **An action no longer throws you back to the top of the page.** Every re-render replaced
  the scroll container, so renaming a playlist, saving a card or any task that refreshed the
  view put you at the top of it. `refreshView()` now keeps both scroll containers (the page
  and the Songs list) across the swap, including renders that wait for data, and the playlist
  rename goes through it instead of rebuilding the page directly.

## 0.8.25 — 2026-11-30

- **The Playlists page has a header instead of three labels and a sentence.** It opened with
  "Listening lists and DJ sets, ordered and ready to open." — a line that restates the page —
  then two more "Playlists" headings, three buttons of equal weight with Upload as the
  primary on a page about playlists, and five sort pills on their own row.
  - One control band: **New playlist** (primary), Upload track, From most-played on the left;
    sort and the view switch on the right.
  - One line of facts under it: `58 playlists · 42 DJ sets`.
  - Sort is one select, not five pills, and stays in step with the sidebar's sort.
  - The duplicate section heading is gone; the topbar already names the page.
- **Cards say what a list is, not what it is not.** Every listening playlist carried
  "· listening"; now only DJ sets carry a "· DJ" mark, which is the distinction that changes
  whether Prep touches it.

## 0.8.24 — 2026-11-30

- **Building a USB library no longer freezes the server.** The tree was copied with one
  synchronous call per file; on a 5 GB crate that is thousands of blocking copies before the
  zip even starts. Copies are asynchronous now, yielding every eight files, so the library
  keeps answering while it builds.
- **Two long Settings cards span the row** (model endpoint, maintenance): with Connect a
  device and This app hidden in client mode they sat alone and left half a row empty.

## 0.8.23 — 2026-11-30

- **The rest of the audit's design list.** Settings cards stretch to their row and put the
  action at the foot, which closes the holes the audit measured (330px, 443px between
  paired cards). A clean card shows no Save at all, keeping the space. Reset keeps two
  signals instead of four: the red dot and the red action, not the border tint too. The
  Settings icon is a gear, not the two-knob glyph that read as a sun at 22px. Songs has its
  own toolbar class instead of borrowing `.lib-actions` (DESIGN §11 rule 1). DESIGN.md now
  matches the code: one accent marker plus red, and the layout it actually implements.
- **Settings is grouped**: This library, You, Playback, Library, About, with Connect a device
  and This app moved up next to the mode.
- **Client:**
  - Connect probes the new library before destroying the window that works; a typo or a
    sleeping server no longer costs the page you were on.
  - The server sends `x-musicfy-version`; a page served from the service-worker cache that is
    older than the server reloads once.
  - Only the page whose origin is the connected library may ask for a drive write.
  - Archives are checked for absolute paths and `..` before extraction.
- `i18n-check` runs in both CI workflows.

## 0.8.22 — 2026-11-30

- **A renamed set or track no longer leaves a dead path on the drive.** `MUSICFY-SETS.json`
  now records the relative path of every track it wrote, and an update posts that manifest to
  the server: the rebuild keeps the paths that still match and copies any file whose path
  moved, so a rename travels with the database instead of pointing at nothing.
  - `desktop/usb.js` verifies every path in the new manifest exists after extraction, and
    restores the previous `export.pdb` if any is missing.
  - A drive written by an older version has no paths recorded; the app refuses and asks for
    one Build USB library rather than risking it.
  - Unit test: build, rename the playlist, rebuild with `skipAudio` — the renamed set is
    copied again, an unchanged one is not, and every manifest path exists on disk.
- **USB writes work on a token-protected server.** The shell reads the session cookie for
  the library's origin and sends it; without it the request was answered `401 unauthorized`.
- **`privateHost` treated any host starting with `fc` or `fd` as private.** The pattern was
  `^fc|^fd`, so `fcp.example.com` could be reached over plain `http`. IPv6 ULA only now.

## 0.8.21 — 2026-11-30

- **rekordbox called the playlists corrupt because the database had seven tables.** A device
  library declares twenty tables in type order (`0…19`); ours wrote the seven we use, listed
  as `1,2,3,5,7,8,0`. A player scans for the type it wants and tolerated it; rekordbox
  indexes that array by position, so it read genres as tracks. Every table is now declared,
  in order, unused ones empty. Our file: 20 tables, `0…19`.
- **A drive that rekordbox used to manage no longer fights ours.** `exportExt.pdb`, the
  encrypted `exportLibrary.db`, and the two `playlists3*.sync` ledgers are moved aside
  (`.bak-<date>`) before the write. Leaving them next to a foreign `export.pdb` is another
  way rekordbox reports a corrupt playlist.
- **A failed extraction restores the database.** `export.pdb` is copied aside before the
  archive is opened, and copied back if the extraction throws, so an interrupted write cannot
  leave a drive unreadable.
- **Free space is checked first.** A 5 GB write onto a full drive failed halfway; it now
  refuses before touching anything.

## 0.8.20 — 2026-11-27

- **A long write shows a progress bar.** The toast that reports "Writing to the drive" now
  carries a 3px bar: bytes downloaded fill it, and the extraction step switches to a moving
  stripe because unzip has no byte count of its own. Adding a set through the playlist menu
  had no feedback at all beyond a static line; it uses the same bar now.
- Progress is throttled to ten updates a second in the shell; reporting every 64 KB chunk
  would be twenty thousand IPC messages on a 5 GB write.

## 0.8.19 — 2026-11-27

- **USB did nothing because a playlist id is a string.** `musicfy:usb-add` ran
  `Number(playlistId)`, which is `NaN` for `sp-…`, `wnl-…`, `ai-…`, so it returned
  `{ code: 'bad' }` before opening the drive picker. The id is passed through as a string.

## 0.8.18 — 2026-11-27

- **A local `tr` was shadowing the translation function.** In the Prep crate loop,
  `const tr = card.querySelector('[data-tr]')` (the Traktor button) made every `tr('…')` in
  that scope call a DOM element: the USB button threw `tr is not a function` before it could
  reach the drive, and the "cues will be missing" confirmation could never appear. Renamed to
  `trBtn`.

## 0.8.17 — 2026-11-27

- **The USB button on a crate writes to the drive.** It was the last place that handed over
  a zip: on macOS that extracts into a folder named after the archive, one level below where
  the player looks. On the desktop it now asks for the drive and writes this set with its
  cues and grid. If the drive has no MUSICFY library yet, it offers to make this set the
  first one instead of sending you to another page. In a browser it still downloads the zip,
  because a browser cannot write a drive.

## 0.8.16 — 2026-11-27

- **Build USB library asks which sets go on the drive.** A set that is not analysed lands on
  the player as bare files, so the picker ticks only the sets where every track is analysed,
  and shows the others with what they are missing (`12 never analysed`, `3 need cue points`).
  - One checkbox per DJ crate, with its track count and state.
  - The footer asks the server for the real size of the current selection as you tick.
  - "All" ticks or clears everything; Write proceeds, Cancel does nothing.
  - The server honours `?ids=` on both the size check and the zip.

## 0.8.15 — 2026-11-27

- **The first write goes straight onto the drive.** Build USB library produced a zip, and
  macOS's unarchiver wraps an archive in a folder named after it: the tree landed one level
  too deep, the player saw no library, and every export added another folder. In the desktop
  app the button now asks which drive and writes into its root itself: download to a temp
  file, copy `export.pdb` aside, extract, read the manifest back. No zip, no wrapper, no
  second copy of the tree.
  - Progress is shown while it runs (copying %, then extracting).
  - Measured on this library: 5.06 GB, 16 sets, 5m41s, root ends up with `PIONEER/`,
    `Contents/`, `MUSICFY-SETS.json`.
  - In a browser (no shell) the zip download is unchanged, with the extract instruction.

## 0.8.14 — 2026-11-27

- **"Add to my USB stick" appears in client mode too.** The window that shows another
  MUSICFY was created with no preload at all, so `window.musicfyDesktop` did not exist and
  the menu item, gated on it, was never built. Client mode now gets a narrow preload with
  two calls: add a set to a drive (the folder picker still makes the user choose it) and the
  playing flag for power save. Nothing that can navigate, read a path or repoint the app.

## 0.8.13 — 2026-11-27

- **The app opens again.** `desktop/build.mjs` copied a hand-written list of two files into
  the bundle (`main.js`, `preload.js`). 0.8.12 added `desktop/usb.js` and did not add it to
  that list, so every launch died with `Cannot find module './usb'`. The build now copies
  every module in `desktop/`, so a new file cannot be forgotten again.

## 0.8.12 — 2026-11-27

- **A set can be added to a MUSICFY drive without rewriting it.** The playlist menu has
  **Add to my USB stick**: pick the drive, and the app reads `MUSICFY-SETS.json`, asks the
  server for that list plus the new set, backs up the drive's `export.pdb`, extracts the
  archive and reads the manifest back to prove the set landed.
  - The archive carries the new audio only, plus a rebuilt database and every analysis file,
    so the sets already on the drive keep their cues and grid. About 150 MB, not 5 GB.
  - The database is copied to `export.pdb.bak-<date>` before anything is written.
  - It refuses a drive that has no MUSICFY library (that one needs Build USB library once)
    and says so instead of touching the drive.
- The single-set USB zip now carries `MUSICFY-SETS.json` too, so a drive written by any of
  our exports can be updated in place.

## 0.8.11 — 2026-11-27

- **A USB stick can hold every set again.** The per-set USB export writes a complete device
  database for that one playlist, so extracting it onto a stick that already had sets
  replaced `export.pdb` and the player only saw the new one. Prep now has **Build USB
  library**: one tree, one `export.pdb`, one playlist node per DJ set, and a track that sits
  in two sets is copied once. Extracting it over the stick keeps everything.
  - 16 sets, 407 unique tracks, about 5.1 GB, checked before the download starts.
  - The tree also carries `MUSICFY-SETS.json`, a list of what is on the stick.
  - The per-set USB button is still there for a stick that holds one set.

## 0.8.10 — 2026-11-27

- **Every export saves as a file.** The playlist ⋯ menu (M3U, Rekordbox XML, Traktor NML,
  USB, zip), the track file action and the palette actions still set `location.href`, so any
  error there would replace the app with a JSON page exactly like the USB button did. All of
  them use the same save-as-file path now.

## 0.8.9 — 2026-11-27

- **Exports work for playlists with a name outside ASCII.** The zip and XML routes put the
  playlist name straight into `content-disposition`. A header is latin-1 only, so
  "Jon Hopkins – Immunity" threw `ERR_INVALID_CHAR` and the route answered 500 for every
  export; combined with the client navigating to the file, that is the black page with a
  pretty-printed error. Names now travel as an ASCII fallback plus RFC 5987 `filename*`, the
  same way a single track download already did.
- The client saves the file under the real name (it prefers `filename*`), so the en dash and
  accents survive to the download.

## 0.8.8 — 2026-11-27

- **An export is a file, not a page.** The Rekordbox, Traktor and USB buttons set
  `location.href` to the zip. When the server refused (a crate with nothing downloaded, or a
  zip that failed) that response is JSON, and the app window navigated to it: a black page
  with a pretty-printed error and the interface gone. The export is now fetched, its error is
  shown as a message, and on success the file is saved without touching the page.

## 0.8.7 — 2026-11-27

- **Prep shows the work it did.** `refreshView()` had no case for the Prep page, so finishing
  a crate re-rendered nothing: the card kept saying "Update 13 tracks" with the tracks already
  analysed, until a reload. The Prep page is now one of the views that refreshes, and the
  playlists are re-read first, because the counts on the card come from that payload.
- **The crate bar moves during a run.** While a job was going the bar stayed at its old
  coverage, so the only sign of life was the button text. It now tracks the job
  (`prepping 7/13`) and animates to it in 350ms.

## 0.8.6 — 2026-11-27

- **Menus work again after Kids mode.** The hand-over hides every overlay with the `hidden`
  attribute, and `[hidden] { display: none !important }` outranks `.ctx.open`. Opening the
  sheet never cleared it, so after Kids mode the playlist menu (right-click or ⋯) rendered
  into a hidden element and left its full-screen backdrop up: the menu looked dead, and the
  backdrop then swallowed clicks. The sheet now clears `hidden` when it opens.
- A unit assertion holds the opener to that, so a future hand-over cannot reintroduce it.

## 0.8.5 — 2026-11-27

- **Client mode opens a window instead of deciding whether it can.** The window was created
  only after a health check passed. Resolving a `.local` name on macOS takes about five
  seconds (unicast DNS first, then mDNS), so the check timed out on a server that was
  perfectly reachable and the app showed nothing. The window now opens and loads; only a
  failed main-frame load raises the "could not reach that library" dialog.
- **A name with several addresses is asked at once.** `plm.local` answers with the Pi's LAN
  address and its docker bridges (172.17-172.22), and macOS returns them in a different order
  per query; dialling the first one was a coin toss. The connect check probes every address
  it resolves to and takes the first that answers.
- The "Try again" button closes the failed window before reopening, instead of stacking one.

## 0.8.4 — 2026-11-27

- **Client mode starts.** `boot()` was called at module load, before `let base` was
  initialised. With a remote library configured, its first line writes `base`, which threw
  `Cannot access 'base' before initialization`: no window was ever created, and the process
  stayed alive with nothing on screen. It now runs on `app.whenReady()`, which also
  guarantees a window can be created, and a boot failure shows the error and quits instead
  of leaving a headless process.

## 0.8.3 — 2026-11-27

- **The automatic genre tagger moves forward.** It asked MusicBrainz about the same first 25
  untagged artists on every five-minute pass, so a batch that found nothing was retried for
  ever and the remaining count never changed (25 lookups, `tagged: 0`, `remainingArtists: 571`
  on every line). The selection now walks the alphabet with a cursor and starts over when it
  runs out, and a pass that looks at nothing ends the sweep instead of repeating it.
- **The app log no longer prints git's `fatal: not a git repository`.** A bundled app has no
  `.git`, so that check exits 128 by design; its stderr is now captured instead of inherited.

## 0.8.2 — 2026-11-27

- **Connecting the Mac to another MUSICFY names the port instead of saying "unreachable".**
  This app's own engine listens on 8790; a MUSICFY server listens on 8710, and typing the
  wrong one gave the same message as a server that is switched off. When nothing answers on
  the port that was typed, the app now asks the same host on 8710, and if it answers, says so
  and puts that address in the field. One more press of Connect finishes the job.

## 0.8.1 — 2026-11-27

- **Covers are covers again.** On a touch screen the play disc is removed from album,
  playlist, track and kids cards instead of being pinned to the artwork. It stays a hover
  and focus affordance on a pointer. A track card plays when pressed; a playlist or album
  card opens.
- **In a list on touch, one control in the gutter**: the row's play button takes the index
  column, and the floating disc that sat over the artwork in ladder rows is gone. The
  numbers are hidden on touch, where they were never the point.
- **A hidden control no longer takes a tap.** The cover discs had `opacity: 0` but stayed
  clickable, so an invisible 44px target sat on every kids tile.
- **Every press answers.** The tap highlight was off and only the Flow key had an active
  state, so a click looked like nothing. Every control now dips in 90ms (0.95 control,
  0.975 card, 0.9 play disc) and a row washes to the raised colour. Reduced motion keeps
  the wash and drops the scale.

## 0.8.0 — 2026-11-28

- **Settings is one system.** A heading (14/600), a note (12/1.5), a label (11/600), a micro
  line (10.5), and 36px fields with 14px text. Cards use their own action row instead of the
  page toolbar class, so the 22px void under every card is gone.
- **Saving is per card and visible.** A clean card has a quiet Save; editing turns it into an
  accent **Save changes**; saving shows **Saving…**; success shows a green check, **Saved** and
  the changed field, then returns to quiet. Only that card's fields are posted, so saving a
  name no longer re-geocodes the city. The button has a fixed width and `aria-live`.
- **Reset is a danger card**, full width, red dot and border, red ghost action, two
  confirmations. It no longer reads as another normal card with an accent dot.
- **The footer is a footer.** Version and state on one line, a text action for updates, and
  the 10.5px credit under it.
- **The Settings icon is sliders**, not the eight-spoke glyph that read as brightness.
- **The heart pops.** A 260ms scale on the button when a like lands, and row hearts are
  visible on touch devices instead of hover-only.
- **Connect a device** appears in Settings when the page is opened on the server: the LAN
  addresses, a `.local` name, click to copy, and the line that the library stays there.
- **Desktop client hardening:** navigation compares origins (a `startsWith` prefix check let
  `https://host.evil.com` pass), and a non-private address must use `https://`.
- The design audit now measures the settings heading, label, note and field roles.

## 0.7.1 — 2026-11-27

- **The kid's name is the identity mark, not a label.** The rail shows her name in a five-stop
  gradient with a soft glow, a slow sheen and a drifting aurora behind it; the age line and the
  initial avatar are gone. On a phone the same mark replaces the tab title in the topbar. Both
  animations stop under reduced motion.
- **Empty sections are removed.** "Recently played" and "Your playlists" no longer print a
  heading with nothing under it; on an empty library the page is the mast, the Flow key and
  the empty-state card, nothing else.
- Verified the narrow mast at 720: the Flow key is present and 56px, the mast 172px, no orphan
  headings.

## 0.7.0 — 2026-11-27

- **The Mac app can be a window to another MUSICFY.** Settings → This app takes an address; the
  shell probes it, saves it, and reloads as that server's client — same library, plays, likes
  and playlists, with audio streamed. The remote page gets no preload, so it has none of the
  local file bridge. The File menu offers **Use this Mac's library**. Switching is in place:
  the relaunch path raced the single-instance lock.
- **Kids mode is the same shell, one size up.** The adult rail and topbar stay: a 240px rail
  with her duotone profile, Home / Lists / Search, and **Grown-ups** at the bottom (the lock
  moves to the topbar on a phone, where the rail becomes a three-item bottom nav).
- **Home is a dashboard.** A mast with the greeting, "You left off on …" and **Mix it up**;
  **Your lists** as 2-up collage cards above the fold; an **Albums** rail and **Artists**
  duotones with **See all**; recent plays in two columns.
- **List and album pages are a split**, 300px sticky cover/action panel plus a 1fr table of
  72px hairline rows, 240px cover and 44px title — the adult playlist header, scaled, with no
  dead right column.
- **Search is a 640px field with a browse state** (lists, albums, artists), not a 1,516px input
  over a blank page.
- The five-stop rainbow wordmark and the white top pills are gone; the brand is the adult
  brand, and colour comes from covers, collages and the name duotone. The play disc is always
  visible where there is no hover.

## 0.6.2 — 2026-11-27

- **"Your rotation" could appear stuck or doubled.** `drawRotation` looked `#rotation-slot` up
  by id when it resumed, so a render that had already been replaced appended its rail into the
  new page — two rails, one stale seed, and the top one never moved. It now captures its own
  slot, draws at most once per slot, bails when the slot is detached, and clears before it
  paints.

## 0.6.1 — 2026-11-27

- **The play button oval is fixed.** `body.kids .main { width: 100% }` matched `.ctl.main` — the
  play button — not only `<main class="main">`. It is `main.main` now. Every `.ctl` is
  `flex: none` with `aspect-ratio: 1`; a unit test fails if the selector comes back.
- **Kids mode is a boundary.** Entering stops playback, clears the adult queue, closes the Now
  Playing sheet, the context menu, the drawers and the palette. The shared player's artist,
  album, add-to-playlist and like actions are guarded; the heart, source badge and add button
  are hidden.
- **Offline no longer becomes the adult app.** The mode is written to `localStorage` and read
  before the first render, and the last kids payload is cached, so an offline reload stays in
  Kids with her shelf instead of the parent's Home.
- **The PIN cannot be removed from inside the room it guards.** `/api/kids/pin` refuses in
  Kids mode and requires the current PIN to change or clear; `/api/kids/exit` is rate limited
  (10 tries, 10 minutes). Settings asks for the current PIN.
- **A phone can enter Kids mode.** The Settings card has **Open Kids mode**; the sidebar entry
  remains for desktop.
- Kids Home renders every album (the header said 15, the grid showed 12).
- Tiles are real buttons with an open overlay and a separate play button, so a list can be
  opened with the keyboard; tabs are 44px and the tile play button is 44px.
- The PIN prompt is a password field.

## 0.6.0 — 2026-11-27

- **Kids mode is the app, not a cage.** Three tabs — Home, Lists, Search — with the player bar.
  Home shows her recent plays, albums and lists; a card opens its own page with **Play all**,
  **Shuffle** and a row per song. Every row is a button, so tapping the cover plays it. Search
  finds her songs by title, artist or album. Albums and lists keep their covers.
- What is gone is adult work, not capability: no downloads, A&R, Prep, settings, delete,
  drag-to-playlist or context menu. The wordmark, cards and rows are the app's own.
- **Artist cards have gradients again.** A name becomes a duotone (two hues 38° apart, dark),
  on the artist card and the artist hero fallback, in the adult interface and in kids. Albums
  and tracks stay neutral: the colour marks identity, not decoration.
- Play buttons are pinned to circles (`flex: none` + `aspect-ratio`). A tight player bar could
  squeeze the main button into a pill; the NPC-shaped oval in the screenshot was that.

## 0.5.1 — 2026-11-27

- **A kid's playlists no longer sit inside yours.** They move into a named, collapsible group
  at the foot of the sidebar — headed by the child's name and a count — instead of a second
  colour in the same `PLAYLISTS` list. Collapsed by default, it remembers being open and opens
  itself when the filter matches something inside.
- Counts follow the split: the sidebar pill, Home's "Your playlists" and the Playlists page
  count only your lists. The Playlists page shows the kid's shelf as its own section.
- The split is deliberate rather than hidden: a parent still has to add and remove tracks from
  those lists, and hiding them would mean handing over the device to curate.
- DESIGN records the two roles: the group is management, the **Kids** entry is use.

## 0.5.0 — 2026-11-27

- **Every settings card saves itself.** The single Save at the bottom of the page is gone; the
  button sits at the foot of the card whose fields you just edited, and its message names only
  what changed there ("Saved · name").
- **Factory reset.** Settings → Reset clears the library index, playlists, plays, likes, jobs,
  covers and the settings, with two confirmations. Audio files on disk, the login and the app
  stay. The first-run flow appears again after the reload.
- The Library folder card says it plainly: a scan **adds**; it does not forget the folders you
  scanned before. That is why changing the folder left the old tracks in place.
- **Mobile footer fixed.** Version and update state share a line, the actions sit beside them
  (below on a phone), and the credit follows at 10px. No more four stacked elements of three
  different sizes.

## 0.4.3 — 2026-11-27

- Settings → **Kids** can now edit the kid's **name** and **age band** inline, without replaying
  the setup.
- The same card lists **every playlist with a switch**, so an existing list made for a child
  moves into Kids mode with one click — no need to know that a playlist has a context menu.
  The context menu (**Use in Kids Mode**) still works.
- The card is ordered by what you come to do: profile, playlist switches, then the PIN.

## 0.4.2 — 2026-11-27

- **Kids is a question in the first run.** The mode screen now asks **Anyone else?** — "Just
  me" or "A kid or teenager". Choosing a kid expands a name and an age band (up to 6, 7–10,
  11–14, 15 and up), and the Kids entry appears from then on even before a playlist is marked.
  The default path is unchanged: one tap and continue.
- **The kid is a person, not a toggle.** Their name sits under the wordmark on the Kids page
  ("Ana · Tap a list to play it."), the Settings card repeats the name and band, and the band
  sets the card size: bigger covers for the youngest, tighter for teenagers.
- **Playful, with a purpose.** The Kids empty shelf gets a gradient drum drawn with the app's
  five-stop gradient, the age and "anyone else" choices are gradient chips, and the track
  count on a kids card carries a small gradient dot. Still no cartoon palette and no second
  theme: the colour lives in the marks, not in the furniture.
- `GET /api/kids` returns the name and band; the settings file is the source (the PIN stays in
  the settings table).

## 0.4.1 — 2026-11-27

- Settings signature: **MUSICFY** is bold on the version line, and `Developed by Roger Lima ·
  WNL` is 10px, still flush left with it.
- The update state is colour, not just words: **green** for up to date, **yellow** for an
  update available or a restart pending, red for a failed check. `warn` is a token now
  (`#ffb454`), so `design-check` covers it.

## 0.4.0 — 2026-11-27

- **Kids mode.** Mark a playlist with **Use in Kids Mode** from its menu and a **Kids** entry
  appears in the sidebar. It opens a page with that playlist as a big card; a tap plays it.
  The sidebar, top bar and bottom navigation disappear, the player bar stays, and the wordmark
  becomes the only colourful thing in the app — the same gradient idea, five stops.
- **The kid's listening cannot reach your taste.** A kids play is written to `kids_listens`,
  not `listens`, so taste, rotation, play history, A&R and Prep — all of which read `listens` —
  never see it. Auto-download is skipped too. `bin/unit.mjs` asserts the branch and that the
  flag comes from the cookie, not from the request body.
- **A PIN to leave**, 4 to 8 digits, stored as a salted scrypt hash. The Settings card says
  what it is: a speed bump for a child, not a lock. Leaving without one is allowed.
- Settings gains a **Kids** card: how many playlists are in it, where to mark more, and the PIN.
- **Run setup again** moved to the top of the You card; it was at the bottom and read as
  missing.
- The Settings credit is now 12px and flush left with the version row, instead of 10px mono
  centred.

## 0.3.7 — 2026-11-27

- **One empty block, not two.** A stale lazy-fill timer from an earlier render looked the
  `#discover-home` id up again and appended a second copy into the page that replaced it. The
  timer now captures its own host and checks it is still in the document, and the render
  refuses to draw twice.
- **The mark is the app's own unit.** A dashed empty cover with a broken waveform in accent
  inside it: artwork and the audio that is missing, in the same stroke language as the rest.
  The level meter did not read as music.
- **New copy.** "An empty library, for now." then "MUSICFY plays files you already own. Add a
  folder with ⌘O, or download one track, and the page has something to say." The browser gets
  the Settings → Library folder variant.
- Settings ends with one inconspicuous credit line: `Developed by Roger Lima · WNL`, 10px
  mono, muted, centred, no border. DESIGN records it as a signature, not a footer bar.

## 0.3.6 — 2026-11-27

- **The empty Home is a block, not a sentence.** When there is no audio, the gap under the
  mast now holds a `.hollow` card: a level meter at zero (two rails, ticks, the needle
  resting at the bottom in accent), "Nothing to play yet.", and one sentence that says where
  the sections come from and where the action is.
- The action is named for the place it lives: **⌘O** in the app, **Settings → Library folder**
  in a browser. No new button, no duplicated scan path.
- The old line, "Nothing to surface yet. Add tracks or play a few, and this fills in.", is
  gone. On a phone the card stacks the mark above the copy.
- `DESIGN.md` records the empty-state contract and bans empty-box/ghost/sad-face art.

## 0.3.5 — 2026-11-27

- **The first-run copy was rewritten.** Deadpan instead of pleasant: "Your music. Not a
  rental."; a name left empty is addressed "like a bank statement"; the city can be skipped
  and you can "live in UTC like a server"; a folder is read in place, not "uploaded to a
  service that will lose interest in two years"; the last screen has "no account to cancel".
  Portuguese was written natively, not translated word for word.
- **Language is the first control.** EN / PT sits in the dialog header, before Skip, on every
  screen. The browser language still decides the first value. Switching saves the screen and
  anything typed, then reloads into the same step.
- The primary button on the first screen is **Come in**, not "Get started".
- `DESIGN.md` gains 5.4 Voice: deadpan, specific, jokes aimed at the industry and never at the
  person, and a banned list of onboarding clichés.

## 0.3.4 — 2026-11-27

- **A guided first run.** Five screens, one question each: the promise (your files, your
  disk, nothing uploaded), your name, your city, how you listen, and where your music is.
  The name screen shows the greeting as you type it; the city is looked up when you leave the
  field and the chip shows the place and time zone it will use; the mode changes the app
  immediately; the folder screen reads a folder in place and counts what it found.
- **Skippable at every step**, with a step counter and a playhead as the only progress. The
  last screen repeats the choices and opens the library. Skipping marks setup done.
- **Repeatable:** Settings → You → **Run setup again** replays it. The first-run card from
  0.2.9 is gone; the overlay replaces it.
- The flow resumes where it stopped if the app is closed halfway: `onboarding_step` is saved
  as each screen is finished. `onboarding_done` defaults to "an install that already chose a
  mode", so existing libraries never see the overlay.
- The city is geocoded once, when the field is left, and the result is stored here; the
  promise on screen says exactly that instead of claiming nothing is ever sent.
- README, INSTALL, DESIGN and DOCS record the flow and the two settings keys.

## 0.3.3 — 2026-11-27

- The **Prep** pill under Resume is gone. The home mast is the greeting, the session report,
  Flow and Resume; nothing else. On a phone Prep is reachable from the command palette, as
  `DESIGN.md` now says.

## 0.3.2 — 2026-11-27

- **Artist pages have artwork.** The 192px square with an initial is now a mosaic of up to
  four of the artist's album covers: one full tile, two side by side, three with a tall left
  tile, four in a 2×2.
- **Albums are cards, not text rows.** Each album shows its cover, the name on two lines,
  and `year · N tracks`; the grid is the same `.pcard` the Library uses. The old chips
  repeated the album names next to the empty square.
- The phone hero keeps a 148px square. It used to stretch to the column, which a mosaic made
  obvious; an album cover on a phone no longer stretches either.
- The colour is the albums' own: a real cover, or the letter tile the album endpoint already
  generates. No hue is invented for the artist.
- DESIGN records the artist hero and the album cards.

## 0.3.1 — 2026-11-27

- The library folder is a **select**, not a path to type: the download folder, the
  configured roots and one level under each, with **Other folder…** for anything else. The
  desktop app keeps **Choose folder** (Finder) as the primary way in.
- The model endpoint has a **model picker**. Once a base URL and key are stored, **Load
  models** asks the endpoint's `/models` and fills a datalist on the field; a gateway that
  does not list models keeps the field free text and says why.
- The endpoint state reads in colour: green when connected, red on an error, muted when
  unconfigured. The sentence and its two actions are one row with 10px of space, so the
  button no longer sits on the text.
- The mobile Settings grid uses `minmax(0, 1fr)`. A single `1fr` column grew to the widest
  child, so a long select option pushed the whole page sideways on a phone.
- `GET /api/library/folders` and `GET /api/llm/models` are the two new endpoints; both are
  documented in DOCS.md.

## 0.3.0 — 2026-11-27

- **MUSICFY for macOS (Apple Silicon).** `node desktop/build.mjs` builds `MUSICFY.app` and
  a DMG from this tree: an Electron window around the same `core/core.js`, with ffmpeg,
  ffprobe and yt-dlp inside the bundle. A friend downloads one file, drags it to Applications, and gets a
  library without Node, Homebrew, Python or a service. First launch needs **Open Anyway**
  in System Settings because the build is not notarized.
- The app keeps its data in `~/Library/Application Support/MUSICFY` and downloads in
  `~/Music/MUSICFY`; a scanned folder is read in place and nothing is uploaded. It listens
  on the first free port in 8790–8809, so a tunnel or server on 8710 is unaffected.
- **File → Add music folder…** (⌘O) opens the native picker, runs the existing folder scan,
  reports the result and reloads. Settings shows a **Choose folder** button in the desktop
  app only; a browser tab keeps the text field.
- The app keeps the Mac awake while a track plays, and exposes no Node API to the page.
- BPM/key analysis is the one component not bundled: the analyser needs a Python + librosa
  environment. Library, playback, search, downloads, playlists and DJ export work without
  it, and the terminal install still creates the analyser.
- `npm run deploy:all` no longer copies `dist/` or `desktop/vendor/` to a host.
- README, INSTALL, DOCS and THIRD_PARTY record the app, its data paths, the bundled
  licenses and the missing analyser.

## 0.2.10 — 2026-11-27

- The minimised player's heart reflects the current track. Starting a track painted only the
  full player bar, so the mini heart kept the previous track's state, or stayed an outline on
  a liked track. All three hearts now come from `paintLike`.

## 0.2.9 — 2026-11-26

- A fresh install asks once: **I am a DJ** / **I am a listener**, stored on the server. The
  store and the Pi already have explicit choices, so they do not see the card.
- A DJ gets a **Prep** link in the Home mast, so the prepared sets are one tap away on a
  phone instead of only through the palette.
- The command palette is context-aware on a playlist: Play, Shuffle, Export for Rekordbox,
  Export for Traktor, plus a Listener/DJ switch. Labels use the playlist name.
- INSTALL, README, DESIGN and DOCS record the first-run choice, the Prep link and the
  context actions.

## 0.2.8 — 2026-11-26

- The design gate is green again: Tools rows are their own `.chip-menu-item` role (30px,
  label only), documented in DESIGN.md, so the audit no longer compares them to 36px actions.
- Artwork placeholders are neutral. `gradFor` no longer invents a hue per track; a missing
  cover is `--bg-elev2` to `--bg-elev` with a muted initial, so real covers are the only
  colour in a rail.
- Settings moved out of the Studio group to the foot of the desktop sidebar, separated.
- Playlists, Settings and A&R use an inline subtitle instead of a headless hero card; Prep is
  the only real hero left.
- BPM and key read at 11px. Palette options expose `aria-activedescendant` and a platform
  hint (⌘K / Ctrl K). Playing-row secondary text uses `--fg-soft` on the accent wash.
- README, INSTALL, DESIGN and DOCS record the DJ default, the Listener switch, the menu role,
  neutral placeholders and the inline subtitle.

## 0.2.7 — 2026-11-26

- Album pages are fetched fresh, and a write clears the cached album and artist pages. After
  Delete the album can no longer reappear from the 90-second GET cache; the confirmation
  button says Delete and the page lands on the Library, where the album is gone.
- A&R album cards treat a partially owned album as a download, not as an Open. An outside or
  incomplete album gets the primary **Download** action and clicking the row queues the
  missing tracks; only a complete album opens. The meta says "1 of 3 here" or "not in
  library" instead of hiding the outside part.

## 0.2.6 — 2026-11-26

- A&R is back in the phone's bottom navigation, between Search and Library. Prep leaves the
  phone bar and remains in the desktop Studio group with A&R; on a phone, A&R is the more
  important destination. The Search A&R chip is removed because the destination is in the bar
  again, and the active tab is exact again (no Search fallback).

## 0.2.5 — 2026-11-26

- Hover and selected pills use a 2px **outer ring** instead of a border. The 2px border grew
  the pill, so hovering a scope or action chip in Search reflowed the row and shifted the
  whole result list. The ring keeps the 2px edge and cannot move anything.

## 0.2.4 — 2026-11-26

- The library pill is hidden on phones. Its counts already sit in the Library stats line,
  and on a 390px header it squeezed the page title to "Libr...". The title now has room for
  the whole word next to the three top-bar controls.

## 0.2.3 — 2026-11-26

- The rounded display stack is removed. The mast greeting, playlist header, crate names and
  Prep title use the same native system sans as the rest of the interface; the rounded face
  read as a different product. DESIGN.md records the decision.

## 0.2.2 — 2026-11-26

- Hover and selected pills use a 2px border at the edge; a 1px bright hairline on a rounded
  pill was rendering jagged at phone scale. The selected Mode, action chips, sort and filter
  tabs, ghost buttons and suggestion chips all follow it.
- The command palette has its own **⌘** control in the top bar; it no longer shares the
  queue/list icon.
- The Flow beam is gone. It ran once and left a frozen highlight at the end; the mast glow is
  static and the thinking orb exists only while a request is running.
- A collapsed sidebar hides the Studio group label instead of mangling it in the 68px rail.

## 0.2.1 — 2026-11-26

- The selected Mode and a focused search field use a 2px accent ring instead of a 1px
  hairline, which rendered rough on the rounded pills.
- A&R opens with **For you now**: eight local picks from `/api/recommend`, cached for five
  minutes, refreshed in the background while the page is open, and replaceable with the
  refresh button. A request hides the row and shows the draft. With no picks, the three-step
  explainer remains the starter. The safety line stays under the row.

## 0.2.0 — 2026-11-26

- **Mode-driven navigation.** Listener has five destinations (Home, Search, Library,
  Playlists, Settings); DJ adds Prep. A&R moved under a **Studio** group in the sidebar and is
  reached from Search on a phone; A&R keeps the sidebar item and the bottom Search tab active.
- **One scoped search.** Search's Include toggles became a Scope control (Both, This library,
  Web) with a namespaced attribute, and playlist hits appear above track results. The Library
  field is labelled as a local filter and hands a no-result query to Search.
- **Command palette** on `⌘K` / `Ctrl-K` and a top-bar button: views, tracks, playlists, Play
  library shuffled and Scan a folder, with arrow/Enter navigation.
- **All native confirm/prompt dialogs replaced** by one in-app `.ask-dialog` (message,
  optional field, Cancel, one accent action). The playback log copies directly instead of
  opening a prompt.
- Playlist Upload moved into the `…` menu with Download and the other secondary actions.
- Motion budget: the mast glow is static, the Flow beam runs once on hover, and the thinking
  orb exists only while a request is running.
- A native display stack (`ui-rounded`, SF Pro Rounded, Avenir Next) for the mast greeting,
  playlist header, crate names and Prep title. No web font.
- DESIGN.md, DOCS.md and README record the navigation, scopes, palette, dialogs, display
  stack and motion rules.

## 0.1.85 — 2026-11-26

- **The selected mode is unmistakable.** A mode switch (Listener/DJ, DJ set/Listening) keeps
  the accent as a soft wash with an accent border and bold text; it is a setting, not a
  filter, and still not a solid fill. Filter and sort chips keep the neutral elevated surface
  with a brighter border and weight. The Mode buttons also carry `aria-pressed`.

## 0.1.84 — 2026-11-26

- **"Fresh in your library" now sorts by when the audio arrived**, not by when the track row
  was created. A download or an upgrade of a track already in the library writes a new file
  row but leaves the track's `added_at` alone, so the rail sat on the original batch forever.
  It now reads the newest owned file per track (`MAX(files.added_at)`), with the track date as
  the fallback. The unplaylisted rail uses the same clock.

## 0.1.83 — 2026-11-26

- Library and Search no longer open with a page hero: their toolbar is the header. The first
  track row is 247px on a 1440x900 desktop (was 343) and 342px on an iPhone 13, about half
  the visible height (was 438, 66%). The one-line hero remains on Playlists, Settings, A&R
  and Prep.
- DESIGN.md and DOCS.md record the rule and the measured positions.

## 0.1.82 — 2026-11-26

- **One accent per view.** Filters, sort controls and segmented tabs are an elevated neutral
  surface; the accent fill is the primary action. Playlist Play is the only orange fill on
  that page, Search's Library/Web toggles are states, and card play discs are neutral on
  touch.
- **Library is content first.** Ten equal chips became four ways in (Artists, Albums, Genres,
  For you) plus a Tools menu for import, upload, recent downloads and the BPM sort. Counts
  have thousands separators. First track row: 343px on desktop (was 467), 438px on phone
  (was 578).
- **The page name appears once.** The top bar owns it; a page hero is one line of context,
  with no kicker and no repeated title. Library and Search lose about 60px of chrome.
- Type: the card artist is the meta role (11px, was the 13.33px browser default), genre, key
  and table labels start at 10.5px, and the title/artist hierarchy is visible again.
- The top bar pill is on Library only (not Playlists or Settings), the back arrow is on
  detail pages only, and static page titles are translated in a Portuguese session.
- The player bar is hidden until the first track starts. Settings cards size to their
  content. A&R opens with a three-step starter instead of a void.
- Playlist cards say "em audição" instead of "· listening", and the playlist header meta
  ("2 precisam de análise") is translated.
- DESIGN.md and DOCS.md record the accent rule, the one-line hero, the toolbar and the
  measured first-row positions.

## 0.1.81 — 2026-11-26

- **A model base URL keeps its path.** OpenRouter serves at `/api/v1`; the endpoint builder
  replaced the path with `/v1` and every request answered 404. Gateways that mount OpenAI
  under a prefix had the same failure. The path the owner typed is now kept and
  `/chat/completions` is appended to it.
- A failed model response says what the provider said (status plus the message body), not
  only `llm 404`.
- A reasoning model is usable. The connection probe accepts a 200 that answered with
  reasoning instead of content, and its budget is 256 tokens; the planner's 2500 tokens is
  enough for a reasoning model (verified with OpenRouter `z-ai/glm-5.3-flash`).

## 0.1.80 — 2026-11-26

- Saving one setting reports one setting. The form was compared against the stored
  settings, where default booleans and selects are absent, so the first save of a time zone
  said "6 settings". The baseline is now the form as rendered.

## 0.1.79 — 2026-11-26

- The "Saved · field" line is built from translated parts, so "Saved · time zone" is
  "Salvo · fuso horário" rather than an English tail.
- INSTALL says that re-scanning an imported playlist replaces its tracks and order with the
  file's current contents.

## 0.1.78 — 2026-11-26

- **A body handler cannot hang the request any more.** Twelve `req.on('end', async …)`
  callbacks were promises the HTTP layer never awaited; one exception left the client
  waiting until its timeout. They all go through one wrapper that answers 500 JSON.
- **The model plan is normalised at the boundary.** `artists: "Aphex Twin"` no longer
  throws, and `download: "false"` no longer downloads. Lists, booleans and counts are
  converted once, for every consumer.
- The model gets one 45 second budget instead of a 20 second attempt inside a 45 second
  race; retries no longer leave orphan requests, and the probe asks for enough tokens to
  survive a reasoning model.
- **Adopted files are never edited.** Verify-files no longer prunes or requeues an external
  file when its drive is away, and transcode and tag writing skip them. The card's promise
  is now true.
- **The NML importer reads Traktor files and our own exports**: numeric node types and
  index primary keys. A round-trip test covers the exporter and importer together.
- Two `playlist.m3u` files with the same name are two playlists; the source path is part of
  the id, and the scan counts distinct playlists. BPM and key from a playlist now reach a
  track that was already in the library.
- Playlist parsing is capped at 64 MB, numeric XML entities decode, and a playlist file
  outside the allowed roots is not read.
- **"Fresh in your library" is actually newest first.** A batch shares one `added_at`
  second, and the old order fell back to rowid; the id now breaks the tie on the rail and in
  the songs table.
- The updater keeps the previous HEAD as `refs/musicfy/update-*`, so a local commit is never
  discarded by `checkout -B`, and a bundle update verifies the published sha256 instead of
  trusting the archive blindly.
- Portuguese: the "Saved · field" status, its field names, and the common server errors;
  the translation gate now also checks text written straight into the DOM.
- A bare tempo filter ("tracks in Dm between 120 and 130 bpm") is a search, not a playlist;
  a Portuguese genre in a prose brief ("10 faixas de samba para uma festa") reaches the
  catalogue search (rules-only A&R check: 5/5).

## 0.1.77 — 2026-11-26

- Portuguese in the discovery headings: "Because you play X" and "NOT IN YOUR LIBRARY" were
  composed at runtime, so the exact-match dictionary never saw them. They have a rule now,
  along with the rail tags.
- Swept the same class of miss: the greeting (Morning / Afternoon / Evening / Late one),
  empty states in liked songs, queue, album and search, the source-loading line, "Show all N
  albums", genre counts, "Download album", "Back to songs", "Copy playback log" and the
  remaining Settings status lines. About 35 strings that stayed English.

## 0.1.76 — 2026-11-26

- **Lock-screen controls act on iOS again.** Play, pause, previous and next used the queue's
  asynchronous path, which reads Cache Storage for a saved track; iOS suspends that read
  while the screen is off, so the press arrived and nothing started. The remote handlers are
  synchronous now: they hand the element the source warmed in memory (or the stream path)
  and start it in the same task. Play rebuilds a source that died during a long lock and
  resumes at the same position. Every remote press is written to the playback log.

## 0.1.75 — 2026-11-26

- **Update now works on an install that cannot fast-forward.** The installer clones with
  `--depth 1`, an older install may sit on a detached HEAD, and a rewritten upstream history
  has no common ancestor; all three made `git pull --ff-only` fail with no explanation. The
  update now fetches the branch and moves to it, which is what `install.sh` always did, and
  it refuses to discard tracked local edits (listing them instead).
- A failed git command reports the reason. The interface used to show only
  `Command failed: git -C ... pull --ff-only`; it now appends the last lines of stderr.
- `musicfy update` uses the same code as the button, so the terminal and the interface
  cannot disagree again.

## 0.1.74 — 2026-11-26

- Settings prefills are generic. The city, genre, artist, listening context and avoid-list
  fields no longer suggest one person's library ("Brasília", "Burial, Overmono, Floating
  Points"), the catalogue-country field starts empty, and the library folder reads
  `/path/to/music` instead of a macOS home. The placeholders are translated as well.

## 0.1.73 — 2026-11-26

- **Settings > Library folder**: point at a folder you already have, or at one playlist
  file, and the audio is registered where it is. Nothing is copied, moved or renamed, and a
  track removed from the library later leaves its file on disk (`files.external`).
- Traktor NML, rekordbox XML, M3U/M3U8 and PLS playlists are imported with their order. The
  BPM and key a Traktor or rekordbox file already carries are kept, so an analysed collection
  does not need to be analysed again; anything missing stays available for the analyser.
- A scan from another machine, or through the proxy, is limited to `MUSICFY_MUSIC_ROOTS`.
  A scan started on the machine itself may read any folder its user can read.
- Download replacement, transcode, duplicate cleanup and track deletion never unlink an
  adopted file: they remove the row and leave the owner's bytes alone.

## 0.1.72 — 2026-11-26

- Library, Playlists, Search, Settings and A&R start with the same header card Prep has:
  gradient, texture, kicker, page name and one line. Prep keeps its meter inside it.
- Mode is a normal card again: heading and switch on the first row, the note below at the
  same left edge as every other card. The note no longer starts under the switch.
- DESIGN.md records the page hero as the shared container.

## 0.1.70 — 2026-11-26

- The interface follows its own rule: no em dashes. 60 occurrences in toasts, notes,
  separators and the Portuguese dictionary replaced with a plain hyphen, and
  `design-check` now fails when one comes back.
- The paid-API rule says what it means: no paid API is required; a model endpoint you run
  yourself (or a free one) and a cookies file from your own YouTube session are optional,
  never required.

## 0.1.69 — 2026-11-26

- A YouTube sign-in request is treated as temporary. When every source fails and YouTube
  asked for a login, the job returns to the queue and retries after 10 minutes, then 20,
  instead of being marked permanently failed.
- README says plainly that a rented server can be asked for a YouTube session, that search
  and metadata still work, and lists only free fixes (cookies, upload from home, SoundCloud).

## 0.1.68 — 2026-11-26

- Duration matching has a ceiling. A track under three minutes gave 60% slack in both
  directions, so a 2:12 song accepted a 3:31 candidate; the rescue sweep used the same
  window. Tolerance is now 25% (max 20s) under three minutes, 8% (max 30s) above it.
- Ingest rejects a file far longer than the declared length (`1.35x + 20s`, `1.6x + 60s`
  for long tracks). Before this, only truncation was rejected and a 3 hour DJ set passed as
  a 4 minute track.
- yt-dlp is not allowed to download past that ceiling, on the search path and the
  last-resort query.
- The title-only rescue requires an artist token in the title or uploader. Without it,
  "Meninas do Leblon" became "Loiraça Belzebu do Leblon".
- The ceiling used on the last-resort path was scoped inside the search branch; moved to
  the function so the fallback cannot throw a ReferenceError.

## 0.1.67 — 2026-11-26

- Settings: "Modo" sits on the same line as its note. The generic card rule gave every
  heading a 12px bottom margin, and inside the Mode flex row that lifted the heading out of
  line. The row aligns on the text baseline, the switch stays centred.
- Every section marker is the same accent dot. The per-card colours (accent, green, grey)
  read as a status when they were only decoration.

## 0.1.66 — 2026-11-26

- Listener mode no longer shows the SOURCE column (Local/YT/SC) or the player's rung badge.
  The column is removed from the grid at every width that shows the table, so the remaining
  columns keep their alignment.

## 0.1.65 — 2026-11-26

- A read after a write cannot come from a cache. `nocache` requests set `cache: no-store`
  on the fetch, JSON responses carry `cache-control: no-store`, and the service worker
  passes those through without storing them. A deleted playlist disappeared from the list
  only after a reload; now the refresh after the delete is honest.

## 0.1.64 — 2026-11-26

- The service worker answered `/api/playlists` (and tracks/likes) from its cache first.
  After creating or deleting a playlist the app re-read the old list, so the change looked
  like it had not happened. Those reads are network-first now, cache only when offline, and
  only for GET. Shell cache moved to `mf-shell-v7`.

## 0.1.63 — 2026-11-26

- Deleting a playlist asks inside the sheet ("Delete playlist" / "Keep it") instead of a
  native confirm, which is invisible in some installed web apps and left the item looking
  dead. Failures are shown ("Could not delete: 403") instead of being swallowed.

## 0.1.62 — 2026-11-26

- The capability panel renders. A help answer carries no `plan`, and the status line read
  `a.plan.intent`, threw, and swallowed the answer. The four examples now work end to end.

## 0.1.61 — 2026-11-26

- "What can you do" renders its answer. The agent returns the capability text as `answer`,
  and the A&R view only read `spoken`, so the chip looked like it did nothing. Its examples
  are shown as clickable prompts.

## 0.1.60 — 2026-11-26

- The draft reason no longer starts with ". ": an empty reason returned a lone period.
- `deploy:all` checks a host behind the token login with the token and accepts either the
  login page (200) or the root page (200) as "up"; it also restarts the systemd unit
  instead of `musicfy restart`, which refuses while the unit is active.

## 0.1.59 — 2026-11-26

- The A&R examples are generic and static: "create a playlist of 20 tracks", "tracks between
  120 and 130 BPM", "how much of my library has audio", "what can you do". The library-derived
  prompts ("10 tracks by <artist from this library>") are gone; on a fresh install they read
  as a bug, and on someone else's they presume taste.
- "What can you do" and the audio-coverage question are answered deterministically before
  the planner, which had been filing them as searches for the words "do" and "library".
- No leading ". " when the mood has no reason sentence.

## 0.1.58 — 2026-11-26

- `deploy:all` prints the asset URL each host serves (`app.js?v=…`); the check's grep was
  escaped wrongly and printed `?`.

## 0.1.57 — 2026-11-26

- `FLEET.md` is the host source of truth: which machine, which ssh name, where the code and
  data live, which local port maps to which host, how each one updates.
- `npm run deploy:all` deploys both hosts and verifies the version and `/` on each;
  `npm run fleet:check` is read-only and exits non-zero on drift.
- The agent instructions now point at `FLEET.md` instead of an rsync line that updated one
  host and hand-edited the asset version.

## 0.1.56 — 2026-11-26

- The home page answers again. It was written with `writeHead` followed by `setHeader`;
  the second call threw inside the route, the error path could not send anything, and `/`
  hung while every API answered. One `writeHead` with the final headers.

## 0.1.55 — 2026-11-26

- The shell's asset URLs carry the running version (`/app.js?v=0.1.55`) and the service
  worker cache name moved to `mf-shell-v6`. After an update the browser fetches the new
  bundle on the next load instead of running the previous one from cache; that stale
  client was still using the old A&R gate on the VPS.
- `index.html` is served with `cache-control: no-cache`, so the versioned URLs are seen.

## 0.1.54 — 2026-11-26

- The A&R view sends every sentence to the agent. Its client-side gate was an English verb
  list, so a Portuguese request fell to the old keyword parser: "crie uma lista de 10
  faixas de Natal" was answered with library tracks tagged Christmas by mistake (Death).
- The Search box routes a request to A&R instead of searching its words. A sentence typed
  there now produces the same draft.
- Verified in the browser, in Portuguese: A&R and Search both return a 10-track Christmas
  draft.

## 0.1.53 — 2026-11-25

- The planner asks the endpoint for JSON (`response_format`) and falls back to a plain call
  if the endpoint rejects it. Empty completions and the long hidden-reasoning delays are
  gone in practice: five prompts ran 5/5 three times.
- `\b` does not sit next to an accented letter, so "forró" never matched the genre list and
  the rules fallback treated it as an artist ("0 de forr"). The boundary is letter-class
  based now; a genre after "de" is searched as a genre, and the fallback returns tracks.
- The model gets 45s for its retries instead of being cut at 15s.
- `npm run ar:check` runs five real sentences against the running instance and fails when
  one produces no tracks.

## 0.1.52 — 2026-11-25

- A&R asks the model to read every request when one is configured, not only the sentences
  a regex guessed were hard. The rules planner is the fallback for a timeout, an empty
  completion or no model. Plans carry genres, themes, artists and allowExternal.
- The real cause of "the model returned nothing usable": the planner ran with
  `max_tokens: 700`, and a reasoning model spent the budget on hidden reasoning and
  returned empty content with `finish_reason: length`. It now gets 2500 and reports that
  case explicitly.
- Genres from the plan are searched in the catalogue alongside themes, each theme filtered
  on its own words; a genre is not treated as an artist ("10 faixas de samba…" returned 0).
- Follow-ups read the sentence together with the request they follow.

## 0.1.51 — 2026-11-25

- `bin/deploy-pi.sh` (`npm run deploy:pi`) deploys the whole app — including
  `package.json`, which carries the version the Pi reports — restarts the service and
  fails if the running version does not match the tree. A deploy that skipped
  `package.json` left the Pi on 0.1.31 while running newer code.

## 0.1.50 — 2026-11-25

- When a storefront returns few albums, Deezer fills them; when it returns no artists, the
  artists named by those songs fill the list. An invalid or empty storefront now returns
  songs, albums and artists instead of an empty catalogue.

## 0.1.49 — 2026-11-25

- The catalogue follows a country instead of always asking the US store. Settings →
  Catalogue country (two letters), empty follows the geocoded city, `MUSICFY_COUNTRY` for a
  server with no city. Applied to searches, artist songs, album tracklists and artwork.
- A storefront that returns nothing no longer means an empty answer: Deezer (keyless,
  country-agnostic) fills the songs, so the catalogue is not iTunes-only.
- Verified: for the same artist, BR and US return different albums, and an invalid
  storefront still returns eight songs from Deezer.

## 0.1.48 — 2026-11-25

- Every remaining native confirm/prompt goes through the dictionary: delete track, delete
  album, delete selection, Traktor tags, analyser corrections, cue-less export, dedupe,
  playlist name for a selection. The browser still draws OK/Cancel.
- Chrome the audit listed: `Play <track>` aria labels, `BUILT FROM <artist>`, On deck,
  shuffle, Hide/Show sidebar, Track options, View/List/Grid/Compact, Seek, Metadata only,
  Press Enter to search, Searching, Sort playlists.
- The library pill is shown only on Library and Settings; it was taking 138px of the top
  bar on every page.
- M3U exports declare `#EXTENC:UTF-8`.

## 0.1.47 — 2026-11-25

- Update status separates the running version from the version on disk. Files replaced
  without a restart now read "Version X is installed. Restart to run it." with a Restart
  now button; `/api/restart` works for a PID-file install and for one started by hand.
- Names are no longer translated: the MutationObserver bypassed the skip list for single
  text nodes, so a playlist called "Home" showed "Início".
- Accents: search folds diacritics on both sides ("abris" finds "Ábris"), duplicate keys
  and identity fold instead of deleting ("Björk" = "Bjork"), SQL text search uses the same
  rule, and "não ouço há meses" is a last-played filter instead of the word "meses".
- Playlist, album and artist headers read "1 faixa" in the source; one GB definition with
  the locale decimal separator; Analyse accepts 1.204 and 1,204.
- A&R names keep accents ("Criar uma lista com faixas…"); "Nothing by X" is Portuguese.
- `/api/ask` answers a Portuguese help question in Portuguese, with Portuguese examples.
- Action buttons (Play 3, Queue 3, Queued 3) and status words are translated.

## 0.1.46 — 2026-11-25

- Installs without git can update. `musicfy update` on a bundle takes the latest release,
  verifies it and swaps the code (previous copy kept under `backups/`), instead of stopping
  at "not a git checkout". Settings' **Check for updates** reports the published version and
  **Update now** applies it; on a PID-file install it restarts itself.
- `bin/update-bundle.mjs` is a standalone bootstrap for installs older than this release,
  which have no release updater to run.

## 0.1.45 — 2026-11-25

- The Portuguese prompt asks for catalogue search themes in English, the language the
  catalogue indexes, so a Portuguese word the metadata does not carry ("galpão") is not
  searched literally. Rules-only requests still search the word they were given.

## 0.1.44 — 2026-11-25

- The catalogue query is built from the normalised sentence, so "10 faixas electronic que
  não tenho" searches "electronic" and returns 10, not 4 from the whole Portuguese sentence.
  "Fora da biblioteca" is recognised on the normalised text as well. English is unchanged.

## 0.1.43 — 2026-11-25

- Portuguese artist names are read from the normalised sentence: "10 faixas de Aphex Twin"
  becomes "10 tracks by Aphex Twin" before the artist is taken, and "álbum mais recente de
  X" is an artist album request like its English form.
- Portuguese briefs are detected as briefs (aniversário, festa, criança, filha, bebê) and
  trigger the child-safe path.

## 0.1.42 — 2026-11-25

- "Based on X" uses X to search the catalogue without hard-filtering every result by that
  word. Only "by X" filters strictly. This keeps English requests such as "music like
  Berghain" from being emptied by a word that is not an artist.
- No English text or behaviour was changed for the Portuguese work: the English prompt is
  the same string, the Portuguese sentences only run when the request is Portuguese, and
  the English path is the default.

## 0.1.41 — 2026-11-25

- The agent answers in the interface language. Every request carries `x-mf-lang`; the model
  prompt is written in that language (same endpoint, same model, same JSON schema), and the
  agent's own sentences come from a Portuguese set instead of being translated afterwards.
- Playlist summaries and reasons are Portuguese end to end ("17 faixas · 0 locais · 17
  novas", "0 de Bedouin na sua biblioteca, 17 novas do catálogo"), as is the report line
  and the "created" confirmation.

## 0.1.40 — 2026-11-25

- "Create a playlist based on Bedouin" now reads Bedouin as the artist. The rules planner
  only understood "by X", so the whole sentence went to the catalogue, which answered with
  nothing and the playlist came back empty. "Inspired by", "in the style of", "no estilo
  de", "baseada em" and "songs like" are read the same way, and descriptors ("electronic
  duo") are dropped.
- When the catalogue is down and nothing came back, the reason says so instead of
  "Nothing new turned up".

## 0.1.39 — 2026-11-25

- The next track's audio is fetched into memory while the current one plays, so changing
  track at the end needs no new connection. This is what a locked phone actually fails at,
  and it works for Flow and radio, where the next track is not known in advance.
- Two tracks of runway at most; a saved track still comes from disk.
- The play log keeps its timestamp again: a position field named `t` was overwriting it.

## 0.1.38 — 2026-11-25

- Audio responses carry `ETag`, `Last-Modified` and `Accept-Ranges`, honour `If-Range` and
  answer `HEAD`. A phone that loses signal can resume the same byte range instead of
  restarting the track or staying paused.
- A system pause while the screen is off no longer cancels the play intent; only an explicit
  pause (button, lock screen, steering wheel) does. Unlocking resumes what the system paused.
- The play log records `waiting`, `stalled`, `suspend`, and whether a pause came from the
  listener or from the system, with the buffer ahead at that moment.
- New `/api/diag/media` keeps the last media requests (range, status, timing), and Settings
  has **Copy playback log**, which copies the client log and the server view together.
- A real PNG icon and the iOS web-app meta tags, so adding MUSICFY to the Home Screen
  produces a proper standalone app; INSTALL.md has a "Playback in the car" section.

## 0.1.37 — 2026-11-25

- Menu headings are translated again. The whole `.ctx-title` block had been excluded as
  user data, which also skipped static headings such as "Use a track's cover". Only the
  name itself (`.ctx-name`) is left alone now, so a playlist called "Home" stays "Home".
- The streaming-result menu is translated: Play now, Add to playlist (stream), Download to
  library.

## 0.1.36 — 2026-11-25

- The track and playlist context menus are translated: Play next, Add to queue, Change
  cover, Use this cover for a playlist, Let catalogue fix metadata, the playlist exports
  (M3U, Rekordbox, Traktor, CDJ USB), Delete playlist and the rest.
- The cover pickers, "Add N to playlist", "Cover of X goes to" and "Add X to" titles are
  translated.
- Native prompt and confirm dialogs receive translated text: create/rename playlist, delete
  playlist, merge duplicates, replace covers, update MUSICFY, analyze. "runs on the Pi"
  now reads "runs on this machine".

## 0.1.35 — 2026-11-25

- A message the server composes from several sentences is translated sentence by sentence,
  so "Downtempo: under 115 BPM. 4 of 5 you already play. Nothing new turned up." no longer
  stays English as a whole.
- A&R result fragments are translated: rotation, brief, catalogue, child-safety and the
  artist-specific lines.

## 0.1.34 — 2026-11-25

- A&R suggestion chips no longer fill the box with English. The visible label follows the
  interface language, the request behind it stays canonical, so a chip works whatever
  language the model is good at.
- Portuguese reaches the rules planner: list/create/download/count words, "entre 120 e
  130 bpm", "nunca tocou", "não baixadas", "em Dm", "álbuns de X". Portuguese filler words
  no longer become search terms.
- The model prompt says the request may be written in Portuguese.
- A&R result lines are translated: the catalogue summary, the per-track reason and the
  draft card ("Nothing is saved until you pick one", "+N more", the buttons).

## 0.1.33 — 2026-11-25

- The download format note is accurate: when the source already serves AAC, m4a is a
  container fix and no re-encode happens. It converts only across codecs.

## 0.1.32 — 2026-11-25

- The queue takes one job per track at a time. Two jobs for the same track raced in ingest:
  one installed the file, the other saw the row, treated it as the worse copy and removed
  it. A queued duplicate is now skipped with "duplicate of job N".
- Ingest never renames over a file that has no row. An orphan from a rejected job used to be
  overwritten silently, which lost the track that owned that name.

## 0.1.31 — 2026-11-25

- The Downloads drawer is translated: summary, running/queued counts, missing list, every
  button and every state label, including the singular "1 de 1 faixa tem áudio".
- Settings explains itself: what the name, time zone and language drive; one line per
  maintenance action; what the model endpoint does, what it never does and what happens
  without it; what target level and buffer mean. The Email field is gone: nothing read it.
- `musicfy netcheck [--apply]` probes YouTube and SoundCloud from this address, checks
  whether IPv4 is faster and writes the settings that fit.
- `musicfy setup` writes 2 downloads at once on a virtual machine and 4 on a home machine.
- `DOMAIN.md` rewritten as a full guide: DNS (including Hostinger and the AAAA trap),
  Cloudflare mode, firewall, Caddy, the shared password, verification, updates, an SSH
  tunnel alternative and a troubleshooting table. `INSTALL.md` documents netcheck and the
  source limits; `README.md` points at both.

## 0.1.30 — 2026-11-25

- A `files` row whose file no longer exists is dropped before the "better copy" comparison.
  Comparing against a missing row deleted the download that had just landed, which is how
  four tracks ended up with no audio after a queue of duplicate jobs.

## 0.1.29 — 2026-11-25

- A track download request for a track that already has audio returns `already` instead of
  queueing another job, and one in-flight request per track is reused. A player retrying
  playback used to queue a job every twelve seconds, each with its own catalogue search.
- The upgrade action sends `{ upgrade: true }`, so asking for a better copy still works.
- Job lookups match `"trackId":1` exactly; the old `LIKE` also matched track 10.

## 0.1.28 — 2026-11-25

- Selection and ingest use the same 60% duration rule. The 80% ingest floor rejected a
  legitimate 232s master of a track listed as 294s, so SoundCloud had the track and the
  shelf still stayed empty.

## 0.1.27 — 2026-11-25

- When an update changes `bin/musicfy.mjs`, `musicfy update` re-runs itself with the new
  code before restarting, so an old updater never finishes the job with old logic.

## 0.1.26 — 2026-11-25

- `musicfy update` no longer dies with `The "code" argument must be of type number` after
  restarting a running app: it awaited `restart()` but the dispatcher did not await `update()`.
- Search rejects a hit shorter than 60% of the known track length at selection time, so a
  30 second SoundCloud preview no longer wins and gets thrown away; yt-dlp moves to the
  next result.
- INSTALL.md documents `MUSICFY_YTDLP_COOKIES` for the YouTube bot check.

## 0.1.25 — 2026-11-25

- Fix the last-resort search: it prefixed an already prefixed query, so it asked for
  `scsearch1:ytsearch1:Artist Title` and could never find anything. This is why every
  failed download ended in "clients and search failed" even when SoundCloud had the track.
- The fallback tries SoundCloud first with the full query and the title alone, takes one
  hit per query, and reports the real reason instead of the stale YouTube error.
- `MUSICFY_YTDLP_COOKIES=/path/cookies.txt` passes `--cookies` to yt-dlp, for an address
  YouTube requires a login on.
- Unit tests for the search plan and the blocked-address rule.

## 0.1.24 — 2026-11-25

- A YouTube 429, bot check or 403 stops the client ladder: the downloader goes to
  SoundCloud instead of spending minutes on clients that meet the same wall.
- Downloads use eight parallel fragments on the search path too, not only on a direct link.
- The client ladder honours the chosen download format instead of always transcoding to mp3.
- `MUSICFY_YTDLP_IPV4=1` adds `--force-ipv4` for a VPS with a slow IPv6 route, and
  `MUSICFY_PREFER_SOUNDCLOUD=1` asks SoundCloud first. Both are documented in INSTALL.md
  with concurrency guidance.

## 0.1.23 — 2026-11-25

- Home pick reason "your artist of the week, unheard lately" and the "Show all 2289"
  button, large TRACKS counts, the model-test "No answer: empty response" line and the
  "not a git checkout" note are translated.
- The Prep row no longer ends in a bare "never": it reads "22 never analysed".

## 0.1.22 — 2026-11-25

- Portuguese covers the pop-up messages: toasts now translate where they are created, so
  download, queue, cover, import and failure messages are no longer English.
- Server error messages and the A&R spoken lines have translations, and stats fragments
  split by bold markup ("1 track · 2 GB on disk") are translated as a whole.
- Specific sentence rules now run before generic word rules, so "10 tracks by X I don't
  have" is no longer half Portuguese; the "nunca played" patch patterns are gone.
- Track, artist, playlist and greeting names are left alone: data is not translated.
- Dates, times and sorting follow the selected language instead of the browser locale.
- The greeting uses the listener's timezone instead of the server's local time.
- New `bin/i18n-check.mjs` gate (`npm run i18n`) fails on duplicate keys, untranslated
  toasts and patch-style patterns.

## 0.1.21 — 2026-11-25

- Translate the remaining Home pick reasons: untouched for two months, more from an artist,
  same key, BPM/never played, worn out, and the fallback reason.

## 0.1.20 — 2026-11-25

- `musicfy setup` creates a `yt-dlp-musicfy` wrapper that uses the installed Node runtime
  and yt-dlp's open-source EJS challenge solver. New installs no longer need the manual
  wrapper procedure for YouTube signature/JS challenges.
- `musicfy update` creates/updates the wrapper for an existing install; an older build can
  run `musicfy setup --skip-deps` once.

## 0.1.19 — 2026-11-25

- Download errors now include the last yt-dlp reason instead of only "clients and search
  failed".
- If every YouTube client fails, the download retries a SoundCloud search before giving up;
  a VPS IP that YouTube blocks can still reach another free source.
- version 0.1.19.

## 0.1.18 — 2026-11-25

- Home mast: the greeting aligns to the top of the Flow/Resume stack instead of floating
  in the vertical middle of the card. It keeps the one-line greeting and removes the
  awkward empty band above it.
- The mast session sentence is translated: "new track this week" and the "at 12:12" time
  in "Você parou em …".

## 0.1.17 — 2026-11-25

- Portuguese covers the Prep page (EXPORTAR, PRONTAS PARA EXPORTAR, Prepare/Update counts,
  cue-point summaries, ready/Re-analyse, listening toggle), the search Include label, the
  playlist filter and Name sort, Upload as **Subir**, Liked Songs, Settings notes, and the
  A&R suggestion prompts.
- Singular counts read "1 faixa" instead of "1 faixas".

## 0.1.16 — 2026-11-25

- Settings uses two columns at up to 1100px, with equal-height rows, instead of one 880px
  column that left the right half of a desktop empty. One column on a phone.

## 0.1.15 — 2026-11-25

- Greeting is one line with the name inline, instead of a forced two-line break.
- Settings is one 880px column with the mode band across the top, so every card shares the
  same edges. The masonry columns are gone.

## 0.1.14 — 2026-11-25

- `musicfy doctor` now checks the default `ytdlp-venv/bin/yt-dlp`, not only `PATH`.
  A working install was being reported as missing because the venv is deliberately not on
  PATH.

## 0.1.13 — 2026-11-25

- Translate the remaining "Fresh in your library" rail and the small "NEWEST FIRST" label
  inside section headings.

## 0.1.12 — 2026-11-25

- Listener keeps A&R and Settings → Model endpoint. A&R is how playlists are requested in
  natural language; hiding it made the listener mode a dead end. Only Prep, harmonic tools,
  BPM/key chips and DJ exports remain hidden.

## 0.1.11 — 2026-11-25

- Listener keeps library maintenance: Fix covers, Fix metadata, Edit album and Choose
  cover remain available. Only Prep, A&R, harmonic tools, BPM/key chips and DJ exports are
  hidden.
- Cover repair falls back from a track search to an album search when a title does not
  match, and reports save/download failures separately from no match.
- `musicfy doctor` lists the covers folder so a VPS permission problem is visible.

## 0.1.10 — 2026-11-25

- Fix update checks on installs left on a detached HEAD by an older `install.sh`. The check
  compares against `origin/<branch>` and can repair a detached checkout; update now also
  reattaches to `main` instead of failing on `git pull`.
- `install.sh` updates stay on a local branch with an upstream.

## 0.1.9 — 2026-11-25

- Settings puts the Listener/DJ mode in a full-width band, so the three columns below start
  on one line instead of a tiny card staggering the first column.
- Settings shows the MUSICFY version, checks for updates, and can pull a new version with
  **Update now**. A restart is still required and the exact command is shown.
- Updates report whether the install is a git checkout, how many commits behind it is, and
  the on/off systemd restart command.
- `GET /api/update/status`, `POST /api/update`.

## 0.1.8 — 2026-11-25

- Settings → Mode: **Listener** and **DJ**.
  - Listener hides Prep, A&R, harmonic ordering, BPM/key chips, DJ set switches and every
    Rekordbox/Traktor/USB export. Tracks, uploads and playlists stay available.
  - DJ is the existing full bench.
- The mode is stored on the server, so every browser pointed at the same library follows it.
- Settings → Model endpoint shows a live green/red dot and a **Test connection** button. The
  card says the model is used by A&R/Ask only; covers, search, downloads and playback do not
  use it.
- Cover repair falls back to Deezer for tracks iTunes cannot match, and reports **could not
  be saved** separately from **no match**. `musicfy doctor` checks the covers folder.

## 0.1.7 — 2026-11-25

- Login page for the shared secret. It sets an HttpOnly cookie, keeps the password out of
  the URL, and rate-limits repeated failures.
- Portuguese (Brazil) interface, detected from the browser or chosen in Settings. The login
  page follows the browser language as well. Track, artist and album names are never
  translated.
- DOMAIN.md: a domain with automatic HTTPS through Caddy, with MUSICFY kept on
  `127.0.0.1` and the login in front of it.
- The installer binds to `127.0.0.1` by default; LAN and VPS access are deliberate.
- `musicfy status/start/stop/update` recognise an installed systemd service, so they do
  not report "not running" while systemd owns the process.

## 0.1.6 — 2026-11-25

- Agent install prompt for open-source terminal coding agents such as OpenCode and Hermes.
  It checks the machine, installs on localhost and verifies the health endpoint without
  opening a network port.

## 0.1.5 — 2026-11-25

- Fresh installs listen on `127.0.0.1` by default. Use `--bind=0.0.0.0` for access from a
  phone or another computer on the LAN, together with `musicfy token --rotate`.
- `install.sh` accepts `--root`, `--bind`, `--port` and `--token`, with or without `=`.
- The systemd unit runs as the user who invoked the installer, not as root.

## 0.1.2 — 2026-11-25

- Installation guide rewritten for someone who has never used a terminal: one numbered step
  at a time, the commands for macOS and Linux, a Docker route for Windows, expected output,
  and a troubleshooting table.
- README quick start now includes the prerequisite command for each OS instead of assuming
  Node and ffmpeg are already installed.
- Explicit platform table: macOS and 64-bit Linux are supported; Windows through Docker
  Desktop or WSL2; NAS through Linux containers; phones are clients only.
- README now includes demo screenshots and a platform table.

## 0.1.1 — 2026-11-25

Licensing and distribution notices.

- README: license section, SPDX identifier, and the separation between the code license
  and the music / third-party services.
- CONTRIBUTING.md: DCO sign-off and the limits of a DCO for future dual licensing.
- THIRD_PARTY.md: ffmpeg, yt-dlp, Node, Python and catalogue-data obligations; the Docker
  image keeps Debian's ffmpeg copyright and points at its corresponding source.
- Dockerfile: OCI license/source labels and the notices copied into the image.

## 0.1.0 — 2026-11-25

First installable release.

### Library
- SQLite library of tracks, albums, artists and playlists; no npm dependencies.
- Owned audio with a source ladder, download queue, retries and truncation guards.
- Uploads deduplicated by SHA-256 and by artist/title, with a better copy replacing a
  worse one.
- Metadata editing for one track or a whole album; hand edits win over catalogue repair.
- Album running order stored as `track_no`/`disc_no`, filled from iTunes or Deezer when
  missing and never overwriting an existing number.
- Album covers, cover picker, genre families and children's-music classification.

### Playback
- Browser player with queue, Flow, radio, likes and play history.
- Offline playback through a service worker on HTTPS, including iOS lock-screen resume.
- Loudness attenuation, key display in musical or Camelot notation.

### DJ prep and export
- Prep bench with analysis state per playlist, BPM/key/loudness and cue points.
- Rekordbox XML, Traktor NML and Pioneer CDJ USB export, plus a playlist ZIP.
- Harmonic ordering and Camelot wheel compatibility.

### Discovery
- Catalogue-backed search and A&R with outside-library downloads.
- Weekly recommendations, artist diversity, mood/style crates.
- Optional OpenAI-compatible model endpoint for parsing requests.

### Operations
- `musicfy` CLI: setup, serve, start/stop/status, logs, doctor, backup, restore, token,
  update, service install, open.
- `install.sh` for a zero-dependency clone into `~/.musicfy`.
- systemd and launchd units, Dockerfile, CI for unit/design/boot smoke.
- Environment-driven paths; no hardcoded `/opt` or `/media`.
- Database snapshots with `VACUUM INTO`, integrity verification and retention.

### Known limitations
- Single user; one shared token, no accounts or first-run password.
- No scanner for an existing folder yet; audio enters by download or upload.
- Analysis needs Python with librosa; the Docker image is larger than the Node service.
- Windows is not tested.
