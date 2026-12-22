#!/usr/bin/env python3
"""Turns Blender's uncompressed half-float EXRs into the raw rows the game loads.

usage: pack.py RENDERS ASSETS         the table: light layers, position map, surround views
       pack.py --parts PARTS ASSETS   the moving parts: how each position differs from the table (pack that first)
Each output row holds all the reds, then the greens, then the blues.
"""
import json, math, struct, sys, pathlib

def header(d):
    assert d[:4] == b"\x76\x2f\x31\x01", "not an EXR"
    at, attrs = 8, {}
    while d[at]:
        end = d.index(b"\0", at); name = d[at:end].decode(); at = end + 1
        at = d.index(b"\0", at) + 1
        n, = struct.unpack_from("<i", d, at); attrs[name] = d[at + 4:at + 4 + n]; at += 4 + n
    x0, y0, x1, y1 = struct.unpack("<4i", attrs["dataWindow"])
    return at + 1, attrs, x1 - x0 + 1, y1 - y0 + 1, y0

def size(path): return header(path.read_bytes())[2:4]

def rows(path):
    d = path.read_bytes(); at, attrs, w, h, y0 = header(d)
    assert attrs["compression"] == b"\0", "expected an uncompressed EXR"
    names, c, i = [], attrs["channels"], 0
    while c[i]:
        end = c.index(b"\0", i); names.append(c[i:end].decode()); assert struct.unpack_from("<i", c, end + 1)[0] == 1, "expected half floats"; i = end + 17
    out = [b""] * h
    for off in struct.unpack_from(f"<{h}Q", d, at):
        y, _ = struct.unpack_from("<2i", d, off); ch = {n: d[off + 8 + k * w * 2:off + 8 + (k + 1) * w * 2] for k, n in enumerate(names)}
        out[y - y0] = ch["R"] + ch["G"] + ch["B"]
    return b"".join(out)

def held(r, g, b):
    """The colour as the graphics chip keeps it: nine bits each and a shared exponent, as in stage.m."""
    top = max(r, g, b, 0); e = max(-15, math.frexp(top)[1])
    if math.floor(math.ldexp(top, 9 - e) + .5) > 511: e += 1
    return [math.ldexp(min(511, math.floor(math.ldexp(max(v, 0), 9 - e) + .5)), e - 9) for v in (r, g, b)]

def base(path, p, view):
    """The part of a table layer under patch p, as the game holds it."""
    d, w, n, out = path.read_bytes(), p["w"], view["w"], []
    for y in range(p["y"], p["y"] + p["h"]):
        r, g, b = (struct.unpack_from(f"<{w}e", d, ((y * 3 + c) * n + p["x"]) * 2) for c in range(3))
        for ch in zip(*(held(*q) for q in zip(r, g, b))): out.extend(ch)
    return out

def delta(a, rest, under, w, h):
    """What to add to the table to get a, wherever a is not just rest with other render noise. Fades out at the patch's edges."""
    n = w * 3; va, vr, out = struct.unpack(f"<{n*h}e", a), struct.unpack(f"<{n*h}e", rest), []
    for y in range(h):
        ey = min(1, (min(y, h - 1 - y) + .5) / 10)
        for i in range(n):
            x = i % w; p, q = va[y * n + i], vr[y * n + i]
            far = abs(p - q) / (0.02 * max(p, q) + 1e-4)
            out.append((p - under[y * n + i]) * min(1, (min(x, w - 1 - x) + .5) / 10) * ey * min(1, max(0, far - .5)))
    return struct.pack(f"<{len(out)}e", *out)

def table(src, dst):
    view = json.loads((src / "view.json").read_text())
    for g in view["groups"]: (dst / f"{g}.layer").write_bytes(rows(src / f"{g}.exr"))
    (dst / "position.layer").write_bytes(rows(src / "position.exr"))
    (dst / "probes.layer").write_bytes(b"".join(rows(src / f"probe{i}_{g}.exr") for g in view["groups"] for i in range(len(view["probes"]))))
    (dst / "view.json").write_text(json.dumps(view))

def parts(src, dst):
    view = json.loads((dst / "view.json").read_text()); groups = view["groups"]; todo = json.loads((src / "parts.json").read_text())
    for p in todo:
        rest = {g: rows(src / f"{p['name']}_0_{g}.exr") for g in groups}
        under = {g: base(dst / f"{g}.layer", p, view) for g in groups}
        (dst / f"{p['name']}.layer").write_bytes(b"".join(delta(rows(src / f"{p['name']}_{k}_{g}.exr"), rest[g], under[g], p["w"], p["h"]) for k in range(p["frames"]) for g in groups))
        (dst / f"{p['name']}_position.layer").write_bytes(b"".join(rows(src / f"{p['name']}_{k}_position.exr") for k in range(p["frames"])))
    (dst / "parts.json").write_text(json.dumps(todo))

if __name__ == "__main__":
    split = sys.argv[1] == "--parts"
    src, dst = map(pathlib.Path, sys.argv[-2:]); (parts if split else table)(src, dst)
    print({f.name: f.stat().st_size for f in sorted(dst.iterdir())})
