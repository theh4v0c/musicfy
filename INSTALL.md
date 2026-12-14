# Installing MUSICFY

MUSICFY is a music library that runs on a computer you own. You use it in a web browser on
the same computer, or on your phone over your home network. It does not need an account,
a subscription or a cloud service.

This guide assumes you have never used a terminal. Do the steps in order. Copy one block
at a time, paste it, press Enter, and wait for it to finish before moving on.

If you only want the shortest path and your computer is a Mac or Linux, the
[README quick start](README.md#install) is four steps. This file explains every step and
what to do when something fails.

---

## 1. Check you have the right computer

MUSICFY runs on a computer, not on a phone or tablet. The phone is only a browser you use
to reach the computer.

| Your computer | What to do |
|---|---|
| **macOS 13+** (Apple Silicon or Intel) | Follow **Mac** below. |
| **64-bit Linux** (Debian, Ubuntu, Mint, Pop!_OS, Fedora, Arch and similar) | Follow **Linux** below. |
| **Windows 10 or 11** | Native (preview) from source, or Docker Desktop / WSL2. Follow **Windows** below. |
| **NAS / home server** | Follow **Docker** below if it can run Linux containers. |
| **Phone or tablet** | Do not install the server here. Open the address of the computer that runs it. |

You need a **64-bit** machine. MUSICFY also needs:

- **Node.js 22.13 or newer**
- **Python 3.10 or newer** with `python3-venv`
- **ffmpeg** and **ffprobe**
- **yt-dlp** (for downloads and streaming from the web)
- About **2 GB free** for the program, Python packages and database. Your music needs its
  own space.

The installer creates two Python environments under `~/.musicfy`:

- `ytdlp-venv` for downloading
- `essentia-venv` for audio analysis (BPM, key, loudness)

It does **not** install ffmpeg or Node. Those come from your operating system.

---

## 2. Words used in this guide

- **Terminal**: the black window where you type commands. On macOS it is called Terminal.
  On Windows it is PowerShell.
- **Command**: a line of text you paste into the terminal and run with Enter.
- **`~`**: your home folder. On macOS this is `/Users/yourname`; on Linux
  `/home/yourname`.
- **`localhost`**: this computer. `http://localhost:8710` means "port 8710 on the machine
  you are sitting at".
- **Port**: a numbered door on the computer. MUSICFY uses door `8710` by default.
- **Copy and paste**: select the text with the mouse, press `Command + C` on macOS or
  `Control + C` on Linux/Windows, click the terminal, then press `Command + V` or
  `Control + V`. Press Enter to run a command.

---

## 3. Mac

### The app: no terminal

If you do not want to use a terminal at all, install the app instead of following 3.1 to
3.8. It is the same engine and the same interface, with everything it needs inside it.

1. Download the DMG for Apple Silicon from
   <https://github.com/theh4v0c/musicfy/releases/latest>. An Intel Mac uses the terminal
   install below; there is no Intel build yet.
2. Open the DMG and drag **MUSICFY** into **Applications**.
3. Open **MUSICFY** from Applications. macOS refuses any app that is not notarized: open
   **System Settings → Privacy & Security**, scroll to the message about MUSICFY, and press
   **Open Anyway**. You only do this once.
4. Press **File → Add music folder…** and choose a folder you already have. The files stay
   where they are; nothing is copied, moved or uploaded.
5. The app walks you through five screens: a short promise that everything stays on this
   computer, your name, your city, DJ or listener, and a music folder. Each one can be
   skipped, and **Settings → You → Run setup again** replays it.

The app keeps its database, covers, logs and downloads in
`~/Library/Application Support/MUSICFY`; the audio it downloads goes to `~/Music/MUSICFY`.
It needs no Node, no Homebrew and no service. To remove it, drag it to the Trash from
Applications and delete that folder; your own music folder is untouched.

BPM and key analysis is the one thing the app does not bundle, because the analyser is a
Python and librosa environment of a few hundred megabytes. Library, playback, search,
downloads, playlists and DJ export all work without it. If you want analysis too, use the
terminal install below, which creates it.

### 3.1 Open Terminal

Press `Command + Space`, type `Terminal`, and press Enter. A window with a prompt appears.

### 3.2 Install the helper programs

MUSICFY uses Homebrew to install Node, Python and ffmpeg. Check whether Homebrew is
already installed:

```sh
brew --version
```

If that prints a version, skip to the next block. If it says `command not found`, install
Homebrew first:

```sh
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
```

Homebrew may ask for your password. It is the same password you use to unlock the Mac.
When it finishes, it prints two commands to add Homebrew to your PATH; run the two lines
it shows, then close and reopen Terminal.

Now install the helpers:

```sh
brew install node ffmpeg python git
```

This can take several minutes. When it returns to the prompt, continue.

### 3.3 Check the versions

Run each line. You should see a version number for each.

```sh
node -v
python3 --version
ffmpeg -version
```

`node -v` must print **v22.13.0 or higher**. If it prints an older version, run
`brew upgrade node` and check again.

### 3.4 Install MUSICFY

Paste this whole line and press Enter:

```sh
curl -fsSL https://raw.githubusercontent.com/theh4v0c/musicfy/main/install.sh | sh
```

What this does:

1. downloads the MUSICFY source into `~/.musicfy/app`
2. runs `musicfy setup`, which creates `~/.musicfy` for your data and the two Python
   environments
3. links the `musicfy` command into `~/.local/bin`

It can take 5 to 10 minutes because it downloads Python packages. **Leave the window
open.** When it finishes you should see a line like:

```
MUSICFY is at http://localhost:8710
```

### 3.5 Start MUSICFY

```sh
musicfy start
```

You should see:

```
Started  pid 12345 · http://localhost:8710
```

The terminal can now be closed; the server keeps running in the background. To stop it
later, run `musicfy stop`.

If you see `musicfy: command not found`, close Terminal, open it again, and run
`musicfy start`. If it still fails, run this once and try again:

```sh
export PATH="$HOME/.local/bin:$PATH"
```

### 3.6 Open it

Open <http://localhost:8710> in Safari, Chrome, Firefox or Edge. The first page is Home.
The first start creates the database automatically.

A new install asks once: **I am a DJ** or **I am a listener**. The choice is stored on the
server and applies to every browser. **Settings > Mode** changes it later. The store instance
is set to Listener deliberately; the owner's Pi is DJ.

### 3.7 Add music

Two ways, and the first is the one for a folder you already keep:

- **Settings > Library folder.** Point it at a folder, or at one playlist file, and press
  **Scan folder**. The audio is registered where it already is: nothing is copied, moved or
  renamed, and deleting a track later leaves the file on disk. Playlists written by Traktor
  (`.nml`), rekordbox (`.xml`), `.m3u`/`.m3u8` and `.pls` are imported with their order, and
  the BPM and key they already carry are kept instead of being analysed again.
- **Library > Upload files / Upload a folder.** Uploaded files are copied into
  `~/.musicfy/owned`, which is what you want for a one-off import from another machine.

A scan started from the machine MUSICFY runs on may read any folder that user can read. From
another machine (or through a reverse proxy) it is limited to the folders listed in
`MUSICFY_MUSIC_ROOTS`, separated by `:` (`;` on Windows):

```sh
MUSICFY_MUSIC_ROOTS=/home/me/Music:/mnt/drive/Sets
```

The scan is an import, not a sync: a file deleted from the folder stays in the library until
you remove it there. Scanning a playlist that was imported before replaces its tracks and
order with the file's current contents, so edits made inside MUSICFY are not kept.

### 3.8 Make it start automatically (optional)

If you want MUSICFY to come back after a restart:

```sh
musicfy service install
```

On macOS this writes a launchd job. On Linux this writes a systemd unit. Run it as your
normal user, not with `sudo`; it prints the `sudo` command if it cannot install it itself.

### 3.9 Use it from your phone (optional)

Your phone must be on the same Wi-Fi as the computer. The installer binds MUSICFY to the
computer only; the first command below opens it to your home network.

1. Allow other devices on your network, then set a token:

   ```sh
   musicfy setup --root ~/.musicfy --bind=0.0.0.0
   musicfy token --rotate
   ```

   The token is printed once. Copy it somewhere safe.

2. Find the computer's local address:

   macOS:

   ```sh
   ipconfig getifaddr en0
   ```

   Linux:

   ```sh
   hostname -I
   ```

   It prints something like `192.168.1.50`.

3. Restart and open the address on the phone:

   ```sh
   musicfy restart
   ```

   On the phone, open `http://192.168.1.50:8710/`. Replace the address with the one from
   step 2 and enter the token on the login page.

If the phone cannot connect, check that both devices are on the same Wi-Fi and that the
computer's firewall allows port 8710. Plain `http://` on the LAN is enough for browsing;
offline playback and "install app" need HTTPS (a reverse proxy or VPN).

---

## 4. Linux

These commands are for **Debian, Ubuntu, Mint, Pop!_OS** and similar. For Fedora or Arch,
see the notes after the block.

### 4.1 Open Terminal

Press `Control + Alt + T`. If that does nothing, open your applications menu and search
for **Terminal**.

### 4.2 Install the helper programs

Copy this whole block, paste it, and press Enter:

```sh
sudo apt update
sudo apt install -y curl git ffmpeg python3 python3-venv
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
```

`sudo` asks for your login password. You will not see dots while typing; that is normal.

**Fedora:**

```sh
sudo dnf install -y curl git ffmpeg python3 nodejs
```

If `node -v` is below 22.13 after this, install Node 22 from
<https://nodejs.org/en/download> or use NodeSource for RPM-based systems.

**Arch:**

```sh
sudo pacman -S --needed curl git ffmpeg python nodejs npm
```

### 4.3 Check the versions

```sh
node -v
python3 --version
ffmpeg -version
```

`node -v` must be **v22.13.0 or higher**.

### 4.4 Install MUSICFY

```sh
curl -fsSL https://raw.githubusercontent.com/theh4v0c/musicfy/main/install.sh | sh
```

Wait until it prints `MUSICFY is at http://localhost:8710`. The Python step takes several
minutes.

### 4.5 Start it

```sh
musicfy start
```

You should see `Started pid ...` and `http://localhost:8710`. The terminal can be closed.
To stop it later, run `musicfy stop`.

If `musicfy` is not found, close the terminal, open it again, and run `musicfy start`.
Alternatively:

```sh
export PATH="$HOME/.local/bin:$PATH"
```

### 4.6 Open it, add music, optional service

Open <http://localhost:8710>, then follow **3.6**, **3.7**, **3.8** and **3.9** above. The
commands are the same on Linux.

---

## 4.9 Reaching it from outside the house

The easiest route is in the app: **Settings → Access from anywhere**. It downloads Cloudflare's
client once and shows a public https address; the pairing QR uses it. No account and no router
setup, but the address is new each time it starts.

If you want a stable hostname, or prefer to manage the tunnel yourself, pick one of these:

**Tailscale** (simplest, no domain): install Tailscale on the server and on the phone, sign in
to the same tailnet, then use `http://<machine>.<tailnet>.ts.net:8710` as the public address in
Settings → Pair a device.

**Cloudflare Tunnel** (your own hostname): install `cloudflared`, run a named tunnel pointing at
`http://127.0.0.1:8710`, and put the hostname in the same field.

**Your own VPS**: an SSH reverse tunnel from the server plus a reverse proxy on the VPS.

Set `MUSICFY_TOKEN` before the server is reachable from the internet. With a token set, a paired
device counts as authenticated and every other request needs the token or the login page.

## 5. Windows

MUSICFY runs natively on Windows 10/11 x64 from the source tree. There is no Windows
installer or desktop app published yet, and BPM/key analysis needs a Python environment that
these steps do not install (Prep says "not installed" and hides the button). Everything else
works: library, playlists, downloads, streaming, covers, ZIP export and remote control.

### Windows option A: the installer

1. Download **MUSICFY-<version>-windows-x64-setup.exe** from
   <https://github.com/theh4v0c/musicfy/releases/latest>.
2. Run it. It installs under `%LOCALAPPDATA%\Programs\MUSICFY` for the current user, with no
   administrator prompt, and offers to open the app when it finishes.
3. Your library and database live in `%APPDATA%\MUSICFY`.

Windows may show "Windows protected your PC" because the installer is not code signed yet:
**More info** then **Run anyway**.

BPM/key analysis is not included: Prep reports that it is not installed and hides the button.

### Windows option A2: from source

You need **Node.js 22 or newer** (x64), **ffmpeg**, **ffprobe** and **yt-dlp**.

1. Install Node.js from <https://nodejs.org> (LTS, x64). Close and reopen PowerShell.
2. Download the project: open <https://github.com/theh4v0c/musicfy>, **Code** →
   **Download ZIP**, extract it so that `C:\musicfy\package.json` exists.
3. Put the three programs in `C:\musicfy\bin`:

   ```powershell
   mkdir C:\musicfy\bin
   ```

   - **ffmpeg and ffprobe:** download
     <https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip>, open it, and copy
     `ffmpeg.exe` and `ffprobe.exe` from its `bin` folder into `C:\musicfy\bin`.
   - **yt-dlp:** download
     <https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe> into
     `C:\musicfy\bin`.

4. Start the engine. Paste this whole block into PowerShell:

   ```powershell
   $env:MUSICFY_HOME = "$env:APPDATA\MUSICFY"
   $env:MUSICFY_FFMPEG = "C:\musicfy\bin\ffmpeg.exe"
   $env:MUSICFY_FFPROBE = "C:\musicfy\bin\ffprobe.exe"
   $env:MUSICFY_YTDLP = "C:\musicfy\bin\yt-dlp.exe"
   $env:MUSICFY_BIND = "127.0.0.1"
   node C:\musicfy\core\core.js
   ```

5. Open <http://localhost:8710>.

Stop it with `Ctrl + C`. It runs in that window: to start it again, paste the same block.
To reach it from other devices on the house, remove the `MUSICFY_BIND` line and allow Node
through the Windows Firewall prompt.

`MUSICFY_HOME` is required on Windows: without it the default data folder is `/opt/musicfy`.
Your library and database live in `%APPDATA%\MUSICFY`.

### Windows option B: Docker Desktop

1. Install **Docker Desktop** from <https://www.docker.com/products/docker-desktop/>.
   Restart the computer when it asks.
2. Open the Start menu, type `PowerShell`, and open **Windows PowerShell**.
3. Download the project. The easiest way without Git:
   - open <https://github.com/theh4v0c/musicfy>
   - click the green **Code** button
   - click **Download ZIP**
   - extract the ZIP, then rename or move the extracted folder so the path is
     `C:\musicfy` (that folder must contain `package.json`)
4. In PowerShell, go to that folder:

   ```powershell
   cd C:\musicfy
   ```

5. Build the image. This downloads Node, ffmpeg and Python packages and can take
   10 minutes or more:

   ```powershell
   docker build -t musicfy .
   ```

6. Make a folder for your music, for example `C:\music`, then start the container:

   ```powershell
   docker run -d --name musicfy -p 8710:8710 -v musicfy-data:/data -v C:\music:/music musicfy
   ```

7. Open <http://localhost:8710>.

Useful Docker commands:

```powershell
docker logs musicfy
docker stop musicfy
docker start musicfy
docker rm -f musicfy
```

If port 8710 is busy, change the first number: `-p 8711:8710`, then open
<http://localhost:8711>.

On a home network, add a token so other devices must authenticate. Replace
`replace-with-a-long-random-text` with a long phrase only you know:

```powershell
docker rm -f musicfy
docker run -d --name musicfy -p 8710:8710 -v musicfy-data:/data -v C:\music:/music -e MUSICFY_TOKEN=replace-with-a-long-random-text musicfy
```

### Windows option C: WSL2

1. Install WSL2 and Ubuntu from the Microsoft Store or with `wsl --install` in PowerShell.
2. Open the Ubuntu app.
3. Follow the **Linux** steps above inside Ubuntu.

The files inside WSL2 are separate from `C:\`; use the Ubuntu home folder for
`~/.musicfy`.

---

## 6. Docker on Linux or macOS

```sh
git clone https://github.com/theh4v0c/musicfy.git
cd musicfy
docker build -t musicfy .
docker run -d --name musicfy -p 127.0.0.1:8710:8710 \
  -v musicfy-data:/data -v "$HOME/Music":/music musicfy
```

Open <http://localhost:8710>. The image runs as the `node` user; the music folder must be
readable by it. For access from another device, publish `8710:8710` instead of
`127.0.0.1:8710:8710` and set `MUSICFY_TOKEN`.

There is no prebuilt image on Docker Hub yet; the `docker build` step builds it locally.

---

## 7. If something goes wrong

First run:

```sh
musicfy doctor
```

It prints a line for Node, ffmpeg, yt-dlp, the analyser, the database, HTTP and disk, and
tells you which one failed.

`musicfy setup` creates `yt-dlp-musicfy`, a wrapper that runs yt-dlp with the installed
Node runtime and the open-source EJS challenge solver. `musicfy update` creates the same
wrapper for an existing install. If you upgraded from an older build, run
`musicfy setup --root "$HOME/.musicfy" --skip-deps` once.

| What you see | What it means | What to do |
|---|---|---|
| `musicfy: command not found` | `~/.local/bin` is not in your PATH | `export PATH="$HOME/.local/bin:$PATH"`, or close and reopen Terminal |
| `Failed to start` | the server could not stay up | `musicfy logs`, then `musicfy doctor` |
| `EADDRINUSE` or "port in use" | another program uses 8710 | `musicfy start --port=8711`; open <http://localhost:8711> |
| `ffmpeg` or `ffprobe` missing | the helper is not installed | install it (section 3.2 or 4.2), then `musicfy doctor` |
| `yt-dlp` missing | downloads will not work | run `musicfy setup` again without `--skip-deps` |
| analyser missing | BPM/key analysis will not run | run `musicfy setup` again; it creates `essentia-venv` |
| Permission denied on a music folder | the user cannot read that folder | move the files to a folder you own, or fix permissions |
| Phone cannot reach it | different network, firewall, or wrong address | use the computer's LAN IP, the same Wi-Fi, and allow port 8710 |
| Page loads but is empty | no music has been added | Library → **Upload files** |
| Old interface after an update | the browser cached the old files | hard reload (`Command + Shift + R` or `Control + Shift + R`) |

Logs live in `~/.musicfy/logs/musicfy.log`:

```sh
musicfy logs
musicfy logs -f
```

`-f` follows new lines; press `Control + C` to stop following.

---

## 8. Updating and removing

### Update

Take a backup first:

```sh
musicfy backup
```

Then, if you installed with `install.sh`:

```sh
musicfy update
```

`musicfy update` runs `git pull` in `~/.musicfy/app`. If the repository is private,
configure a read-only GitHub deploy key on that machine first, or the pull will fail. If
MUSICFY runs as a systemd service, the command prints the restart line:
`sudo systemctl restart musicfy`.

Settings also shows the installed version and **Check for updates**. **Update now** pulls
the code, but the running process keeps the old version until MUSICFY is restarted. The
footer prints the restart command for the way it is running.

### Update an install without git

`install.sh --local`, a downloaded archive, or a folder copied from another machine has no
`.git`. From `0.1.46` the same command updates it from the published release:

```sh
musicfy update
```

It downloads the latest release, verifies the archive, keeps the previous code in
`~/.musicfy/backups/code-<version>-<stamp>`, and swaps it in. Your database, covers, audio
and `musicfy.env` are not touched.

An install older than `0.1.46` has no release updater yet. Run this bootstrap once, in the
code folder (`~/.musicfy/app` by default):

```sh
curl -fsSL https://raw.githubusercontent.com/theh4v0c/musicfy/main/bin/update-bundle.mjs -o /tmp/musicfy-update.mjs
node /tmp/musicfy-update.mjs ~/.musicfy/app
musicfy restart
```

After that, `musicfy update` handles it. Settings → **Check for updates** reports the
published version in both kinds of install, and **Update now** applies it; on a PID-file
install it restarts itself, under systemd it prints the restart line.

If you installed with npm:

```sh
npm i -g musicfy@latest
musicfy restart
```

If you use Docker, download the new source and run `docker build` and `docker run` again.
The `musicfy-data` volume keeps your database.

### Remove

```sh
musicfy service uninstall
musicfy stop
rm -rf ~/.musicfy
rm -f ~/.local/bin/musicfy
```

**This deletes the database, settings and uploaded audio inside `~/.musicfy`.** If
`MUSICFY_OWNED` points at another folder, that music is separate and is not removed by
this command. Keep a `musicfy backup` first if you might return.

Docker:

```sh
docker rm -f musicfy
docker volume rm musicfy-data
```

Your music in `C:\music` or `~/Music` is not touched.

---

## 9. Advanced: manual install, settings and services

<details>
<summary>Show the manual route and every environment variable</summary>

### Manual install

```sh
git clone https://github.com/theh4v0c/musicfy.git
cd musicfy

python3 -m venv essentia-venv
./essentia-venv/bin/pip install librosa numpy scipy

python3 -m venv ytdlp-venv
./ytdlp-venv/bin/pip install -U yt-dlp

export MUSICFY_HOME="$PWD"
export MUSICFY_OWNED="/path/to/your/music"
node core/core.js
```

The first boot creates `data/`, `logs/` and the schema. Nothing has to be seeded.

### Environment variables

| variable | default | what it is |
|---|---|---|
| `MUSICFY_HOME` | `/opt/musicfy` | root for data, logs, backups, venvs |
| `MUSICFY_DATA` | `$MUSICFY_HOME/data` | database, settings, caches, covers |
| `MUSICFY_OWNED` | `$MUSICFY_HOME/owned` | the audio library (may be another mount) |
| `MUSICFY_DB` | `$MUSICFY_DATA/musicfy.db` | the SQLite file |
| `MUSICFY_BIN` | `$MUSICFY_HOME/ytdlp-venv/bin` | where the downloader lives |
| `MUSICFY_YTDLP` | `$MUSICFY_BIN/yt-dlp-musicfy` after setup, otherwise `$MUSICFY_BIN/yt-dlp` | the downloader wrapper |
| `MUSICFY_PYTHON` | `$MUSICFY_HOME/essentia-venv/bin/python` | the analyser interpreter |
| `MUSICFY_FFMPEG` | found on `PATH` | ffmpeg |
| `MUSICFY_FFPROBE` | found on `PATH` | ffprobe |
| `MUSICFY_BACKUP_DIR` | `$MUSICFY_HOME/backups` | nightly snapshots |
| `MUSICFY_PORT` | `8710` | listen port |
| `MUSICFY_BIND` | `0.0.0.0` | listen address |
| `MUSICFY_TOKEN` | unset | optional shared secret |
| `MUSICFY_ORIGINS` | unset | extra allowed origins behind a proxy |
| `MUSICFY_DOWNLOAD_CONCURRENCY` | `4` | downloads at once; 1–2 on a server address YouTube throttles |
| `MUSICFY_YTDLP_IPV4` | unset | `1` adds `--force-ipv4`; use it when a VPS IPv6 route is slow |
| `MUSICFY_PREFER_SOUNDCLOUD` | unset | `1` asks SoundCloud first, for addresses YouTube blocks |
| `MUSICFY_YTDLP_COOKIES` | unset | path to a `cookies.txt`; yt-dlp then logs in to YouTube |
| `MUSICFY_COUNTRY` | unset | two-letter catalogue storefront when Settings has none |

### Downloads on a server address

YouTube treats a home connection and a rented server differently. A home line gets the
full-speed stream. A VPS often gets `429 Too Many Requests`, `Sign in to confirm you're not
a bot`, or a slow IPv6 route — and each retry costs time before the next source is tried.

`musicfy setup` writes a starting value: **4 downloads at once on a home machine, 2 on a
virtual machine**. It also creates `yt-dlp-musicfy`, the wrapper that gives yt-dlp a
JavaScript runtime and the open-source EJS challenge solver.

Run the address check once after installing:

```sh
musicfy netcheck
```

It makes one request to YouTube and one to SoundCloud and prints what this address can do:

```
youtube     bot check
soundcloud  ok · 1136 ms
youtube -4  bot check

What to do:
  - YouTube wants a login from this address. Download a cookies.txt while logged in and set
    MUSICFY_YTDLP_COOKIES=/path/cookies.txt.
  - SoundCloud works here, so it is tried first.
```

Then apply what it recommends:

```sh
musicfy netcheck --apply
musicfy restart
```

`--apply` only writes the keys it can justify: `MUSICFY_PREFER_SOUNDCLOUD=1` when YouTube is
blocked and SoundCloud works, `MUSICFY_YTDLP_IPV4=1` when the IPv4 route is measurably
faster, and a concurrency of 1 or 2 when the address is rate limited.

The flags, if you prefer to set them by hand:

| setting | when |
|---|---|
| `MUSICFY_DOWNLOAD_CONCURRENCY=1` | a `429` appears; one job at a time, then wait |
| `MUSICFY_DOWNLOAD_CONCURRENCY=2` | a server address; two jobs finish faster than four that trip the limit |
| `MUSICFY_YTDLP_IPV4=1` | the IPv4 route is faster than IPv6 (`netcheck` measures it) |
| `MUSICFY_PREFER_SOUNDCLOUD=1` | YouTube asks for a login, SoundCloud answers |
| `MUSICFY_YTDLP_COOKIES=/path/cookies.txt` | tracks that only exist on YouTube |

Concurrency 1 is the safest against a rate limit, but one slow retry then blocks every
other job; 2 usually finishes a queue faster without tripping the limit again.

### YouTube requires a login

`Sign in to confirm you're not a bot` is about the address, not about a player client.
Every YouTube client meets the same wall, so the downloader stops walking the list and
tries SoundCloud instead. Tracks that only exist on YouTube need a session.

Export cookies from a browser where you are logged in to YouTube, on a computer you trust:

```sh
# with yt-dlp installed locally, this reads the browser and writes a cookie jar
yt-dlp --cookies-from-browser chrome --cookies /tmp/yt-cookies.txt   --skip-download "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
```

Copy it to the server and point MUSICFY at it:

```sh
scp /tmp/yt-cookies.txt root@YOUR_SERVER:/root/.musicfy/cookies.txt
ssh root@YOUR_SERVER 'chmod 600 /root/.musicfy/cookies.txt'
```

```ini
MUSICFY_YTDLP_COOKIES=/root/.musicfy/cookies.txt
```

```sh
musicfy restart
```

Treat the file as a password: it is a live session. Export it again when it expires, and
delete it from the laptop afterwards.

### Playback in the car

A phone in a car is the harshest place for a web player: the screen locks, the browser is
backgrounded, the network hands off between cells, and iOS may evict a Safari tab that has
been idle. Three things matter.

1. **Install it to the Home Screen.** In Safari: Share → Add to Home Screen. A standalone
   web app is much less likely to be discarded than a tab, keeps the lock-screen controls,
   and starts without the browser UI. It needs HTTPS (see `DOMAIN.md`); the icon and the
   manifest are already in the build.
2. **Keep the library local when you can.** `Save for offline` writes the file to the
   device, and a saved track plays from the device instead of the network. On a long drive
   through bad coverage, that is the difference between continuous music and silence.
3. **Read the log if it stops.** Settings → **Copy playback log** collects what the phone
   saw (lock, unlock, pause, stall, buffer ahead, play blocked) and what the server saw
   (each media request with its byte range and timing). Paste it in a report; it says
   whether the phone stopped asking for audio or the server stopped answering.

The server sends `ETag`, `Last-Modified` and `Accept-Ranges` on audio and honours
`If-Range`, so a phone that loses signal can resume the same byte range instead of
restarting the track. It also answers `HEAD`, which players use to probe a file.

If playback stops at every track boundary rather than mid-track, check that the queue has a
next track (Playback → Buffer ahead is not `off`) and that Low Power Mode is not on: iOS
pauses background media in Low Power Mode on some devices.

### Catalogue country

The catalogue is not one store. iTunes serves a different selection per country: a release
that exists in Brazil can be missing from the US store, with another tracklist and another
duration. MUSICFY used the US storefront everywhere, which matched a Brazilian library
against the wrong catalogue.

Settings → **Catalogue country** takes two letters (`BR`, `PT`, `US`). Left empty, it
follows the country from the city set in Settings; `MUSICFY_COUNTRY` covers a server with
no city. The choice applies to catalogue searches, artist pages, album tracklists and
artwork.

The answer never depends on iTunes alone: when a storefront returns nothing for a query,
Deezer (keyless, country-agnostic) fills the songs, and album artwork already asks Deezer
first. Set the country while travelling or researching another market; nothing in the
library is rewritten.

### What still cannot be downloaded

These are limits of the sources, not of MUSICFY:

| Message | Meaning |
|---|---|
| `This video is DRM protected` | SoundCloud requires a paid account for that track; upload the file instead |
| `truncated audio: 30s of 343s` | the only match is a preview or a clip; the search moves to the next result, then gives up |
| `no source in search` | neither YouTube nor SoundCloud carries it, or the address is blocked |

Uploading the file from a home computer always works and is the fallback that never depends
on an address.

`musicfy.env` under the data root holds the same values and is written with mode 600.
The `install.sh` and `musicfy setup` routes use `~/.musicfy` as `MUSICFY_HOME` and write
`MUSICFY_BIND=127.0.0.1`; `/opt/musicfy` and `0.0.0.0` are only the defaults when the
program is started without the wrapper. Pass `--bind=0.0.0.0` when you want the LAN.

### systemd

```ini
[Unit]
Description=MUSICFY
After=network-online.target

[Service]
WorkingDirectory=/opt/musicfy/app
EnvironmentFile=/opt/musicfy/musicfy.env
Environment=PATH=/usr/local/bin:/usr/bin:/bin
ExecStart=/usr/bin/node --no-warnings /opt/musicfy/app/core/core.js
Restart=always
RestartSec=3
User=musicfy

[Install]
WantedBy=multi-user.target
```

`musicfy service install` writes this for you and prints the `sudo` commands when it is not
running as root.

### Adding your own model endpoint

Settings → **Model endpoint** stores `llm_base_url`, `llm_model` and `llm_api_key` in
`data/settings.json`. Any OpenAI-compatible server works. Leave the key blank to keep the
stored one; changing the base URL clears the key.

### Security

- A new install listens on `127.0.0.1`. For a trusted LAN, run
  `musicfy setup --root ~/.musicfy --bind=0.0.0.0`, then set a token:
  `musicfy token --rotate`, and restart. This is not for public internet exposure.
- On a VPS, keep `127.0.0.1` and use an SSH tunnel or an authenticated HTTPS proxy. HTTPS
  is also required for offline playback on iOS.
- Do not port-forward it directly to the internet. There are no per-user accounts.
- `SECURITY.md` explains how to report a vulnerability.

</details>
