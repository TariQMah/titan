#!/usr/bin/env python3
"""titan map fetcher: puts a FastDL map on this game server only when it is needed.

The FastDL (https://zeus.titan.tf/tf/maps/) holds thousands of maps, far more than a game
server's disk, so a server keeps only the maps of its rotation plus the ones players asked for,
under a disk cap, and drops the least recently played ones when it needs room.

  mapfetch.py serve                 HTTP helper on 127.0.0.1 (titan-mapfetch.service), used by the
                                    titan-mapfetch SourceMod plugin:
                                      GET /ensure?map=NAME   fetch NAME if missing (blocks until done)
                                      GET /played?map=NAME   NAME just started (eviction order)
                                      GET /status            cap, usage, managed maps (JSON)
  mapfetch.py ensure NAME...        fetch maps now (exit 0 all present, 1 one failed)
  mapfetch.py rotation              fetch every missing map of the mapcycle (setup.sh runs this)
  mapfetch.py evict                 enforce the cap now
  mapfetch.py status                print the state

Rules:
  - Only maps this tool downloaded are "managed" (state file); only managed maps are ever deleted.
    Stock maps and anything put in maps/ by hand are never touched.
  - A managed map in the current mapcycle, the running map or the next map is never evicted.
  - A download lands in a temp file, is checked (HTTP length, MD5 against the ETag when the ETag is a
    plain MD5, the bzip2 CRCs, the BSP header and lump bounds) and only then renamed into maps/, so a
    half file never loads.
  - Cap: managed maps stay under CAP_GB, and the disk keeps MIN_FREE_PCT % free after a download.
    When the room cannot be made, the fetch is refused ("no_space"), nothing is deleted for nothing.

Config: /etc/titan/server.env (KEY=VALUE, written by setup.sh), environment overrides it.
Stdlib only (python3 on Ubuntu 22.04+).
"""
import bz2
import hashlib
import http.server
import json
import os
import re
import shutil
import socketserver
import struct
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

ENV_FILE = "/etc/titan/server.env"


