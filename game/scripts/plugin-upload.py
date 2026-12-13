#!/usr/bin/env python3
"""Publish built .smx plugins to the plugin update host (R2 bucket titan-plugin-builds, served at plugins.titan.tf).

    plugin-upload.py --target <name> [--version <git sha or label>] file.smx [file.smx ...]
    plugin-upload.py --target <name> --list              published manifests, newest last
    plugin-upload.py --target <name> --restore <stamp>   make an older manifest the live one again

Layout in the bucket:
    plugins/<target>/files/<sha256>/<name>.smx     never changes once written (served with a 1 year edge cache)
    plugins/<target>/manifests/<UTC stamp>.json    every published manifest, for --restore
    plugins/<target>/manifest.json                 the live one, written last (never cached)
Files go up first and the manifest last, so a server never sees a manifest that points at a missing file.
The manifest lists exactly the files given: a plugin left out is not removed from servers (plugin-pull never
deletes), it is just no longer updated.

Credentials (never printed, never passed on the command line): the files in $R2_PLUGIN_SECRETS
(default /srv/pool/secrets/r2-plugin-builds): access_key_id, secret_access_key, r2.env (R2_ENDPOINT, R2_BUCKET).
The key can write only this bucket. Python stdlib only.
"""
import argparse, datetime, hashlib, hmac, json, os, re, sys, urllib.error, urllib.parse, urllib.request

SECRETS = os.environ.get("R2_PLUGIN_SECRETS", "/srv/pool/secrets/r2-plugin-builds")
TARGET_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{0,63}$")
NAME_RE = re.compile(r"^[A-Za-z0-9._+-]{1,96}\.smx$")
STAMP_RE = re.compile(r"^\d{8}T\d{6}Z$")
MAX_FILE = 32 * 1024 * 1024


def read_secret(name):
    with open(os.path.join(SECRETS, name)) as f:
        return f.read().strip()


class R2:
    def __init__(self):
        env = {}
        for line in open(os.path.join(SECRETS, "r2.env")):
            if "=" in line and not line.lstrip().startswith("#"):
                k, v = line.strip().split("=", 1)
                env[k] = v.strip().strip('"')
        self.endpoint = env["R2_ENDPOINT"].rstrip("/")
        self.bucket = env["R2_BUCKET"]
        self.host = urllib.parse.urlparse(self.endpoint).netloc
        self._id = read_secret("access_key_id")
        self._secret = read_secret("secret_access_key")

    def call(self, method, key="", body=b"", query="", headers=None):
        now = datetime.datetime.now(datetime.timezone.utc)
        amz, day = now.strftime("%Y%m%dT%H%M%SZ"), now.strftime("%Y%m%d")
        path = "/" + self.bucket + ("/" + urllib.parse.quote(key, safe="/-_.~") if key else "")
        payload = hashlib.sha256(body).hexdigest()
        h = {"host": self.host, "x-amz-content-sha256": payload, "x-amz-date": amz}
        for k, v in (headers or {}).items():
            h[k.lower()] = v
        names = sorted(h)
        canon = "\n".join([method, path, query, "".join(f"{k}:{h[k]}\n" for k in names), ";".join(names), payload])
        scope = f"{day}/auto/s3/aws4_request"
        sts = "\n".join(["AWS4-HMAC-SHA256", amz, scope, hashlib.sha256(canon.encode()).hexdigest()])
        k = ("AWS4" + self._secret).encode()
        for part in (day, "auto", "s3", "aws4_request"):
            k = hmac.new(k, part.encode(), hashlib.sha256).digest()
        sig = hmac.new(k, sts.encode(), hashlib.sha256).hexdigest()
        h["authorization"] = (f"AWS4-HMAC-SHA256 Credential={self._id}/{scope}, "
                              f"SignedHeaders={';'.join(names)}, Signature={sig}")
        del h["host"]
        url = self.endpoint + path + ("?" + query if query else "")
        req = urllib.request.Request(url, data=body if method in ("PUT", "POST") else None, method=method, headers=h)
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.status, r.read()
        except urllib.error.HTTPError as e:
            return e.code, e.read()[:300]

    def put(self, key, body, ctype, cache):
        st, out = self.call("PUT", key, body, headers={"content-type": ctype, "cache-control": cache})
        if st != 200:
            raise SystemExit(f"PUT {key}: HTTP {st} {out[:200]!r}")

    def exists(self, key):
        st, _ = self.call("HEAD", key)
        return st == 200


def stamp():
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%dT%H%M%SZ")


def publish(r2, a):
    files, names = [], set()
    for path in a.files:
        name = os.path.basename(path)
        if not NAME_RE.match(name) or name in names:
            raise SystemExit(f"bad or repeated file name: {name[:100]!r}")
        data = open(path, "rb").read()
        if not 0 < len(data) <= MAX_FILE:
            raise SystemExit(f"{name}: empty or larger than {MAX_FILE} bytes")
        names.add(name)
        files.append((name, data, hashlib.sha256(data).hexdigest()))
    base = f"plugins/{a.target}"
    for name, data, sha in files:
        key = f"{base}/files/{sha}/{name}"
        if r2.exists(key):
            print(f"  {name} {len(data)} bytes {sha[:12]} already there")
        else:
            r2.put(key, data, "application/octet-stream", "public, max-age=31536000, immutable")
            print(f"  {name} {len(data)} bytes {sha[:12]} uploaded")
    st = stamp()
    man = {"schema": 1, "target": a.target, "version": a.version or st, "created": st,
           "files": [{"name": n, "sha256": s, "size": len(d)} for n, d, s in sorted(files)]}
    body = (json.dumps(man, indent=1) + "\n").encode()
    r2.put(f"{base}/manifests/{st}.json", body, "application/json", "no-store")
    r2.put(f"{base}/manifest.json", body, "application/json", "no-store")
    print(f"published {a.target} {man['version']}: {len(files)} files, manifest {st}")


def list_manifests(r2, target):
    prefix = f"plugins/{target}/manifests/"
    st, out = r2.call("GET", "", query="list-type=2&prefix=" + urllib.parse.quote(prefix, safe=""))
    if st != 200:
        raise SystemExit(f"list: HTTP {st}")
    return sorted(re.findall(re.escape(prefix) + r"(\d{8}T\d{6}Z)\.json", out.decode()))


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--target", required=True)
    p.add_argument("--version")
    g = p.add_mutually_exclusive_group()
    g.add_argument("--list", action="store_true")
    g.add_argument("--restore", metavar="STAMP")
    p.add_argument("files", nargs="*")
    a = p.parse_args()
    if not TARGET_RE.match(a.target) or (a.version and not re.match(r"^[A-Za-z0-9._+-]{1,64}$", a.version)):
        raise SystemExit("bad --target or --version")
    r2 = R2()
    if a.list:
        for s in list_manifests(r2, a.target):
            print(s)
    elif a.restore:
        if not STAMP_RE.match(a.restore) or a.restore not in list_manifests(r2, a.target):
            raise SystemExit(f"no manifest {a.restore!r} for {a.target}")
        st, body = r2.call("GET", f"plugins/{a.target}/manifests/{a.restore}.json")
        if st != 200:
            raise SystemExit(f"get manifest: HTTP {st}")
        r2.put(f"plugins/{a.target}/manifest.json", body, "application/json", "no-store")
        print(f"live manifest for {a.target} is now {a.restore}")
    elif a.files:
        publish(r2, a)
    else:
        p.error("give .smx files, --list or --restore")


if __name__ == "__main__":
    main()
