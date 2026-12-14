#!/usr/bin/env python3
"""Generate Android launcher icons + splash screens from public/icon.svg.

The icon art is simple geometry (rounded rect, two rings, center dot, four
tick lines in #22d3ee on #0f172a), so it is rasterised analytically with
supersampling instead of depending on an SVG renderer being installed.

Outputs (into android/app/src/main/res):
  - mipmap-{mdpi..xxxhdpi}/ic_launcher.png        legacy launcher (48dp base)
  - mipmap-{mdpi..xxxhdpi}/ic_launcher_round.png  round launcher (circle clip)
  - mipmap-{mdpi..xxxhdpi}/ic_launcher_foreground.png  adaptive fg (108dp,
    art scaled into the 66dp safe zone, transparent background)
  - drawable{,-land,-port}-{density}/splash.png   splash (same sizes as the
    Capacitor template: dark bg + centered emblem, no rounded rect)

Run: python3 scripts/generate-android-icons.py
"""

import math
import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RES = ROOT / "android/app/src/main/res"

BG = (15, 23, 42)  # #0f172a
CYAN = (34, 211, 238)  # #22d3ee
SS = 3  # supersampling factor per axis

# Emblem tick lines (svg coords): ((x1,y1),(x2,y2))
LINES = [((32, 8), (32, 16)), ((32, 48), (32, 56)), ((8, 32), (16, 32)), ((48, 32), (56, 32))]


def blend(dst, src_rgb, alpha):
    """Composite src over dst (both RGBA lists, dst mutated)."""
    sa = alpha * src_rgb[3] / 255.0 if len(src_rgb) > 3 else alpha
    da = dst[3] / 255.0
    oa = sa + da * (1 - sa)
    if oa <= 0:
        dst[0] = dst[1] = dst[2] = dst[3] = 0
        return
    for i in range(3):
        dst[i] = (src_rgb[i] * sa + dst[i] * da * (1 - sa)) / oa
    dst[3] = oa * 255.0


def dist_seg(px, py, x1, y1, x2, y2):
    dx = x2 - x1
    dy = y2 - y1
    l2 = dx * dx + dy * dy
    if l2 == 0:
        return math.hypot(px - x1, py - y1)
    t = max(0.0, min(1.0, ((px - x1) * dx + (py - y1) * dy) / l2))
    return math.hypot(px - (x1 + t * dx), py - (y1 + t * dy))


def round_rect_inside(px, py, r=14.0):
    # svg viewBox 0..64, rx=14
    if px < 0 or px > 64 or py < 0 or py > 64:
        return False
    cx = min(max(px, r), 64 - r)
    cy = min(max(py, r), 64 - r)
    return math.hypot(px - cx, py - cy) <= r


def emblem(px, py, out):
    """Composite the cyan emblem (rings, dot, ticks) at svg point into out."""
    d = math.hypot(px - 32, py - 32)
    if abs(d - 17) <= 1.25:
        blend(out, CYAN, 1.0)
    if abs(d - 9) <= 0.75:
        blend(out, CYAN, 0.6)
    if d <= 3:
        blend(out, CYAN, 1.0)
    for (x1, y1), (x2, y2) in LINES:
        if dist_seg(px, py, x1, y1, x2, y2) <= 1.25:
            blend(out, CYAN, 1.0)
            break


def sample_icon(sx, sy):
    """RGBA (floats) for one supersample point in icon mode."""
    out = [0.0, 0.0, 0.0, 0.0]
    if round_rect_inside(sx, sy):
        blend(out, (*BG, 255), 1.0)
    emblem(sx, sy, out)
    return out


def sample_foreground(sx, sy):
    """Adaptive foreground: emblem scaled so its 8..56 span fills 66% width."""
    # sx/sy arrive in 0..64 svg units; normalize to 0..1 fraction first.
    fx = sx / 64.0
    fy = sy / 64.0
    ex = (fx - 0.5) * (48 / 0.66) + 32
    ey = (fy - 0.5) * (48 / 0.66) + 32
    out = [0.0, 0.0, 0.0, 0.0]
    emblem(ex, ey, out)
    return out


def sample_round(sx, sy):
    """Round launcher: full icon clipped to the inscribed circle."""
    d = math.hypot(sx - 32, sy - 32)
    if d > 32:
        return [0.0, 0.0, 0.0, 0.0]
    return sample_icon(sx, sy)


