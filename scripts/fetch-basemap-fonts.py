#!/usr/bin/env python3
"""Download the Protomaps basemap glyphs + sprite into public/ for offline use.

The app renders imported region PMTiles (see src/lib/offlineRegions.ts) with
MapLibre GL. MapLibre needs PBF glyph files per fontstack/range and a sprite
sheet; both are hosted by Protomaps at basemaps-assets. This script bundles
the ranges Tunisia/Arabic labelling needs under the same relative paths the
style uses at runtime:

  public/fonts/glyphs/{fontstack}/{range}.pbf
  public/sprites/v4/light{,@2x}.{json,png}

Source: https://protomaps.github.io/basemaps-assets/ (Protomaps basemap
assets, ODbL/OpenStreetMap attribution retained in the app UI).
Re-run after bumping @protomaps/basemaps if its fontstacks ever change.
"""

import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BASE = "https://protomaps.github.io/basemaps-assets"

FONTSTACKS = ["Noto Sans Regular", "Noto Sans Medium", "Noto Sans Italic"]
# 256-codepoint blocks: ASCII, Latin-1 supplement, Latin Extended-A/B,
# combining marks + Greek, Cyrillic, Hebrew, Arabic, Arabic Supplement,
# General Punctuation.
RANGE_STARTS = [0, 256, 512, 768, 1024, 1280, 1536, 1792, 8192]

SPRITES = ["light.json", "light.png", "light@2x.json", "light@2x.png"]


def fetch(url: str, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists() and dest.stat().st_size > 0:
        print(f"skip {dest.relative_to(ROOT)} ({dest.stat().st_size} B)")
        return
    req = urllib.request.Request(url, headers={"User-Agent": "TIU-basemap-assets/1.0"})
    with urllib.request.urlopen(req, timeout=60) as res:
        data = res.read()
    if not data:
        raise RuntimeError(f"empty response for {url}")
    dest.write_bytes(data)
    print(f"get  {dest.relative_to(ROOT)} ({len(data)} B)")


def main() -> int:
    for stack in FONTSTACKS:
        for start in RANGE_STARTS:
            rng = f"{start}-{start + 255}.pbf"
            url = f"{BASE}/fonts/{urllib.request.quote(stack)}/{rng}"
            dest = ROOT / "public" / "fonts" / "glyphs" / stack / rng
            try:
                fetch(url, dest)
            except urllib.error.HTTPError as e:
                print(f"WARN missing {url} ({e.code})", file=sys.stderr)
    for name in SPRITES:
        fetch(f"{BASE}/sprites/v4/{name}", ROOT / "public" / "sprites" / "v4" / name)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