def load_env():
    cfg = {}
    try:
        with open(ENV_FILE, encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                cfg[k.strip()] = v.strip().strip('"').strip("'")
    except FileNotFoundError:
        pass
    for k in list(os.environ):
        if k.startswith("TITAN_"):
            cfg[k] = os.environ[k]
    return cfg


CFG = load_env()
TF = CFG.get("TITAN_TF_DIR", "/srv/tf2/server/tf")
MAPS = os.path.join(TF, "maps")
FASTDL = CFG.get("TITAN_FASTDL_MAPS", "https://zeus.titan.tf/tf/maps/").rstrip("/") + "/"
MAPCYCLE = CFG.get("TITAN_MAPCYCLE_FILE", os.path.join(TF, "cfg", "mapcycle.txt"))
STATE = CFG.get("TITAN_MAPFETCH_STATE", "/srv/titan/state/maps.json")
CAP = int(float(CFG.get("TITAN_MAP_CAP_GB", "15")) * 1024**3)
MIN_FREE_PCT = float(CFG.get("TITAN_MIN_FREE_PCT", "20"))
MAX_BZ2 = int(float(CFG.get("TITAN_MAP_MAX_MB", "600")) * 1024**2)  # one map, compressed
MAX_BSP = int(float(CFG.get("TITAN_MAP_MAX_BSP_MB", "2048")) * 1024**2)  # one map, decompressed
PORT = int(CFG.get("TITAN_MAPFETCH_PORT", "27080"))
# The zeus WAF lets game clients through by user agent; we fetch what a client would fetch.
UA = "Half-Life 2"
NAME_RE = re.compile(r"^[A-Za-z0-9_][A-Za-z0-9_.\-]{0,62}$")

LOCK = threading.Lock()  # one download / eviction at a time
STATE_LOCK = threading.Lock()


def log(msg):
    sys.stderr.write(time.strftime("%Y-%m-%d %H:%M:%S ") + msg + "\n")
    sys.stderr.flush()


def valid_name(name):
    return bool(NAME_RE.match(name)) and ".." not in name and not name.lower().endswith(".bsp")


# ---------------------------------------------------------------- state
def load_state():
    try:
        with open(STATE, encoding="utf-8") as f:
            st = json.load(f)
    except (FileNotFoundError, ValueError):
        st = {}
    st.setdefault("maps", {})
    st.setdefault("current", "")
    st.setdefault("next", "")
    return st


def save_state(st):
    os.makedirs(os.path.dirname(STATE), exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(STATE), prefix=".maps.")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(st, f, indent=1, sort_keys=True)
    os.replace(tmp, STATE)


def rotation():
    out = []
    try:
        with open(MAPCYCLE, encoding="utf-8", errors="replace") as f:
            for line in f:
                line = line.split("//", 1)[0].strip()
                if line and valid_name(line):
                    out.append(line)
    except FileNotFoundError:
        pass
    return out


def bsp_path(name):
    return os.path.join(MAPS, name + ".bsp")


def managed_bytes(st):
    total = 0
    for name in list(st["maps"]):
        p = bsp_path(name)
        if os.path.exists(p):
            total += os.path.getsize(p)
        else:
            del st["maps"][name]  # gone (removed by hand): forget it
    return total


# ---------------------------------------------------------------- checks
def check_bsp(path):
    """VBSP header, a known version and every lump inside the file."""
    size = os.path.getsize(path)
    with open(path, "rb") as f:
        head = f.read(8 + 64 * 16)
    if len(head) < 8 + 64 * 16 or head[:4] != b"VBSP":
        return "not a BSP file"
    (version,) = struct.unpack_from("<i", head, 4)
    if version not in (19, 20, 21):
        return f"unknown BSP version {version}"
    for i in range(64):
        off, length, _ver, _cc = struct.unpack_from("<iiii", head, 8 + i * 16)
        if off < 0 or length < 0 or (length and off + length > size):
            return f"lump {i} outside the file (truncated?)"
    return None


def disk_ok_after(extra):
    du = shutil.disk_usage(MAPS)
    free_after = du.free - extra
    return free_after >= du.total * MIN_FREE_PCT / 100.0


# ---------------------------------------------------------------- eviction
def protected(st):
    keep = set(rotation())
    for k in ("current", "next"):
        if st.get(k):
            keep.add(st[k])
    return keep


def make_room(st, need):
    """Evict least recently played managed maps until `need` more bytes fit. True when it fits."""
    keep = protected(st)
    def fits():
        return managed_bytes(st) + need <= CAP and disk_ok_after(need)
    if fits():
        return True
    order = sorted((m for m in st["maps"] if m not in keep), key=lambda m: st["maps"][m].get("played", 0))
    # Would it fit even with every evictable map gone? If not, delete nothing.
    sizes = {m: (os.path.getsize(bsp_path(m)) if os.path.exists(bsp_path(m)) else 0) for m in order}
    freeable = sum(sizes.values())
    if managed_bytes(st) - freeable + need > CAP or not disk_ok_after(need - freeable):
        return False
    for name in order:
        if fits():
            break
        p = bsp_path(name)
        size = os.path.getsize(p) if os.path.exists(p) else 0
        try:
            os.remove(p)
        except FileNotFoundError:
            pass
        st["maps"].pop(name, None)
        log(f"evicted {name} ({size} bytes, least recently played)")
    return fits()


def evict():
    with LOCK, STATE_LOCK:
        st = load_state()
        ok = make_room(st, 0)
        save_state(st)
        return ok


# ---------------------------------------------------------------- fetch
def fetch(name):
    """Return (status, detail). status: present | fetched | not_found | bad_name | too_big |
    no_space | bad_file | error."""
    if not valid_name(name):
        return "bad_name", "map names are letters, digits, _ . -"
    with LOCK:
        if os.path.exists(bsp_path(name)):
            return "present", ""
        url = FASTDL + urllib.parse.quote(name) + ".bsp.bz2"
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        tmpdir = MAPS
        bz_tmp = bsp_tmp = None
        try:
            try:
                resp = urllib.request.urlopen(req, timeout=30)
            except urllib.error.HTTPError as e:
                if e.code == 404:
                    return "not_found", "not on FastDL"
                return "error", f"FastDL answered {e.code}"
            with resp:
                length = int(resp.headers.get("Content-Length") or 0)
                etag = (resp.headers.get("ETag") or "").strip('"').replace('W/', '').strip('"')
                if length > MAX_BZ2:
                    return "too_big", f"{length} bytes compressed"
                fd, bz_tmp = tempfile.mkstemp(dir=tmpdir, prefix=".fetch-", suffix=".bz2")
                md5 = hashlib.md5()
                got = 0
                with os.fdopen(fd, "wb") as out:
                    while True:
                        chunk = resp.read(1 << 20)
                        if not chunk:
                            break
                        got += len(chunk)
                        if got > MAX_BZ2:
                            return "too_big", "more than the per-map limit"
                        md5.update(chunk)
                        out.write(chunk)
            if length and got != length:
                return "bad_file", f"download cut short ({got} of {length} bytes)"
            if re.fullmatch(r"[0-9a-f]{32}", etag) and md5.hexdigest() != etag:
                return "bad_file", "MD5 does not match the FastDL ETag"
            # decompress: bz2 checks the CRC of every block and of the stream; a cut file raises.
            # At most 1 MB comes out per call and the output is capped, so a small file that
            # expands to many GB (a bzip2 bomb) is stopped before it fills memory or the disk.
            limit = min(MAX_BSP, CAP)
            du = shutil.disk_usage(MAPS)
            floor = du.total * MIN_FREE_PCT / 200.0  # never go below half the free-space floor
            fd, bsp_tmp = tempfile.mkstemp(dir=tmpdir, prefix=".fetch-", suffix=".bsp")
            sha = hashlib.sha256()
            size = 0
            checked = 0
            dec = bz2.BZ2Decompressor()
            with open(bz_tmp, "rb") as src, os.fdopen(fd, "wb") as out:
                while not dec.eof:
                    if dec.needs_input:
                        chunk = src.read(1 << 20)
                        if not chunk:
                            break
                    else:
                        chunk = b""
                    data = dec.decompress(chunk, max_length=1 << 20)
                    size += len(data)
                    if size > limit:
                        return "too_big", f"more than {limit} bytes decompressed"
                    if size - checked >= 64 << 20:
                        checked = size
                        if shutil.disk_usage(MAPS).free < floor:
                            return "no_space", "the disk would fill while decompressing"
                    sha.update(data)
                    out.write(data)
            if not dec.eof:
                return "bad_file", "bzip2 stream ended early"
            os.remove(bz_tmp)
            bz_tmp = None
            bad = check_bsp(bsp_tmp)
            if bad:
                return "bad_file", bad
            with STATE_LOCK:
                st = load_state()
                if not make_room(st, size):
                    save_state(st)
                    return "no_space", f"{size} bytes do not fit under the cap"
                os.chmod(bsp_tmp, 0o644)
                os.replace(bsp_tmp, bsp_path(name))
                bsp_tmp = None
                now = int(time.time())
                st["maps"][name] = {"bytes": size, "sha256": sha.hexdigest(), "fetched": now, "played": now}
                save_state(st)
            log(f"fetched {name}: {size} bytes, sha256 {sha.hexdigest()[:16]}")
            return "fetched", str(size)
        except (EOFError, ValueError) as e:  # corrupt bzip2 data
            return "bad_file", str(e)[:200]
        except (OSError, urllib.error.URLError) as e:
            return "error", str(e)[:200]
        finally:
            for p in (bz_tmp, bsp_tmp):
                if p:
                    try:
                        os.remove(p)
                    except FileNotFoundError:
                        pass


def played(name, nxt=""):
    if not valid_name(name):
        return
    with STATE_LOCK:
        st = load_state()
        st["current"] = name
        if nxt and valid_name(nxt):
            st["next"] = nxt
        if name in st["maps"]:
            st["maps"][name]["played"] = int(time.time())
        save_state(st)


def status():
    with STATE_LOCK:
        st = load_state()
        used = managed_bytes(st)
    du = shutil.disk_usage(MAPS)
    return {
        "cap_bytes": CAP, "managed_bytes": used, "min_free_pct": MIN_FREE_PCT,
        "disk_free_pct": round(du.free * 100.0 / du.total, 1),
        "current": st["current"], "next": st["next"], "rotation": rotation(),
        "managed": {k: {"bytes": v["bytes"], "played": v.get("played", 0)} for k, v in sorted(st["maps"].items())},
    }


# ---------------------------------------------------------------- server
class Handler(http.server.BaseHTTPRequestHandler):
    def _send(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        q = urllib.parse.parse_qs(u.query)
        name = (q.get("map") or [""])[0]
        if u.path == "/ensure":
            st, detail = fetch(name)
            ok = st in ("present", "fetched")
            log(f"ensure {name!r}: {st} {detail}")
            self._send(200, {"ok": ok, "map": name, "status": st, "detail": detail})
        elif u.path == "/played":
            played(name, (q.get("next") or [""])[0])
            self._send(200, {"ok": True})
        elif u.path == "/status":
            self._send(200, status())
        else:
            self._send(404, {"ok": False})

    def log_message(self, fmt, *args):
        pass


class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def main(argv):
    cmd = argv[1] if len(argv) > 1 else "status"
    if cmd == "serve":
        os.makedirs(MAPS, exist_ok=True)
        log(f"serving on 127.0.0.1:{PORT}, maps {MAPS}, cap {CAP} bytes, keep {MIN_FREE_PCT}% free")
        Server(("127.0.0.1", PORT), Handler).serve_forever()
    elif cmd == "ensure":
        rc = 0
        for name in argv[2:]:
            st, detail = fetch(name)
            print(f"{name}: {st} {detail}".rstrip())
            rc |= st not in ("present", "fetched")
        return rc
    elif cmd == "rotation":
        rc = 0
        for name in rotation():
            st, detail = fetch(name)
            print(f"{name}: {st} {detail}".rstrip())
            rc |= st not in ("present", "fetched")
        return rc
    elif cmd == "evict":
        return 0 if evict() else 1
    elif cmd == "status":
        print(json.dumps(status(), indent=1))
    else:
        print(__doc__)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
