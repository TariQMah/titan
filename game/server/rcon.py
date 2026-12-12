#!/usr/bin/env python3
"""Minimal Source RCON client (titan game servers). Usage: rcon.py <host> <port> <password-file> <command...>
Reads the password from a file so it never shows in ps or logs."""
import socket
import struct
import sys


def pkt(rid, kind, body):
    data = struct.pack("<ii", rid, kind) + body.encode() + b"\x00\x00"
    return struct.pack("<i", len(data)) + data


def recv(s):
    raw = b""
    while len(raw) < 4:
        chunk = s.recv(4 - len(raw))
        if not chunk:
            raise EOFError
        raw += chunk
    (size,) = struct.unpack("<i", raw)
    data = b""
    while len(data) < size:
        chunk = s.recv(size - len(data))
        if not chunk:
            raise EOFError
        data += chunk
    rid, kind = struct.unpack("<ii", data[:8])
    return rid, kind, data[8:-2].decode(errors="replace")


def main():
    host, port, pwfile = sys.argv[1], int(sys.argv[2]), sys.argv[3]
    cmd = " ".join(sys.argv[4:])
    with open(pwfile) as f:
        pw = f.read().strip()
    s = socket.create_connection((host, port), timeout=5)
    s.sendall(pkt(1, 3, pw))
    while True:
        rid, kind, _ = recv(s)
        if kind == 2:
            break
    if rid == -1:
        print("rcon: auth failed", file=sys.stderr)
        sys.exit(2)
    s.sendall(pkt(2, 2, cmd))
    s.sendall(pkt(3, 0, ""))  # empty marker: its reply ends the output
    out = []
    while True:
        rid, kind, body = recv(s)
        if rid == 3:
            break
        out.append(body)
    sys.stdout.write("".join(out))


if __name__ == "__main__":
    main()
