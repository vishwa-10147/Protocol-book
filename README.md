<div align="center">

<img src="build/icon.png" alt="Protocol Book icon" width="128" height="128">

# Protocol Book

**A personal ledger for the routines you want to keep.**
Decide once, when you are calm. Then tick it off every day.

[![Build](https://github.com/vishwa-10147/Protocol-book/actions/workflows/build.yml/badge.svg)](https://github.com/vishwa-10147/Protocol-book/actions/workflows/build.yml)
![Platforms](https://img.shields.io/badge/platforms-Windows%20%7C%20macOS%20%7C%20Linux-2446E8)
![Electron](https://img.shields.io/badge/built%20with-Electron-47848F)
![License](https://img.shields.io/badge/license-MIT-0B8F6A)
![Network](https://img.shields.io/badge/network-off%20by%20default-6B7684)

[Download](#download) · [Features](#features) · [How ids work](#how-ids-work) · [Your data](#your-data) · [Security](#security-and-privacy) · [Build from source](#build-from-source)

</div>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/today-dark.png">
    <img src="docs/today.png" alt="The Today view: a checklist of active protocols with streaks and reminder times" width="820">
  </picture>
</p>

## Why

Good routines fail at the moment you have to decide what to do. Protocol Book lets you decide once, when you are calm, and keep that decision somewhere you can find it, change it and trust it.

Each protocol is a small, named entry: **when** it applies, the **working** (the steps), when it is **done**, and the **rules**. Names are one word or an abbreviation, such as `SLEEP8` or `DEEPWORK`, and each name is hashed to a stable three-digit id.

## Features

**Every day**
- **Today view.** A checklist of your active protocols. Tick each one off; the app counts your streak.
- **When and done-when.** Each protocol records the situation that starts it and how you know it is finished.
- **Reminders.** Give a protocol a time and you get a native system notification on days it is not yet done. Reminders missed while the computer slept fire when it wakes.
- **Runs in the tray.** Closing the window keeps reminders running (Windows and macOS; optional on Linux). It can open at login.
- **Review dates.** Any protocol not reviewed for 30 days is flagged, so the book does not go stale.

**The book**
- **Hashed ids.** `id = SHA-256(NAME) mod 900 + 100`, always three digits from 100 to 999. Same name, same id, on every computer.
- **Collision handling.** If two names land on the same id, the app suggests three free alternative names, or lets you type your own.
- **Tags and notes.** Tags stay the same when you rename a protocol, unlike the id, so they are the safe way to group and find things.
- **Status control.** `ACTIVE`, `IDLE` or `DEACTIVATED`, with filters and search by id, name or `#tag`.
- **Export and import.** A copy as JSON or a readable TXT, and import a JSON book back in.

**Your data**
- **One JSON file you own,** rewritten after every action. Put it anywhere, for example a synced folder.
- **Dated backups.** Every save keeps the previous version, and up to one dated snapshot every 10 minutes, kept for 90 days. Restore any of them from the File menu.
- **Undo delete.** A delete can be undone for a few seconds (button or Ctrl+Z).
- **Never overwritten by mistake.** Writes are atomic. A damaged file, or one from a newer version of the app, is reported and left untouched; the app goes read-only until it is fixed.
- **Private.** No accounts, no telemetry. The app makes no network connections unless you turn on update checks.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshot-dark.png">
    <img src="docs/screenshot.png" alt="The book: each protocol with its id, tags, when, working, done-when and rules" width="820">
  </picture>
</p>

## Download

Pre-built apps are attached to every [Release](https://github.com/vishwa-10147/Protocol-book/releases).

| System | File | Notes |
|---|---|---|
| Windows | `ARC-Setup-1.1.0.exe` | Installer with a desktop shortcut. Can update itself. |
| Windows | `ARC-1.1.0-portable.exe` | Runs without installing. Update by downloading again. |
| macOS | `ARC-1.1.0-x64.dmg` | Intel Macs |
| macOS | `ARC-1.1.0-arm64.dmg` | Apple Silicon Macs |
| Linux | `ARC-1.1.0.AppImage` | Mark as executable, then double-click. Can update itself. |

Each release also lists `SHA256SUMS.txt`, so you can check a download.

### First launch

The apps are not code-signed, so your system will warn you the first time.

- **Windows:** "Windows protected your PC" → **More info** → **Run anyway**.
- **macOS:** right-click the app → **Open** → **Open**. If macOS says the app is damaged, run `xattr -cr "/Applications/Protocol Book.app"`.
- **Linux:** `chmod +x ARC-1.1.0.AppImage`, then run it.

Computers managed by a school or employer may block unsigned apps by policy. In that case, ask your administrator to allow it.

### Updates

Your version is shown at the bottom of the window (and in **Help → About Protocol Book**). Compare it with the newest one on the [Releases](https://github.com/vishwa-10147/Protocol-book/releases) page, or click **Check for updates** next to it.

Automatic update checks are **off** until you turn them on in **Options → Check for updates automatically**. **Options → Check for updates now…** works at any time. When an update is found, the app asks before downloading and before restarting.

The Windows installer and the Linux AppImage can update themselves. macOS only lets signed apps replace themselves, and the portable `.exe` has nowhere to install to, so on those the app opens the Releases page instead. Version 1.0.0 had no updater: install 1.1.0 once by hand.

## How ids work

```text
id = SHA-256(NAME in UPPERCASE) mod 900 + 100
```

The id is a label, not a priority: a small number does not mean an important protocol.

Names must be a single word or an abbreviation, using letters and numbers only (2 to 16 characters). They are stored in uppercase, so `sleep8` and `SLEEP8` are the same protocol.

With 900 possible ids, two names will eventually collide. As a rough guide, the chance reaches about one in two at around 35 protocols. When it happens, the app tells you which protocol already holds the id and offers three free alternatives.

Renaming a protocol changes its id. Tags, notes, the created date, status and streak stay with it, so refer to a protocol by tag if you expect to rename it.

<p align="center">
  <img src="docs/collision.png" alt="Collision dialog suggesting three free names" width="640">
</p>

## Your data

Everything is stored in a single file, `protocol-book.json`. By default it lives here:

| System | Location |
|---|---|
| Windows | `%APPDATA%\Protocol Book\protocol-book.json` |
| macOS | `~/Library/Application Support/Protocol Book/protocol-book.json` |
| Linux | `~/.config/Protocol Book/protocol-book.json` |

**Moving it.** **File → Move book to another folder…** puts it anywhere, for example a Dropbox, OneDrive or Syncthing folder. If that folder already has a book, the app asks which one to keep. The old file is left in place as a copy. Do not run the app on two computers against the same synced file at the same moment.

**Backups.** A `backups` folder sits next to the book. It holds dated snapshots (at most one every 10 minutes; the newest 30 are kept, plus one per day for 90 days) and a snapshot taken before any upgrade or restore. `protocol-book.json.bak` is always the version just before the last save. **File → Restore from backup…** restores any of them, and saves your current book as a backup first, so a restore can be undone the same way.

**The format.** The file carries a `version` number. When a new version of the app changes the format, it upgrades older books automatically, after saving a `before-v2`-style snapshot of the original. A book saved by a *newer* app is never opened for writing by an older one.

```json
{
  "book": "Protocol Book",
  "version": 2,
  "updated": "2026-11-29T10:15:00.000Z",
  "protocols": [
    {
      "id": 270,
      "name": "SLEEP8",
      "status": "ACTIVE",
      "trigger": "At 10:30 PM",
      "working": "Lights out by 11 PM.\nPhone charges outside reach.",
      "doneWhen": "In bed with the lights off by 11",
      "rules": "No screens for the last 30 minutes.\nSame wake time on weekends.",
      "notes": "",
      "tags": ["health", "night"],
      "remind": "07:00 22:30",
      "created": "2026-11-22T07:30:00.000Z",
      "reviewed": "2026-11-26T08:00:00.000Z",
      "log": ["2026-11-27", "2026-11-28", "2026-11-29"],
      "dayNotes": { "2026-11-28": "Slept late, skipped reading." }
    }
  ]
}
```

`log` holds the days a protocol was ticked off (your local calendar day). `remind` holds up to three times a day, separated by spaces. `dayNotes` holds a short note (up to 200 characters) for any day. You can edit the file by hand; the app reloads it when you switch back to the window. Entries with an invalid id, a duplicate id or a duplicate name are ignored.

## Security and privacy

- **No network unless you ask.** The page cannot make any network request. The app itself only contacts GitHub, and only for an update check you turned on or started. (On Linux, spell-check is off, because Chromium would otherwise download dictionaries from Google.)
- **The page is locked down.** It runs sandboxed with `contextIsolation`, no Node access, and a strict Content Security Policy with no inline code. It cannot open pop-ups, navigate away, embed other pages, or read any file outside the app, including your book.
- **A narrow bridge.** The page can only *load* and *save* the book, and only from the app's own page. Every save is validated in the main process: field types, lengths, ids, names, and unknown fields stripped.
- **A hardened binary.** Electron fuses turn off `ELECTRON_RUN_AS_NODE`, `NODE_OPTIONS` and the `--inspect` flags, and the app only loads code from its own `app.asar`.
- **Supply chain.** Dependencies are pinned to exact versions with a lockfile. CI audits the shipped packages on every push, GitHub Actions are pinned by commit SHA, and Dependabot proposes updates.
- **Permissions.** Every web permission request (camera, location and so on) is refused.

Found a problem? Please open an issue.

## Build from source

Requires [Node.js](https://nodejs.org) 22 (LTS).

```bash
git clone https://github.com/vishwa-10147/Protocol-book.git
cd Protocol-book
npm install
npm start           # run the app
npm test            # unit tests (storage, reminders, page logic)
npm run test:e2e    # end-to-end tests that drive the real app
npm run dist        # build an installer for the current system
```

| Script | What it does |
|---|---|
| `npm start` | Opens the app in development |
| `npm test` | Unit tests: storage, migration, snapshots, reminders, streaks |
| `npm run test:e2e` | Launches the real app with Playwright and clicks through it, with a throwaway data folder |
| `npm run test:server` | Tests for the optional browser server (needs Python 3) |
| `npm run screenshots` | Regenerates the README screenshots from the real app |
| `npm run dist` | Builds for the system you are on |
| `npm run dist:win` / `dist:mac` / `dist:linux` | Builds for one system |

On Linux, run the end-to-end tests under `xvfb-run -a` if there is no display.

Windows apps are built on Windows, macOS apps on a Mac, and Linux apps on Linux. GitHub Actions runs every test on all three systems for each push and pull request, then builds all three apps.

### Android

The `android/` folder is a [Capacitor](https://capacitorjs.com) wrapper around the same page, for Android 7.0 and newer.

**Your data stays on the phone.** The book, the per-protocol notification switches and any held reminders are stored only in the app's own storage on the phone. Android cloud backup is turned off for the app, and the only network call is the update check, made when you tap **Check for updates**. Use Export JSON to keep a copy elsewhere. The tray, the File menu and dated backups are desktop-only.

**Updates keep your book.** Installing a new version over the old one keeps every protocol, as long as both are signed with the same key. The app also keeps a second copy of the book in Android's Preferences and restores from it if the page's own storage is ever wiped. Its internal address (`https://localhost`) is pinned in `capacitor.config.json`; never change it or the `appId`, or the app would open with an empty book. Builds from your own computer and builds from GitHub are signed with different keys, so Android refuses to install one over the other: export your book first if you switch, because switching means uninstalling. If you uninstall, Android offers to keep the app's data; tick that box.

**Notifications.** Set a protocol's time in **Daily reminder** (add or edit it). You get exactly one notification per protocol per day at that time, and none on days it is already ticked. Nothing else is sent: no random or repeat alerts. Each notification has three buttons:

| Button | What it does |
|---|---|
| **OK** | Marks the protocol done for that day |
| **Hold 5 min** | Reminds you once more in 5 minutes (holding again moves it, it never stacks) |
| **Cancel** | Leaves the protocol not done for that day, and drops any held reminder |

Tap the 🔔 time on a protocol in **Today** to turn its notification off (🔕) or back on. **Reminders: on/off** at the bottom of the page switches them all. Alerts are planned 14 days ahead and refreshed each time you open the app. The first one asks for notification permission. On OnePlus, Xiaomi, Samsung and other phones with aggressive battery saving, set Battery to **Unrestricted** for Protocol Book (Settings > Apps > Protocol Book > Battery), or alerts can arrive late.

**Updates.** Tap **Check for updates** at the bottom of the page. If GitHub has a newer release, the app offers to download its APK; open the file and tap **Install**. Your book is kept.

**Getting the app**
- **From a release:** download `ARC-<version>.apk` from [Releases](https://github.com/vishwa-10147/Protocol-book/releases) on your phone and install it (allow installs from unknown sources once).
- **Test build of the latest commit:** Actions > Build apps > the latest run > Artifacts > `protocol-book-android`.
- **Build it yourself:** install [Android Studio](https://developer.android.com/studio), run `npm run android:sync` then `npm run android:open`, and press Run for an emulator or a USB-connected phone. Run `android:sync` again after changing `index.html`, `style.css` or `app.js`.

`e2e/android.spec.js` tests the phone page in Chromium at phone size, with stand-ins for the notification plugin and the GitHub API.

### Android signing key (once)

Android installs an update over the old app only when both are signed with the same key, so releases are signed with one key stored as GitHub secrets. Make it once, on your own computer, and keep `protocol-book-release.jks` and its password safe and private (if you lose them, phones can't update and must uninstall, which deletes their book):

```powershell
keytool -genkeypair -v -keystore protocol-book-release.jks -alias protocolbook -keyalg RSA -keysize 4096 -validity 10000
gh secret set ANDROID_KEYSTORE_BASE64 --body ([Convert]::ToBase64String([IO.File]::ReadAllBytes("$PWD\protocol-book-release.jks")))
gh secret set ANDROID_KEYSTORE_PASSWORD
```

`keytool` asks for a password; `gh secret set ANDROID_KEYSTORE_PASSWORD` asks for the same one. Keep the `.jks` file out of this folder or anywhere it could be committed. Without the key, pushes still build a test APK, but a release stops with a message.

### Publishing a release

1. Set the new version in `package.json`, for example `1.3.0`. It must be higher than the last release; the phone app compares them.
2. Commit and push, then tag and push the tag:

   ```bash
   git commit -am "Release 1.3.0"
   git push origin main
   git tag v1.3.0
   git push origin v1.3.0
   ```

3. GitHub tests and builds all four apps, then attaches them, their update files (`latest*.yml`, `.blockmap`), the signed `.apk` and `SHA256SUMS.txt` to a new [Release](https://github.com/vishwa-10147/Protocol-book/releases). Installed desktop and phone apps find it from there. The build stops early if the tag and `package.json` disagree.

On Windows PowerShell, if `npm` is blocked by the execution policy, run `Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass` first, or use `npm.cmd`.

## Project structure

```text
.
├── main.js                  Electron main process: window, menus, tray, reminders, updates, security
├── preload.js               The only bridge between the page and the rest of the computer
├── store.js                 Reads and writes protocol-book.json: validation, migration, snapshots
├── settings.js              App settings (book folder, tray, reminders, updates)
├── reminders.js             Decides which reminders are due
├── index.html               The page
├── style.css                Styling, light and dark
├── app.js                   Hashing, collisions, Today view, rendering, storage adapters
├── build/icon.png           App icon, used for all three systems
├── docs/                    Screenshots used in this README
├── test/                    Unit tests
├── e2e/                     End-to-end tests of the real app
├── scripts/screenshots.js   Regenerates the screenshots
├── server.py                Optional: run in a browser instead (needs Python)
└── .github/                 CI workflow and Dependabot
```

## Optional: browser version

`server.py` (with `start.bat` or `start.sh`) serves the same page on `127.0.0.1` and writes the same JSON file with the same validation and backups. It needs Python 3 and nothing else. The desktop app does not need it. Reminders, the tray and updates are desktop-only.

## Not included

- **Code signing.** Signing certificates cost money every year (Apple about $99, a Windows certificate more), so the apps are unsigned and show a warning on first launch. Signing would also allow macOS updates.

## License

Released under the [MIT License](LICENSE).
