#!/usr/bin/env python3
"""Protocol Book local server.

Serves the page and keeps protocol-book.json up to date on disk.
Standard library only. Listens on 127.0.0.1, so only this computer can reach it.

    python server.py            start and open the browser
    python server.py --no-browser
"""
import json
import os
import re
import shutil
import sys
import tempfile
import threading
import webbrowser
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA_FILE = ROOT / "protocol-book.json"
BACKUP_FILE = ROOT / "protocol-book.json.bak"

STATIC = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/index.html": ("index.html", "text/html; charset=utf-8"),
    "/style.css": ("style.css", "text/css; charset=utf-8"),
    "/app.js": ("app.js", "text/javascript; charset=utf-8"),
    "/arc-reactor.svg": ("arc-reactor.svg", "image/svg+xml"),
}
SNAP_DIR = ROOT / "backups"

SCHEMA_VERSION = 2
STATUSES = {"ACTIVE", "IDLE", "DEACTIVATED"}
NAME_RE = re.compile(r"^[A-Z0-9]{2,16}$")
TAG_RE = re.compile(r"^[a-z0-9-]{1,24}$")
DAY_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
REMIND_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d( ([01]\d|2[0-3]):[0-5]\d){0,2}$")   # up to 3 times
NOTE_MAX = 200
SNAP_RE = re.compile(r"^protocol-book-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z)(-[a-z0-9-]+)?\.json$")
TEXT_FIELDS = ("working", "rules", "trigger", "doneWhen", "notes")
MAX_TEXT = 20000
MAX_TAGS = 20
MAX_LOG = 1100
MAX_PROTOCOLS = 900
SNAPSHOT_EVERY = 10 * 60          # seconds
KEEP_RECENT = 30
KEEP_DAILY_DAYS = 90
MAX_BODY = 5 * 1024 * 1024
PORTS = range(8765, 8776)
LOCK = threading.Lock()


def now_iso():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def empty_book():
    return {"book": "Protocol Book", "version": SCHEMA_VERSION, "updated": None, "protocols": []}


def migrate(data):
    """Bring an older book up to SCHEMA_VERSION. Refuse a book from a newer app."""
    if not isinstance(data, dict) or not isinstance(data.get("protocols"), list):
        raise ValueError("protocol-book.json does not look like a Protocol Book file.")
    version = data.get("version", 1)
    if not isinstance(version, int) or isinstance(version, bool) or version < 1:
        raise ValueError("protocol-book.json has an unknown version.")
    if version > SCHEMA_VERSION:
        raise ValueError(f"protocol-book.json was saved by a newer version of Protocol Book (format {version}). Update the app to open it.")
    protocols = [dict(p) if isinstance(p, dict) else p for p in data["protocols"]]
    if version < 2:
        for p in protocols:
            if isinstance(p, dict):
                p.setdefault("trigger", "")
                p.setdefault("doneWhen", "")
                p.setdefault("notes", "")
                p.setdefault("tags", [])
                p.setdefault("remind", "")
                p.setdefault("reviewed", p.get("created"))
                p.setdefault("log", [])
    return {**data, "version": SCHEMA_VERSION, "protocols": protocols}, version


def snapshot_time(name):
    m = SNAP_RE.match(name)
    if not m:
        return None
    try:
        return datetime.strptime(m.group(1), "%Y-%m-%dT%H-%M-%SZ").replace(tzinfo=timezone.utc).timestamp()
    except ValueError:
        return None


def list_snapshots():
    if not SNAP_DIR.is_dir():
        return []
    snaps = [(snapshot_time(f.name), f) for f in SNAP_DIR.iterdir() if f.is_file()]
    return sorted([s for s in snaps if s[0] is not None], key=lambda s: (s[0], s[1].name), reverse=True)


