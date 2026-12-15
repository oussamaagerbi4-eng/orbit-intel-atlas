import { PMTiles, Protocol, type Source } from "pmtiles";
import type { Map as MapLibreMap } from "maplibre-gl";

/**
 * PMTiles spike plumbing (isolated, not wired into production layers yet):
 * a Blob/File-backed reader for web+Electron, a Capacitor Filesystem
 * range-read source for Android, and MapLibre protocol registration.
 * Remote imagery is never fetched — the spike fixture is synthetic tiles.
 */

export const SPIKE_PMtiles_KEY = "tunis-spike";
export const SPIKE_TILE_URL = `pmtiles://${SPIKE_PMtiles_KEY}/{z}/{x}/{y}`;

async function blobSliceArrayBuffer(
  blob: Blob,
  offset: number,
  length: number,
): Promise<ArrayBuffer> {
  const slice = blob.slice(offset, offset + length);
  if (typeof slice.arrayBuffer === "function") return slice.arrayBuffer();
  // Older jsdom-style Blobs lack arrayBuffer(); FileReader covers them.
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(slice);
  });
}

/** PMTiles over a web Blob/File via byte-range slices (no full-file reads). */
export function createBlobPMTiles(blob: Blob, key: string = SPIKE_PMtiles_KEY): PMTiles {
  const source: Source = {
    getKey: () => key,
    getBytes: async (offset, length) => ({
      data: await blobSliceArrayBuffer(blob, offset, length),
    }),
  };
  return new PMTiles(source);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/**
 * PMTiles over a Capacitor app-data file using the Filesystem plugin's
 * native range reads (offset/length, Android + iOS). Falls back gracefully
 * if the platform returns a whole-file Blob instead of partial data.
 */
export function createCapacitorFilePMTiles(path: string): PMTiles {
  const source: Source = {
    getKey: () => `capacitor:${path}`,
    async getBytes(offset, length, signal) {
      signal?.throwIfAborted();
      const { Filesystem, Directory } = await import("@capacitor/filesystem");
      const res = await Filesystem.readFile({
        path,
        directory: Directory.Data,
        offset,
        length,
      });
      signal?.throwIfAborted();
      if (typeof res.data === "string") {
        return { data: base64ToBytes(res.data).buffer as ArrayBuffer };
      }
      return { data: await res.data.arrayBuffer() };
    },
  };
  return new PMTiles(source);
}

/** Registers the pmtiles:// protocol on a MapLibre instance namespace. */
export function registerSpikeProtocol(
  maplibregl: typeof import("maplibre-gl"),
  pmtiles: PMTiles,
): () => void {
  const protocol = new Protocol();
  protocol.add(pmtiles);
  maplibregl.addProtocol("pmtiles", protocol.tile);
  return () => {
    maplibregl.removeProtocol("pmtiles");
  };
}

export interface SpikeTileCoord {
  z: number;
  x: number;
  y: number;
}

export interface SpikeBenchResult {
  coldMs: number;
  warmMs: number;
  tileBytes: number;
  aborted: boolean;
}

/**
 * Times cold (first-touch) and warm reads of the given tiles. Every read
 * passes an AbortSignal: the pmtiles cache requires one to return data in
 * current versions (undefined signals resolve to `undefined`).
 */
export async function benchPMTiles(
  pmtiles: PMTiles,
  tiles: SpikeTileCoord[],
): Promise<SpikeBenchResult> {
  const signal = () => new AbortController().signal;
  const t0 = performance.now();
  let tileBytes = 0;
  for (const t of tiles) {
    const res = await pmtiles.getZxy(t.z, t.x, t.y, signal());
    tileBytes += res?.data.byteLength ?? 0;
  }
  const coldMs = performance.now() - t0;
  const t1 = performance.now();
  for (const t of tiles) {
    await pmtiles.getZxy(t.z, t.x, t.y, signal());
  }
  const warmMs = performance.now() - t1;

  let aborted = false;
  try {
    const ac = new AbortController();
    ac.abort();
    await pmtiles.getZxy(tiles[0]!.z, tiles[0]!.x, tiles[0]!.y, ac.signal);
  } catch {
    aborted = true;
  }
  return {
    coldMs: Math.round(coldMs * 10) / 10,
    warmMs: Math.round(warmMs * 10) / 10,
    tileBytes,
    aborted,
  };
}

export type { MapLibreMap };
