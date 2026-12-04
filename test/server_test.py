"""Tests for the optional browser server. Run with: python3 test/server_test.py"""
import http.client
import json
import sys
import tempfile
import threading
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import server  # noqa: E402

tmp = Path(tempfile.mkdtemp(prefix="pb-srv-"))
server.ROOT = tmp
server.DATA_FILE = tmp / "protocol-book.json"
server.BACKUP_FILE = tmp / "protocol-book.json.bak"
server.SNAP_DIR = tmp / "backups"
for name in ("index.html", "style.css", "app.js"):
    (tmp / name).write_text("x")

httpd = server.ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
port = httpd.server_address[1]
threading.Thread(target=httpd.serve_forever, daemon=True).start()
passed = 0


def req(method, path, body=None, headers=None):
    c = http.client.HTTPConnection("127.0.0.1", port)
    h = {"Host": f"127.0.0.1:{port}", **(headers or {})}
    data = json.dumps(body).encode() if body is not None else None
    if data is not None:
        h.setdefault("Content-Type", "application/json")
    c.request(method, path, body=data, headers=h)
    r = c.getresponse()
    return r.status, json.loads(r.read() or b"{}")


def test(name, fn):
    global passed
    fn()
    passed += 1
    print("  ok  " + name)


def entry(i, name, **kw):
    return {"id": i, "name": name, "status": "ACTIVE", "working": "w", "rules": "", "created": "2026-01-01T00:00:00Z", **kw}


def v1_upgrade():
    server.DATA_FILE.write_text(json.dumps({"version": 1, "protocols": [entry(270, "SLEEP8")]}))
    code, data = req("GET", "/api/book")
    assert code == 200 and data["version"] == 2 and data["protocols"][0]["tags"] == []
    assert any("before-v2" in f.name for f in server.SNAP_DIR.iterdir())


def round_trip():
    code, _ = req("PUT", "/api/book", {"protocols": [entry(270, "SLEEP8", tags=["x"], log=["2026-11-29"], evil=1,
                                                         remind="07:00 21:00", dayNotes={"2026-11-29": "slept late"})]})
    assert code == 200, _
    saved = json.loads(server.DATA_FILE.read_text())
    assert saved["version"] == 2 and "evil" not in saved["protocols"][0]
    assert saved["protocols"][0]["remind"] == "07:00 21:00"
    assert saved["protocols"][0]["dayNotes"] == {"2026-11-29": "slept late"}


def rejects_bad():
    before = server.DATA_FILE.read_text()
    for bad in [entry(5, "A1"), entry(270, "lower"), entry(270, "A1", tags=["Bad Tag"]), entry(270, "A1", remind="9am"), entry(270, "A1", working=1),
                entry(270, "A1", remind="07:00 08:00 09:00 10:00"), entry(270, "A1", dayNotes={"nope": "x"})]:
        code, _ = req("PUT", "/api/book", {"protocols": [bad]})
        assert code == 400, bad
    assert server.DATA_FILE.read_text() == before


def cross_site():
    good = {"protocols": [entry(270, "SLEEP8")]}
    assert req("PUT", "/api/book", good, {"Origin": "https://evil.example"})[0] == 403
    assert req("PUT", "/api/book", good, {"Sec-Fetch-Site": "cross-site"})[0] == 403
    assert req("PUT", "/api/book", good, {"Content-Type": "text/plain"})[0] == 415
    assert req("GET", "/api/book", headers={"Host": "evil.example"})[0] == 403   # DNS rebinding


def newer_refused():
    text = json.dumps({"version": 9, "protocols": []})
    server.DATA_FILE.write_text(text)
    code, data = req("GET", "/api/book")
    assert code == 500 and "newer version" in data["error"]
    assert server.DATA_FILE.read_text() == text


test("a version 1 file is upgraded and snapshotted", v1_upgrade)
test("a save round-trips and drops unknown fields", round_trip)
test("bad protocols are refused and the file is untouched", rejects_bad)
test("cross-site writes and rebinding are refused", cross_site)
test("a file from a newer app is refused and left alone", newer_refused)
httpd.shutdown()
print(f"\n{passed} tests passed")
