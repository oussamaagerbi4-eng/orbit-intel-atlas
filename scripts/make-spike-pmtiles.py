#!/usr/bin/env python3
"""Generate a tiny SYNTHETIC PMTiles fixture around Grand Tunis (z10-z14).

Tiles are procedurally drawn patterns (no imagery, no licensing concerns):
a gradient encoding tile coords, border, crosshair and tint by zoom. The
fixture exists ONLY to prove range-read + rendering performance of the
PMTiles pipeline on web/Android/Electron; it is not a satellite product.

PMTiles v3: header(127B) + root directory (uncompressed) + metadata +
contiguous tile data. Tile ids use the standard Hilbert order.

Run: python3 scripts/make-spike-pmtiles.py  ->  public/tunis-spike.pmtiles
"""

import json
import math
import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public/tunis-spike.pmtiles"

BOUNDS = [[36.66, 9.98], [36.96, 10.38]]  # [[south, west], [north, east]] Grand Tunis
MIN_Z, MAX_Z = 10, 14
SIZE = 256


def latlng_to_tile(lat, lng, z):
    n = 2**z
    x = int((lng + 180) / 360 * n)
    r = math.radians(lat)
    y = int((1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * n)
    return x, y


def rot(n, x, y, rx, ry):
    if ry == 0:
        if rx == 1:
            x = n - 1 - x
            y = n - 1 - y
        x, y = y, x
    return x, y


def xy_to_hilbert_d(z, x, y):
    """Hilbert distance d for tile (x,y) at zoom z (Wikipedia xy2d)."""
    d = 0
    n = 2**z
    s = n // 2
    while s > 0:
        rx = 1 if (x & s) else 0
        ry = 1 if (y & s) else 0
        d += s * s * ((3 * rx) ^ ry)
        x, y = rot(s, x, y, rx, ry)
        s //= 2
    return d


def zxy_to_tile_id(z, x, y):
    if z == 0:
        return 0
    acc = 0
    for i in range(z):
        acc += (2**i) ** 2  # tiles in zooms [0, z)
    return acc + xy_to_hilbert_d(z, x, y)


def tile_png(z, x, y):
    """256x256 RGB PNG: flat tint encoding (z, x, y) + border + center cross.

    Flat fills keep the fixture tiny (a few KB per tile after zlib) while
    still letting rendering checks sample distinct colors per tile.
    """
    r = (x * 37) % 256
    g = 60 + (z - MIN_Z) * 40
    b = (y * 53) % 256
    plain = bytes((r, g, b)) * SIZE
    border = bytes((255, 255, 0)) * SIZE
    rows = []
    for py in range(SIZE):
        if py < 2 or py >= SIZE - 2:
            rows.append(border)
        elif abs(py - SIZE // 2) < 1:
            row = bytearray(plain)
            row[0:6] = bytes((255, 255, 255)) * 2
            rows.append(bytes(row))
        else:
            rows.append(plain)

    def chunk(tag, data):
        c = struct.pack(">I", len(data)) + tag + data
        return c + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    raw = b"".join(b"\x00" + row for row in rows)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", SIZE, SIZE, 8, 2, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(raw, 6))
        + chunk(b"IEND", b"")
    )


def uvarint(n):
    out = bytearray()
    while True:
        b = n & 0x7F
        n >>= 7
        if n:
            out.append(b | 0x80)
        else:
            out.append(b)
            return bytes(out)


def main():
    (south, west), (north, east) = BOUNDS
    entries = []  # (tile_id, png_bytes)
    for z in range(MIN_Z, MAX_Z + 1):
        x0, y0 = latlng_to_tile(north, west, z)
        x1, y1 = latlng_to_tile(south, east, z)
        for ty in range(y0, y1 + 1):
            for tx in range(x0, x1 + 1):
                entries.append((zxy_to_tile_id(z, tx, ty), tile_png(z, tx, ty)))
    entries.sort(key=lambda e: e[0])

    # Directory serialization is COLUMNAR: all tileId deltas, then all
    # runLengths, then all lengths, then all offsets (0 = contiguous after
    # the previous entry; the first entry encodes its real offset 0 as 1).
    directory = bytearray()
    directory += uvarint(len(entries))
    prev_id = 0
    for tid, _data in entries:
        directory += uvarint(tid - prev_id)
        prev_id = tid
    for _tid, _data in entries:
        directory += uvarint(1)  # runLength
    for _tid, data in entries:
        directory += uvarint(len(data))
    for i in range(len(entries)):
        directory += uvarint(0 if i > 0 else 1)
    directory = bytes(directory)

    metadata = json.dumps({"name": "TIU spike fixture (synthetic tiles, not imagery)"}).encode()
    tile_data = b"".join(data for _, data in entries)

    header_len = 127
    root_off = header_len
    meta_off = root_off + len(directory)
    data_off = meta_off + len(metadata)

    def e7(v):
        return int(round(v * 1e7))

    center_lat = (south + north) / 2
    center_lng = (west + east) / 2
    header = bytearray(127)
    header[0:7] = b"PMTiles"
    header[7] = 3  # version
    struct.pack_into("<Q", header, 8, root_off)
    struct.pack_into("<Q", header, 16, len(directory))
    struct.pack_into("<Q", header, 24, meta_off)
    struct.pack_into("<Q", header, 32, len(metadata))
    struct.pack_into("<Q", header, 40, 0)  # leaf dir offset (none)
    struct.pack_into("<Q", header, 48, 0)  # leaf dir length
    struct.pack_into("<Q", header, 56, data_off)
    struct.pack_into("<Q", header, 64, len(tile_data))
    struct.pack_into("<Q", header, 72, len(entries))  # addressed tiles
    struct.pack_into("<Q", header, 80, len(entries))  # tile entries
    struct.pack_into("<Q", header, 88, len(entries))  # tile contents (all unique)
    header[96] = 1  # clustered
    header[97] = 1  # internal compression: none
    header[98] = 1  # tile compression: none
    header[99] = 2  # tile type: PNG
    header[100] = MIN_Z
    header[101] = MAX_Z
    struct.pack_into("<i", header, 102, e7(west))
    struct.pack_into("<i", header, 106, e7(south))
    struct.pack_into("<i", header, 110, e7(east))
    struct.pack_into("<i", header, 114, e7(north))
    header[118] = 12  # center zoom
    struct.pack_into("<i", header, 119, e7(center_lng))
    struct.pack_into("<i", header, 123, e7(center_lat))

    OUT.write_bytes(bytes(header) + directory + metadata + tile_data)
    print(
        f"wrote {OUT.relative_to(ROOT)}: {len(entries)} tiles z{MIN_Z}-{MAX_Z}, "
        f"{OUT.stat().st_size} bytes"
    )


if __name__ == "__main__":
    main()
