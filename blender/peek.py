#!/usr/bin/env python3
"""Tiles half-float EXRs into one PNG for a quick look. usage: peek.py OUT.png GAIN A.exr B.exr ..."""
import struct, sys, zlib, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from pack import rows, size
def png(path):
    p = pathlib.Path(path); w, h = size(p); d = rows(p); out = []
    for y in range(h):
        v = struct.unpack_from(f"<{w*3}e", d, y * w * 6); r = bytearray()
        for x in range(w):
            for c in range(3):
                t = max(v[c * w + x], 0) * gain; r.append(int(255 * min(t / (1 + t) * 1.2, 1) ** (1 / 2.2)))
        out.append(bytes(r))
    return w, h, out
gain = float(sys.argv[2]); tiles = [png(a) for a in sys.argv[3:]]
w = max(t[0] for t in tiles); data = b"".join(b"\0" + r + bytes((w - t[0]) * 3) for t in tiles for r in t[2]); h = sum(t[1] for t in tiles)
chunk = lambda k, b: struct.pack(">I", len(b)) + k + b + struct.pack(">I", zlib.crc32(k + b))
pathlib.Path(sys.argv[1]).write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(data)) + chunk(b"IEND", b""))
