/**
 * Elevation sampling from open Terrarium DEM tiles (AWS Terrain Tiles).
 * Independent from the camera, so a profile works even when the 3D terrain has not loaded.
 */
import { haversineDistance } from "@/lib/geo";
import { cacheTileBlob, getCachedTileBlob } from "@/lib/offlineTiles";

export const TERRARIUM_URL =
  "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";
const SAMPLE_ZOOM = 11;
const TILE_SIZE = 256;

/** Terrarium encoding: meters = (R * 256 + G + B / 256) - 32768. */
export function decodeTerrarium(r: number, g: number, b: number): number {
  return r * 256 + g + b / 256 - 32768;
}

export function lngLatToTilePixel(lat: number, lng: number, zoom: number) {
  const n = 2 ** zoom;
  const latRad = (lat * Math.PI) / 180;
  const xf = ((lng + 180) / 360) * n;
  const yf = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  const tx = Math.floor(xf);
  const ty = Math.floor(yf);
  return {
    tx,
    ty,
    px: Math.min(TILE_SIZE - 1, Math.floor((xf - tx) * TILE_SIZE)),
    py: Math.min(TILE_SIZE - 1, Math.floor((yf - ty) * TILE_SIZE)),
  };
}

const tileCache = new Map<string, Promise<Uint8ClampedArray | null>>();

function decodeImage(img: HTMLImageElement): Uint8ClampedArray | null {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = TILE_SIZE;
    canvas.height = TILE_SIZE;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0);
    return ctx.getImageData(0, 0, TILE_SIZE, TILE_SIZE).data;
  } catch {
    return null;
  }
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function loadTile(z: number, x: number, y: number): Promise<Uint8ClampedArray | null> {
  const key = `${z}/${x}/${y}`;
  const hit = tileCache.get(key);
  if (hit) return hit;
  const remote = TERRARIUM_URL.replace("{z}", String(z))
    .replace("{x}", String(x))
    .replace("{y}", String(y));
  const p = (async (): Promise<Uint8ClampedArray | null> => {
    // Offline path: DEM tiles fetched before (profiles, 3D terrain via the
    // tiu-tile protocol) are persisted in the offline tile store.
    const cached = await getCachedTileBlob("dem", z, x, y).catch(() => null);
    if (cached) {
      const url = URL.createObjectURL(cached);
      try {
        const img = await loadImage(url);
        if (img) return decodeImage(img);
      } finally {
        URL.revokeObjectURL(url);
      }
    }
    const img = await loadImage(remote);
    if (!img) return null;
    // Persist a copy for offline reuse (best-effort, never blocks the profile).
    void fetch(remote)
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => (b ? cacheTileBlob("dem", z, x, y, b) : undefined))
      .catch(() => undefined);
    return decodeImage(img);
  })();
  tileCache.set(key, p);
  // Bound the in-memory promise cache so long sessions can't grow it forever
  // (persistent copies live in the offline tile store).
  while (tileCache.size > 200) {
    const oldest = tileCache.keys().next().value;
    if (oldest === undefined) break;
    tileCache.delete(oldest);
  }
  return p;
}

/** Elevation in meters at [lat, lng], or null when the tile is unavailable (offline). */
export async function elevationAt(lat: number, lng: number): Promise<number | null> {
  const { tx, ty, px, py } = lngLatToTilePixel(lat, lng, SAMPLE_ZOOM);
  const data = await loadTile(SAMPLE_ZOOM, tx, ty);
  if (!data) return null;
  const i = (py * TILE_SIZE + px) * 4;
  return decodeTerrarium(data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0);
}

export interface ProfileSample {
  /** Distance from the start in meters. */
  dist: number;
  lat: number;
  lng: number;
  /** Meters above sea level, null when unknown. */
  ele: number | null;
}

/** Evenly spaced points (by distance) along a [lat, lng] polyline. */
export function samplePolyline(
  points: Array<[number, number]>,
  count = 80,
): Array<{ dist: number; lat: number; lng: number }> {
  if (points.length < 2) return [];
  const segLen: number[] = [];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const d = haversineDistance(points[i - 1]!, points[i]!);
    segLen.push(d);
    total += d;
  }
  if (total === 0) return [];
  const out: Array<{ dist: number; lat: number; lng: number }> = [];
  for (let s = 0; s < count; s++) {
    const target = (total * s) / (count - 1);
    let acc = 0;
    let i = 0;
    while (i < segLen.length - 1 && acc + segLen[i]! < target) {
      acc += segLen[i]!;
      i++;
    }
    const a = points[i]!;
    const b = points[i + 1]!;
    const f = segLen[i]! === 0 ? 0 : Math.min(1, Math.max(0, (target - acc) / segLen[i]!));
    out.push({ dist: target, lat: a[0] + (b[0] - a[0]) * f, lng: a[1] + (b[1] - a[1]) * f });
  }
  return out;
}

export async function elevationProfile(
  points: Array<[number, number]>,
  count = 80,
): Promise<ProfileSample[]> {
  const samples = samplePolyline(points, count);
  return Promise.all(samples.map(async (s) => ({ ...s, ele: await elevationAt(s.lat, s.lng) })));
}

export interface ProfileStats {
  min: number;
  max: number;
  gain: number;
  loss: number;
  length: number;
}

export function profileStats(samples: ProfileSample[]): ProfileStats | null {
  const known = samples.filter((s): s is ProfileSample & { ele: number } => s.ele !== null);
  if (known.length < 2) return null;
  let min = Infinity;
  let max = -Infinity;
  let gain = 0;
  let loss = 0;
  for (let i = 0; i < known.length; i++) {
    const e = known[i]!.ele;
    min = Math.min(min, e);
    max = Math.max(max, e);
    if (i > 0) {
      const d = e - known[i - 1]!.ele;
      // Ignore sub-2 m jitter so DEM noise does not inflate the totals.
      if (d > 2) gain += d;
      else if (d < -2) loss -= d;
    }
  }
  return { min, max, gain, loss, length: samples[samples.length - 1]!.dist };
}
