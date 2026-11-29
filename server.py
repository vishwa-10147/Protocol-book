#!/usr/bin/env python3
"""Protocol Book local server.

Serves the page and keeps protocol-book.json up to date on disk.
Standard library only. Listens on 127.0.0.1, so only this computer can reach it.

    python server.py            start and open the browser
    python server.py --no-browser
"""
import json
import os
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
}
STATUSES = {"ACTIVE", "IDLE", "DEACTIVATED"}
MAX_BODY = 5 * 1024 * 1024
PORTS = range(8765, 8776)
LOCK = threading.Lock()


def now_iso():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def empty_book():
    return {"book": "Protocol Book", "version": 1, "updated": None, "protocols": []}


def read_book():
    """Return the stored book. Creates the file on first run. Raises ValueError if unreadable."""
    with LOCK:
        if not DATA_FILE.exists():
            write_book_unlocked(empty_book())
        try:
            data = json.loads(DATA_FILE.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as err:
            raise ValueError(f"protocol-book.json could not be read: {err}")
    if not isinstance(data, dict) or not isinstance(data.get("protocols"), list):
        raise ValueError("protocol-book.json does not look like a Protocol Book file.")
    return data


def write_book_unlocked(data):
    data["updated"] = now_iso()
    text = json.dumps(data, indent=2, ensure_ascii=False) + "\n"
    if DATA_FILE.exists():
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


def validate(data):
    if not isinstance(data, dict) or not isinstance(data.get("protocols"), list):
        return "Body must be an object with a 'protocols' list."
    ids, names = set(), set()
    for p in data["protocols"]:
        if not isinstance(p, dict):
            return "Each protocol must be an object."
        pid, name = p.get("id"), p.get("name")
        if not isinstance(pid, int) or isinstance(pid, bool) or not 100 <= pid <= 999:
            return "Each id must be a 3-digit integer."
        if not isinstance(name, str) or not name:
            return "Each protocol needs a name."
        if p.get("status") not in STATUSES:
            return "Status must be ACTIVE, IDLE or DEACTIVATED."
        if pid in ids or name in names:
            return "Ids and names must be unique."
        ids.add(pid)
        names.add(name)
    return None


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
            "version": 1,
            "updated": None,
            "protocols": data["protocols"],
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