def take_snapshot(label=""):
    if not DATA_FILE.exists():
        return None
    SNAP_DIR.mkdir(exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H-%M-%SZ")
    base = f"protocol-book-{stamp}" + (f"-{label}" if label else "")
    target, i = SNAP_DIR / f"{base}.json", 2
    while target.exists():
        target, i = SNAP_DIR / f"{base}-{i}.json", i + 1
    shutil.copyfile(DATA_FILE, target)
    return target


def prune_snapshots(now=None):
    now = now or datetime.now(timezone.utc).timestamp()
    snaps = list_snapshots()
    keep = {f.name for _, f in snaps[:KEEP_RECENT]}
    days = set()
    for t, f in snaps:
        if now - t > KEEP_DAILY_DAYS * 86400:
            continue
        day = datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m-%d")
        if day not in days:
            days.add(day)
            keep.add(f.name)
    for _, f in snaps:
        if f.name not in keep:
            try:
                f.unlink()
            except OSError:
                pass


def maybe_snapshot():
    snaps = list_snapshots()
    if snaps and datetime.now(timezone.utc).timestamp() - snaps[0][0] < SNAPSHOT_EVERY:
        return
    take_snapshot()
    prune_snapshots()


def read_book():
    """Return the stored book. Creates the file on first run. Raises ValueError if unreadable."""
    with LOCK:
        if not DATA_FILE.exists():
            write_book_unlocked(empty_book())
        if DATA_FILE.stat().st_size > MAX_BODY:
            raise ValueError("protocol-book.json is larger than 5 MB.")
        try:
            raw = json.loads(DATA_FILE.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as err:
            raise ValueError(f"protocol-book.json could not be read: {err}")
        data, version = migrate(raw)
        if version < SCHEMA_VERSION and not any(f"-before-v{SCHEMA_VERSION}" in f.name for _, f in list_snapshots()):
            take_snapshot(f"before-v{SCHEMA_VERSION}")
    return data


def write_book_unlocked(data):
    data["updated"] = now_iso()
    text = json.dumps(data, indent=2, ensure_ascii=False) + "\n"
    if DATA_FILE.exists():
        maybe_snapshot()
        shutil.copyfile(DATA_FILE, BACKUP_FILE)
    fd, tmp = tempfile.mkstemp(dir=ROOT, prefix=".pb-", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(text)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp, DATA_FILE)  # atomic: the file is never half-written
    finally:
        if os.path.exists(tmp):
            os.remove(tmp)
    return data["updated"]


def is_date(value):
    if not isinstance(value, str) or len(value) > 40:
        return False
    try:
        datetime.fromisoformat(value.replace("Z", "+00:00"))
        return True
    except ValueError:
        return False


def protocol_problem(p):
    if not isinstance(p, dict):
        return "Each protocol must be an object."
    pid, name = p.get("id"), p.get("name")
    if not isinstance(pid, int) or isinstance(pid, bool) or not 100 <= pid <= 999:
        return "Each id must be a 3-digit integer."
    if not isinstance(name, str) or not NAME_RE.match(name):
        return "Each name must be 2 to 16 capital letters or numbers."
    if p.get("status") not in STATUSES:
        return "Status must be ACTIVE, IDLE or DEACTIVATED."
    for f in TEXT_FIELDS:
        if f in p and (not isinstance(p[f], str) or len(p[f]) > MAX_TEXT):
            return f'"{f}" must be text of at most {MAX_TEXT} characters.'
    for f in ("created", "reviewed"):
        if p.get(f) is not None and not is_date(p[f]):
            return f"{f} must be a date."
    remind = p.get("remind", "")
    if remind != "" and not (isinstance(remind, str) and REMIND_RE.match(remind)):
        return "Reminders must be up to 3 times like 07:30."
    notes = p.get("dayNotes", {})
    if not isinstance(notes, dict) or len(notes) > MAX_LOG or not all(
            isinstance(d, str) and DAY_RE.match(d) and isinstance(t, str) and len(t) <= NOTE_MAX for d, t in notes.items()):
        return f"Day notes need days like 2026-11-29 and at most {NOTE_MAX} characters."
    tags = p.get("tags", [])
    if not isinstance(tags, list) or len(tags) > MAX_TAGS or not all(isinstance(t, str) and TAG_RE.match(t) for t in tags):
        return "Tags use lowercase letters, numbers and dashes."
    log = p.get("log", [])
    if not isinstance(log, list) or len(log) > MAX_LOG or not all(isinstance(d, str) and DAY_RE.match(d) for d in log):
        return "The done-log must hold days like 2026-11-29."
    return None


def validate(data):
    if not isinstance(data, dict) or not isinstance(data.get("protocols"), list):
        return "Body must be an object with a 'protocols' list."
    if len(data["protocols"]) > MAX_PROTOCOLS:
        return f"A book holds at most {MAX_PROTOCOLS} protocols."
    ids, names = set(), set()
    for p in data["protocols"]:
        problem = protocol_problem(p)
        if problem:
            return problem
        if p["id"] in ids or p["name"] in names:
            return "Ids and names must be unique."
        ids.add(p["id"])
        names.add(p["name"])
    return None


def normalize(p):
    """Known fields only, so nothing unexpected is written to disk."""
    return {
        "id": p["id"], "name": p["name"], "status": p["status"],
        **{f: p.get(f) or "" for f in TEXT_FIELDS},
        "tags": list(dict.fromkeys(p.get("tags") or [])),
        "remind": p.get("remind") or "",
        "created": p.get("created"),
        "reviewed": p.get("reviewed") or p.get("created"),
        "log": sorted(set(p.get("log") or [])),
        "dayNotes": p.get("dayNotes") or {},
    }


class Handler(BaseHTTPRequestHandler):
    server_version = "ProtocolBook/2"

    def log_message(self, fmt, *args):
        pass  # keep the console quiet; writes are reported below

    def _host_ok(self):
        host = (self.headers.get("Host") or "").lower()
        port = self.server.server_address[1]
        return host in (f"127.0.0.1:{port}", f"localhost:{port}")

    def _send(self, code, body=b"", ctype="application/json; charset=utf-8"):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _json(self, code, obj):
        self._send(code, json.dumps(obj).encode("utf-8"))

    def do_GET(self):
        if not self._host_ok():
            return self._json(403, {"error": "Unexpected host."})
        path = self.path.split("?", 1)[0]
        if path == "/api/book":
            try:
                return self._json(200, read_book())
            except ValueError as err:
                return self._json(500, {"error": str(err)})
        if path in STATIC:
            name, ctype = STATIC[path]
            try:
                return self._send(200, (ROOT / name).read_bytes(), ctype)
            except OSError:
                return self._json(404, {"error": "Missing file."})
        self._json(404, {"error": "Not found."})

    def do_PUT(self):
        if not self._host_ok():
            return self._json(403, {"error": "Unexpected host."})
        if self.path.split("?", 1)[0] != "/api/book":
            return self._json(404, {"error": "Not found."})

        # Block other websites from writing to your book.
        origin = self.headers.get("Origin")
        port = self.server.server_address[1]
        if origin and origin not in (f"http://127.0.0.1:{port}", f"http://localhost:{port}"):
            return self._json(403, {"error": "Cross-site writes are not allowed."})
        if self.headers.get("Sec-Fetch-Site", "same-origin") not in ("same-origin", "none"):
            return self._json(403, {"error": "Cross-site writes are not allowed."})
        if "application/json" not in (self.headers.get("Content-Type") or ""):
            return self._json(415, {"error": "Send application/json."})

        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = 0
        if length <= 0 or length > MAX_BODY:
            return self._json(413, {"error": "Body size is not acceptable."})

        try:
            data = json.loads(self.rfile.read(length).decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            return self._json(400, {"error": "Body is not valid JSON."})

        problem = validate(data)
        if problem:
            return self._json(400, {"error": problem})

        doc = {
            "book": "Protocol Book",
            "version": SCHEMA_VERSION,
            "updated": None,
            "protocols": [normalize(p) for p in data["protocols"]],
        }
        try:
            with LOCK:
                updated = write_book_unlocked(doc)
        except OSError as err:
            return self._json(500, {"error": f"Could not write the file: {err}"})

        print(f"  saved {len(doc['protocols'])} protocols at {datetime.now().strftime('%H:%M:%S')}")
        self._json(200, {"ok": True, "updated": updated, "count": len(doc["protocols"])})

    def do_HEAD(self):
        self.do_GET()

    def do_POST(self):
        self._json(405, {"error": "Use PUT."})

    do_DELETE = do_POST


def main():
    open_browser = "--no-browser" not in sys.argv
    httpd = None
    for port in PORTS:
        try:
            httpd = ThreadingHTTPServer(("127.0.0.1", port), Handler)
            break
        except OSError:
            continue
    if httpd is None:
        print("Could not find a free port between 8765 and 8775. Close other programs and retry.")
        sys.exit(1)

    port = httpd.server_address[1]
    url = f"http://127.0.0.1:{port}/"
    try:
        read_book()  # creates the file on first run, or reports a problem early
    except ValueError as err:
        print(f"Warning: {err}\nFix or move the file, then restart. The page will not overwrite it.")

    print("Protocol Book is running.")
    print(f"  Open:  {url}")
    print(f"  Data:  {DATA_FILE}")
    print("  Every change is written to that file straight away.")
    print("  Press Ctrl+C to stop.\n")

    if open_browser:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