def render(w, h, sampler):
    """Render w×h RGBA rows (bytes) with SS×SS supersampling."""
    rows = []
    inv = 1.0 / (SS * SS)
    for y in range(h):
        row = bytearray()
        for x in range(w):
            r = g = b = a = 0.0
            for syi in range(SS):
                sy = (y + (syi + 0.5) / SS) / h * 64.0
                for sxi in range(SS):
                    sx = (x + (sxi + 0.5) / SS) / w * 64.0
                    pr, pg, pb, pa = sampler(sx, sy)
                    r += pr
                    g += pg
                    b += pb
                    a += pa
            row += bytes(
                (
                    int(round(r * inv)),
                    int(round(g * inv)),
                    int(round(b * inv)),
                    int(round(a * inv)),
                )
            )
        rows.append(bytes(row))
    return rows


def render_splash(w, h):
    """Dark full-bleed bg + centered emblem (span = 38% of the short side)."""
    ready = BG + (255,)
    rows = [bytes(ready) * w for _ in range(h)]
    span_px = min(w, h) * 0.38
    cx, cy = w / 2, h / 2
    x0 = int(cx - span_px / 2)
    x1 = int(cx + span_px / 2)
    y0 = int(cy - span_px / 2)
    y1 = int(cy + span_px / 2)
    inv = 1.0 / (SS * SS)
    out_rows = list(rows)
    for y in range(y0, y1):
        row = bytearray(out_rows[y])
        for x in range(x0, x1):
            r = g = b = a = 0.0
            for syi in range(SS):
                py = (y + (syi + 0.5) / SS - cy) / span_px * 48 + 32
                for sxi in range(SS):
                    px = (x + (sxi + 0.5) / SS - cx) / span_px * 48 + 32
                    tmp = [0.0, 0.0, 0.0, 0.0]
                    emblem(px, py, tmp)
                    r += tmp[0]
                    g += tmp[1]
                    b += tmp[2]
                    a += tmp[3]
            ea = a * inv / 255.0
            o = x * 4
            row[o] = int(round((r * inv) * ea + BG[0] * (1 - ea))) if ea > 0 else BG[0]
            row[o + 1] = int(round((g * inv) * ea + BG[1] * (1 - ea))) if ea > 0 else BG[1]
            row[o + 2] = int(round((b * inv) * ea + BG[2] * (1 - ea))) if ea > 0 else BG[2]
            row[o + 3] = 255
        out_rows[y] = bytes(row)
    return out_rows


def png_bytes(w, h, rows):
    def chunk(tag, data):
        c = struct.pack(">I", len(data)) + tag + data
        return c + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    raw = b"".join(b"\x00" + row for row in rows)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(raw, 9))
        + chunk(b"IEND", b"")
    )


def write_png(path, w, h, rows):
    png = png_bytes(w, h, rows)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(png)
    print(f"wrote {path.relative_to(ROOT)} ({w}x{h}, {len(png)} bytes)")


def write_ico(path, sizes):
    """Windows .ico embedding one PNG per size (supported since Vista)."""
    entries = []
    offset = 6 + 16 * len(sizes)
    blobs = []
    for size in sizes:
        blob = png_bytes(size, size, render(size, size, sample_icon))
        blobs.append(blob)
        entries.append(
            struct.pack(
                "<BBBBHHII",
                size if size < 256 else 0,
                size if size < 256 else 0,
                0,
                0,
                1,
                32,
                len(blob),
                offset,
            )
        )
        offset += len(blob)
    ico = struct.pack("<HHH", 0, 1, len(sizes)) + b"".join(entries) + b"".join(blobs)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(ico)
    print(f"wrote {path.relative_to(ROOT)} ({len(ico)} bytes)")


def png_size(path):
    data = path.read_bytes()[:33]
    return struct.unpack(">II", data[16:24])


def main():
    densities = {
        "mdpi": 48,
        "hdpi": 72,
        "xhdpi": 96,
        "xxhdpi": 144,
        "xxxhdpi": 192,
    }
    fg_densities = {
        "mdpi": 108,
        "hdpi": 162,
        "xhdpi": 216,
        "xxhdpi": 288,
        "xxxhdpi": 432,
    }
    for name, size in densities.items():
        d = RES / f"mipmap-{name}"
        write_png(d / "ic_launcher.png", size, size, render(size, size, sample_icon))
        write_png(d / "ic_launcher_round.png", size, size, render(size, size, sample_round))
    for name, size in fg_densities.items():
        d = RES / f"mipmap-{name}"
        write_png(d / "ic_launcher_foreground.png", size, size, render(size, size, sample_foreground))

    # Splash screens: same sizes as the files currently in the template.
    for path in sorted(RES.glob("drawable*/splash.png")):
        w, h = png_size(path)
        write_png(path, w, h, render_splash(w, h))

    # Windows .exe icon for the Electron portable build.
    write_ico(ROOT / "electron/icon.ico", [256, 128, 64, 48, 32, 16])


if __name__ == "__main__":
    main()
