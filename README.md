<div align="center">

<img src="build/icon.png" alt="Protocol Book icon" width="128" height="128">

# Protocol Book

**A personal ledger for the routines you want to keep.**
Every protocol gets a three-digit id, hashed from its name, and the whole book lives in one JSON file you own.

[![Build](https://github.com/vishwa-10147/Protocol-book/actions/workflows/build.yml/badge.svg)](https://github.com/vishwa-10147/Protocol-book/actions/workflows/build.yml)
![Platforms](https://img.shields.io/badge/platforms-Windows%20%7C%20macOS%20%7C%20Linux-2446E8)
![Electron](https://img.shields.io/badge/built%20with-Electron-47848F)
![License](https://img.shields.io/badge/license-MIT-0B8F6A)
![Network](https://img.shields.io/badge/network-none-6B7684)

[Download](#download) · [Features](#features) · [How ids work](#how-ids-work) · [Your data](#your-data) · [Build from source](#build-from-source)

</div>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshot-dark.png">
    <img src="docs/screenshot.png" alt="Protocol Book showing seven protocols, each with a three-digit id" width="900">
  </picture>
</p>

## Why

Good routines fail at the moment you have to decide what to do. Protocol Book lets you decide once, when you are calm, and keep that decision somewhere you can find it, change it and trust it.

Each protocol is a small, named entry with a procedure, a set of rules and a status. Names are one word (or an abbreviation) such as `SLEEP8` or `DEEPWORK`, and each name is hashed to a stable three-digit id.

## Features

- **Hashed ids.** `id = SHA-256(NAME) mod 900 + 100`, always three digits from 100 to 999. Same name, same id, on every computer.
- **Collision handling.** If two names land on the same id, the app suggests three alternative names that hash to free ids, or lets you type your own.
- **Live JSON file.** The book is rewritten after every action: add, edit, rename, status change, delete and import.
- **Status control.** Mark each protocol `ACTIVE`, `IDLE` or `DEACTIVATED`, and filter or search the book by status, id or name.
- **Edit and rename.** Change the working and rules at any time. Renaming re-hashes the id and keeps the created date and status.
- **Safe by design.** Writes are atomic, the previous version is kept as a `.bak` backup, and a damaged file is never overwritten.
- **Private.** No accounts, no telemetry, no network code. Your protocols never leave your computer.
- **Export and import.** Save a copy as JSON or a readable TXT, and import a JSON book back in.
- **Cross-platform.** One codebase builds the Windows, macOS and Linux apps.

## Example protocols

| Id | Name | Working | Status |
|---:|---|---|---|
| 270 | `SLEEP8` | Eight hours a night, lights out by 11 PM | Active |
| 936 | `DEEPWORK` | 90-minute focus block, then a 10-minute break | Active |
| 255 | `HYDRATE` | A glass of water at each break | Active |
| 715 | `WALK30` | 30-minute walk after lunch | Active |
| 594 | `SHUTDOWN` | Close the day: list tomorrow's top three tasks | Idle |
| 726 | `WEEKLYREVIEW` | Sunday, 20 minutes: review, then tweak one protocol | Active |
| 799 | `PARKINGLOT` | Write the idea down and wait 24 hours before building | Idle |

## Download

Pre-built apps are produced by GitHub Actions on every release.

| System | File | Notes |
|---|---|---|
| Windows | `Protocol-Book-Setup-1.0.0.exe` | Installer with a desktop shortcut |
| Windows | `Protocol-Book-1.0.0-portable.exe` | Portable, runs without installing |
| macOS | `Protocol-Book-1.0.0-x64.dmg` | Intel Macs |
| macOS | `Protocol-Book-1.0.0-arm64.dmg` | Apple Silicon Macs |
| Linux | `Protocol-Book-1.0.0.AppImage` | Mark as executable, then double-click |

Find them under [Releases](https://github.com/vishwa-10147/Protocol-book/releases), or open the latest run in the [Actions](https://github.com/vishwa-10147/Protocol-book/actions) tab and download the artifacts.

### First launch

The apps are not code-signed, so your system will warn you the first time.

- **Windows:** "Windows protected your PC" → **More info** → **Run anyway**.
- **macOS:** right-click the app → **Open** → **Open**. If macOS says the app is damaged, run `xattr -cr "/Applications/Protocol Book.app"`.
- **Linux:** `chmod +x Protocol-Book-1.0.0.AppImage`, then run it.

Computers managed by a school or employer may block unsigned apps by policy. In that case, ask your administrator to allow it.

## How ids work

```text
id = SHA-256(NAME in UPPERCASE) mod 900 + 100
```

The id is a label, not a priority: a small number does not mean an important protocol.

Names must be a single word or an abbreviation, using letters and numbers only (2 to 16 characters). They are stored in uppercase, so `sleep8` and `SLEEP8` are the same protocol.

With 900 possible ids, two names will eventually collide. As a rough guide, the chance reaches about one in two at around 35 protocols. When it happens, the app tells you which protocol already holds the id and offers three free alternatives.

<p align="center">
  <img src="docs/collision.png" alt="Collision dialog suggesting three free names" width="640">
</p>

## Your data

Everything is stored in a single file, `protocol-book.json`:

| System | Location |
|---|---|
| Windows | `%APPDATA%\Protocol Book\protocol-book.json` |
| macOS | `~/Library/Application Support/Protocol Book/protocol-book.json` |
| Linux | `~/.config/Protocol Book/protocol-book.json` |

Open it from the app with **File → Show data file in folder**. To move to another computer, copy the file to the same location there.

```json
{
  "book": "Protocol Book",
  "version": 1,
  "updated": "2026-11-29T10:15:00.000Z",
  "protocols": [
    {
      "id": 270,
      "name": "SLEEP8",
      "working": "Sleep 8 hours every night.\nLights out by 11 PM.",
      "rules": "No screens for the last 30 minutes.\nSame wake time on weekends.",
      "created": "2026-11-22T07:30:00.000Z",
      "status": "ACTIVE"
    }
  ]
}
```

You can edit the file by hand. The app reloads it when you switch back to the window. Entries with an invalid id, a duplicate id or a duplicate name are ignored.

## Build from source

Requires [Node.js](https://nodejs.org) (LTS).

```bash
git clone https://github.com/vishwa-10147/Protocol-book.git
cd Protocol-book
npm install
npm start          # run the app
npm test           # run the storage tests
npm run dist       # build an installer for the current system
```

| Script | What it does |
|---|---|
| `npm start` | Opens the app in development |
| `npm test` | Runs the storage module tests |
| `npm run dist` | Builds for the system you are on |
| `npm run dist:win` / `dist:mac` / `dist:linux` | Builds for one system |

Windows apps are built on Windows, macOS apps on a Mac, and Linux apps on Linux. To get all three without owning all three, run the **Build desktop apps** workflow from the Actions tab.

### Publishing a release

1. Set the same version in `package.json`, for example `1.1.0`.
2. Commit, then tag and push:

   ```bash
   git tag v1.1.0
   git push origin v1.1.0
   ```

3. GitHub builds all three apps and attaches them to a new [Release](https://github.com/vishwa-10147/Protocol-book/releases). The build stops early if the tag and `package.json` disagree.

On Windows PowerShell, if `npm` is blocked by the execution policy, run `Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass` first, or use `npm.cmd`.

## Project structure

```text
.
├── main.js                  Electron main process: window, menu, file access
├── preload.js               The only bridge between the page and the file system
├── store.js                 Reads and writes protocol-book.json (validated, atomic)
├── index.html               The page
├── style.css                Styling, light and dark
├── app.js                   Hashing, collisions, rendering, storage adapters
├── build/icon.png           App icon, used for all three systems
├── docs/                    Screenshots used in this README
├── test/store.test.js       Storage tests
├── server.py                Optional: run in a browser instead (needs Python)
└── .github/workflows/       Builds the Windows, macOS and Linux apps
```

## Security and privacy

- The page runs with `contextIsolation` and the sandbox on, with no Node access.
- The preload bridge exposes two functions only: load the book and save the book.
- The app contains no network code, blocks pop-ups and blocks navigation away from its own page.
- Saves are validated, written to a temporary file and renamed into place, so the book is never half-written.
- Only one copy of the app runs at a time, so two windows can never fight over the same file.

## Optional: browser version

`server.py` (with `start.bat` or `start.sh`) serves the same page on `127.0.0.1` and writes the same JSON file. It needs Python 3 and nothing else. The desktop app does not need it.

## Ideas

- Choose where the data file lives, for example a synced folder
- Code-signed builds to remove the first-launch warnings
- Reminders for protocols tied to a time or trigger

## License

Released under the [MIT License](LICENSE).
