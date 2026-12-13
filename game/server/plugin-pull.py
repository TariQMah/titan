#!/usr/bin/env python3
"""Pull SourceMod plugin updates (.smx) from the plugin update host into a server's plugins folder.

    plugin-pull.py --target <name> --plugins-dir <tf/addons/sourcemod/plugins> [--dry-run]
    plugin-pull.py --target <name> --plugins-dir <dir> --rollback       put back the files the last pull replaced
    plugin-pull.py --target <name> --plugins-dir <dir> --status         what the last pull did

It reads <base>/plugins/<target>/manifest.json (written by game/scripts/plugin-upload.py), downloads every .smx
whose sha256 differs from the file on disk, checks size and sha256, and only when every changed file checked out
swaps them in (rename in the same folder, so SourceMod never sees half a file). SourceMod reloads a plugin whose
file changed at the next map change: nothing here changes the map, reloads or restarts the server.
The replaced files are kept in <backup-dir>/<UTC time>/ (newest --keep runs). Files that are not in the manifest
are never touched or deleted. Run it as the owner of the plugins folder (the tf2 user), never as root.
Exit: 0 ok (changed or not), 1 failed (nothing swapped), 2 bad use or nothing published, 75 another pull runs.
"""
import argparse, datetime, fcntl, hashlib, json, os, re, shutil, sys, time, urllib.error, urllib.request

BASE = "https://plugins.titan.tf"
UA = "titan-plugin-pull/1"
TARGET_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{0,63}$")
NAME_RE = re.compile(r"^[A-Za-z0-9._+-]{1,96}\.smx$")
SHA_RE = re.compile(r"^[0-9a-f]{64}$")
MAX_FILE = 32 * 1024 * 1024
MAX_MANIFEST = 1024 * 1024


def log(*a):
    print(*a, flush=True)


def get(url, limit, timeout):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        data = r.read(limit + 1)
    if len(data) > limit:
        raise ValueError(f"{url}: larger than {limit} bytes")
    return data


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def load_manifest(base, target, timeout):
    raw = get(f"{base}/plugins/{target}/manifest.json", MAX_MANIFEST, timeout)
    m = json.loads(raw)
    if m.get("schema") != 1 or m.get("target") != target or not isinstance(m.get("files"), list):
        raise ValueError("manifest: wrong schema or target")
    seen = set()
    for f in m["files"]:
        n, s, z = f.get("name"), f.get("sha256"), f.get("size")
        if not (isinstance(n, str) and NAME_RE.match(n) and isinstance(s, str) and SHA_RE.match(s)
                and isinstance(z, int) and 0 < z <= MAX_FILE) or n in seen:
            raise ValueError(f"manifest: bad entry {str(n)[:100]!r}")
        seen.add(n)
    return m


def prune(backup_dir, keep):
    runs = sorted(d for d in os.listdir(backup_dir) if re.match(r"^\d{8}T\d{6}Z$", d))
    for d in runs[:-keep] if keep > 0 else runs:
        shutil.rmtree(os.path.join(backup_dir, d), ignore_errors=True)


def pull(a):
    t0 = time.monotonic()
    try:
        m = load_manifest(a.base_url, a.target, a.timeout)
    except urllib.error.HTTPError as e:
        log(f"manifest for {a.target}: HTTP {e.code}" + (" (nothing published)" if e.code == 404 else ""))
        return 2 if e.code == 404 else 1
    except Exception as e:  # noqa: BLE001
        log(f"manifest for {a.target}: {type(e).__name__}: {e}")
        return 1
    todo, same = [], 0
    for f in m["files"]:
        dest = os.path.join(a.plugins_dir, f["name"])
        if os.path.isfile(dest) and os.path.getsize(dest) == f["size"] and sha256_file(dest) == f["sha256"]:
            same += 1
        else:
            todo.append(f)
    log(f"{a.target} {m.get('version', '?')}: {len(todo)} changed, {same} unchanged")
    if not todo or a.dry_run:
        for f in todo:
            log(f"  would stage {f['name']} ({f['size']} bytes)")
        return 0

    parts = []
    try:
        for f in todo:  # 1. download and check every file before anything is swapped
            part = os.path.join(a.plugins_dir, f".plugin-pull.{f['name']}.part")
            t1 = time.monotonic()
            data = get(f"{a.base_url}/plugins/{a.target}/files/{f['sha256']}/{f['name']}", MAX_FILE, a.timeout)
            if len(data) != f["size"] or hashlib.sha256(data).hexdigest() != f["sha256"]:
                raise ValueError(f"{f['name']}: size or sha256 does not match the manifest")
            with open(part, "wb") as out:
                out.write(data)
                out.flush()
                os.fsync(out.fileno())
            os.chmod(part, 0o644)
            parts.append((f, part))
            log(f"  fetched {f['name']} {f['size']} bytes in {time.monotonic() - t1:.3f}s, sha256 ok")
    except Exception as e:  # noqa: BLE001
        for _, p in parts:
            os.unlink(p)
        part = locals().get("part")
        if part and os.path.exists(part):
            os.unlink(part)
        log(f"FAILED, nothing swapped: {type(e).__name__}: {e}")
        return 1

    stamp = datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    run = os.path.join(a.backup_dir, stamp)
    os.makedirs(run, mode=0o755, exist_ok=True)
    replaced = []
    for f, part in parts:  # 2. keep the previous file, then swap
        dest = os.path.join(a.plugins_dir, f["name"])
        if os.path.isfile(dest):
            shutil.copy2(dest, os.path.join(run, f["name"]))
            replaced.append(f["name"])
        os.replace(part, dest)
        log(f"  staged {f['name']} for the next map change")
    with open(os.path.join(run, "pull.json"), "w") as out:
        json.dump({"target": a.target, "version": m.get("version"), "time": stamp,
                   "staged": [f["name"] for f, _ in parts], "replaced": replaced}, out, indent=1)
    prune(a.backup_dir, a.keep)
    log(f"done in {time.monotonic() - t0:.3f}s: {len(parts)} staged, previous files in {run}")
    return 0


