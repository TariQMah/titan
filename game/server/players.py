#!/usr/bin/env python3
"""Humans on a titan TF2 server, from the public server query (A2S_INFO). Usage: players.py [host|local] [port]
Prints the number of human players (players minus bots), or nothing with exit 1 when the server
does not answer. Needs no password: titan-server blanks rcon_password every minute, so the
setup and update scripts cannot count players over RCON."""
import socket
import struct
import sys

Q = b"\xff\xff\xff\xffTSource Engine Query\x00"


def cstr(b, i):
    j = b.index(b"\x00", i)
    return j + 1


def local_ip():
    """This machine's own network address. TF2 ignores A2S queries sent to 127.0.0.1."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))  # no packet is sent; this only picks the outgoing address
        return s.getsockname()[0]
    finally:
        s.close()


def main():
    host = sys.argv[1] if len(sys.argv) > 1 and sys.argv[1] != "local" else local_ip()
    port = int(sys.argv[2]) if len(sys.argv) > 2 else 27015
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    s.settimeout(3)
    try:
        s.sendto(Q, (host, port))
        data, _ = s.recvfrom(1400)
        if data[4:5] == b"A":  # challenge: ask again with it
            s.sendto(Q + data[5:9], (host, port))
            data, _ = s.recvfrom(1400)
    except OSError:
        return 1
    if data[4:5] != b"I":
        return 1
    i = 6  # header + protocol byte
    for _ in range(4):  # name, map, folder, game
        i = cstr(data, i)
    i += 2  # app id
    players, _max, bots = struct.unpack("<BBB", data[i:i + 3])
    print(max(players - bots, 0))
    return 0


if __name__ == "__main__":
    sys.exit(main())