def last_run(backup_dir):
    runs = sorted(d for d in os.listdir(backup_dir) if re.match(r"^\d{8}T\d{6}Z$", d)) if os.path.isdir(backup_dir) else []
    return os.path.join(backup_dir, runs[-1]) if runs else None


def rollback(a):
    run = last_run(a.backup_dir)
    if not run:
        log("no pull to roll back")
        return 1
    info = json.load(open(os.path.join(run, "pull.json")))
    for name in info.get("staged", []):
        if not NAME_RE.match(name):
            continue
        dest, old = os.path.join(a.plugins_dir, name), os.path.join(run, name)
        if os.path.isfile(old):
            tmp = os.path.join(a.plugins_dir, f".plugin-pull.{name}.part")
            shutil.copy2(old, tmp)
            os.replace(tmp, dest)
            log(f"  put back {name} (takes effect at the next map change)")
        elif os.path.isfile(dest):
            os.makedirs(os.path.join(a.plugins_dir, "disabled"), exist_ok=True)
            os.replace(dest, os.path.join(a.plugins_dir, "disabled", name))
            log(f"  {name} was new in that pull: moved to plugins/disabled")
    shutil.rmtree(run)
    log(f"rolled back the pull of {info.get('time')} ({info.get('version')})")
    return 0


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--target", required=True)
    p.add_argument("--plugins-dir", required=True)
    p.add_argument("--backup-dir", help="default: <plugins-dir>/../plugin-pull-backup")
    p.add_argument("--base-url", default=os.environ.get("PLUGIN_PULL_BASE", BASE))
    p.add_argument("--keep", type=int, default=5)
    p.add_argument("--timeout", type=int, default=30)
    g = p.add_mutually_exclusive_group()
    g.add_argument("--dry-run", action="store_true")
    g.add_argument("--rollback", action="store_true")
    g.add_argument("--status", action="store_true")
    a = p.parse_args()
    a.base_url = a.base_url.rstrip("/")
    if not TARGET_RE.match(a.target) or not a.base_url.startswith("https://"):
        log("bad --target or --base-url (https only)")
        return 2
    a.plugins_dir = os.path.realpath(a.plugins_dir)
    if not os.path.isdir(a.plugins_dir):
        log(f"no such folder: {a.plugins_dir}")
        return 2
    if os.geteuid() == 0:
        log("refusing to run as root: run it as the owner of the plugins folder (sudo -u tf2 ...)")
        return 2
    a.backup_dir = os.path.realpath(a.backup_dir or os.path.join(a.plugins_dir, "..", "plugin-pull-backup"))
    if a.backup_dir == a.plugins_dir or a.backup_dir.startswith(a.plugins_dir + os.sep):
        log("--backup-dir must be outside the plugins folder (SourceMod would load the backups)")
        return 2
    os.makedirs(a.backup_dir, mode=0o755, exist_ok=True)
    if a.status:
        run = last_run(a.backup_dir)
        log(open(os.path.join(run, "pull.json")).read() if run else "no pull yet")
        return 0
    lock = open(os.path.join(a.backup_dir, ".lock"), "w")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        log("another pull runs")
        return 75
    return rollback(a) if a.rollback else pull(a)


if __name__ == "__main__":
    sys.exit(main())
