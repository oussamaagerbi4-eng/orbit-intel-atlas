import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { MapBaseLayer } from './dataStore';

/**
 * Genuine offline map tile store in a dedicated IndexedDB database (`tiu-offline-tiles`).
 * Kept separate from `tiu-db` so existing user files/data are untouched and JSON backups stay fast.
 *
 * Region architecture is generic (`OfflineRegionPack`): Tunisia packs are shipped first,
 * and additional geographic regions can be added without changing storage or map code.
 */

export interface OfflineRegionPack {
  id: string;
  countryCode: string;
  nameAr: string;
  nameFr: string;
  descAr: string;
  descFr: string;
  bounds: [[number, number], [number, number]]; // [[south, west], [north, east]]
  minZoom: number;
  maxZoom: number;
  layer: 'standard';
}

export interface DownloadedPackMeta {
  packId: string;
  layer: MapBaseLayer;
  tileCount: number;
  sizeBytes: number;
  downloadedAt: number;
  minZoom: number;
  maxZoom: number;
}

interface TileRecord {
  key: string; // `${layer}/${z}/${x}/${y}`
  packId: string;
  layer: MapBaseLayer;
  z: number;
  x: number;
  y: number;
  blob: Blob;
  size: number;
  storedAt: number;
}

interface OfflineTileDB extends DBSchema {
  tiles: {
    key: string;
    value: TileRecord;
    indexes: { 'by-pack': string };
  };
  packs: {
    key: string;
    value: DownloadedPackMeta;
  };
}

const TILE_DB_NAME = 'tiu-offline-tiles';
const TILE_DB_VERSION = 1;

let tileDbPromise: Promise<IDBPDatabase<OfflineTileDB>> | null = null;

function getTileDB(): Promise<IDBPDatabase<OfflineTileDB>> {
  if (!tileDbPromise) {
    tileDbPromise = openDB<OfflineTileDB>(TILE_DB_NAME, TILE_DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('tiles')) {
          const store = db.createObjectStore('tiles', { keyPath: 'key' });
          store.createIndex('by-pack', 'packId');
        }
        if (!db.objectStoreNames.contains('packs')) {
          db.createObjectStore('packs', { keyPath: 'packId' });
        }
      },
    });
  }
  return tileDbPromise;
}

/** Standard OpenStreetMap tile URL template (respects © OpenStreetMap contributors attribution). */
export const OFFLINE_STANDARD_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

/**
 * Tunisia offline packs — sized responsibly for browser/Android IndexedDB storage and
 * respectful OpenStreetMap tile usage.
 */
export const OFFLINE_REGION_PACKS: OfflineRegionPack[] = [
  {
    id: 'tn-overview',
    countryCode: 'TN',
    nameAr: 'تونس — التغطية الوطنية الشاملة',
    nameFr: 'Tunisie — Couverture nationale',
    descAr: 'كامل تراب الجمهورية التونسية (تكبير Z6–Z9)',
    descFr: 'Ensemble du territoire tunisien (zoom Z6–Z9)',
    bounds: [[30.23, 7.52], [37.55, 11.6]],
    minZoom: 6,
    maxZoom: 9,
    layer: 'standard',
  },
  {
    id: 'tn-grand-tunis',
    countryCode: 'TN',
    nameAr: 'تونس الكبرى (تونس، أريانة، بن عروس، منوبة)',
    nameFr: 'Grand Tunis (Tunis, Ariana, Ben Arous, Manouba)',
    descAr: 'تفاصيل الشوارع والمعالم (تكبير Z10–Z13)',
    descFr: 'Détails routiers et urbains (zoom Z10–Z13)',
    bounds: [[36.66, 9.98], [36.96, 10.38]],
    minZoom: 10,
    maxZoom: 13,
    layer: 'standard',
  },
  {
    id: 'tn-north',
    countryCode: 'TN',
    nameAr: 'الشمال والوطن القبلي (بنزرت، نابل، باجة، جندوبة)',
    nameFr: 'Nord & Cap Bon (Bizerte, Nabeul, Béja, Jendouba)',
    descAr: 'الشمال الساحلي والوطن القبلي (تكبير Z10–Z11)',
    descFr: 'Nord côtier et Cap Bon (zoom Z10–Z11)',
    bounds: [[36.25, 8.6], [37.38, 11.15]],
    minZoom: 10,
    maxZoom: 11,
    layer: 'standard',
  },
  {
    id: 'tn-sahel-sfax',
    countryCode: 'TN',
    nameAr: 'الساحل وصفاقس والقيروان',
    nameFr: 'Sahel, Sfax & Kairouan',
    descAr: 'سوسة، المنستير، المهدية، صفاقس، القيروان (Z10–Z11)',
    descFr: 'Sousse, Monastir, Mahdia, Sfax, Kairouan (Z10–Z11)',
    bounds: [[34.55, 9.9], [36.1, 11.25]],
    minZoom: 10,
    maxZoom: 11,
    layer: 'standard',
  },
  {
    id: 'tn-south',
    countryCode: 'TN',
    nameAr: 'الجنوب التونسي (قابس، جربة، مدنين، توزر، تطاوين)',
    nameFr: 'Sud tunisien (Gabès, Djerba, Médenine, Tozeur, Tataouine)',
    descAr: 'تغطية الجنوب والواحات والحدود (Z10)',
    descFr: 'Couverture du Sud, oasis et frontières (Z10)',
    bounds: [[32.1, 7.6], [34.5, 11.55]],
    minZoom: 10,
    maxZoom: 10,
    layer: 'standard',
  },
];

export function tileKey(layer: MapBaseLayer, z: number, x: number, y: number): string {
  return `${layer}/${z}/${x}/${y}`;
}

/** Standard Web Mercator (Slippy Map) coordinate -> tile x/y conversion. */
export function latLngToTile(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const n = Math.pow(2, zoom);
  const x = Math.floor(((lng + 180) / 360) * n);
  const latRad = (lat * Math.PI) / 180;
  const y = Math.floor(
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n
  );
  return {
    x: Math.max(0, Math.min(n - 1, x)),
    y: Math.max(0, Math.min(n - 1, y)),
  };
}

/** Enumerates all {z, x, y} tiles intersecting a geographic bounding box across zoom levels. */
export function tilesForBounds(
  bounds: [[number, number], [number, number]],
  minZoom: number,
  maxZoom: number
): Array<{ z: number; x: number; y: number }> {
  const [[south, west], [north, east]] = bounds;
  const tiles: Array<{ z: number; x: number; y: number }> = [];
  for (let z = minZoom; z <= maxZoom; z++) {
    const nw = latLngToTile(north, west, z);
    const se = latLngToTile(south, east, z);
    for (let x = nw.x; x <= se.x; x++) {
      for (let y = nw.y; y <= se.y; y++) {
        tiles.push({ z, x, y });
      }
    }
  }
  return tiles;
}

export function estimatePackTileCount(pack: OfflineRegionPack): number {
  return tilesForBounds(pack.bounds, pack.minZoom, pack.maxZoom).length;
}

export async function getCachedTileBlob(
  layer: MapBaseLayer,
  z: number,
  x: number,
  y: number
): Promise<Blob | null> {
  try {
    const db = await getTileDB();
    const rec = await db.get('tiles', tileKey(layer, z, x, y));
    return rec ? rec.blob : null;
  } catch {
    return null;
  }
}

export async function listDownloadedPacks(): Promise<DownloadedPackMeta[]> {
  try {
    const db = await getTileDB();
    return await db.getAll('packs');
  } catch {
    return [];
  }
}

export async function getOfflineTileStats(): Promise<{ totalTiles: number; totalBytes: number; packs: DownloadedPackMeta[] }> {
  const packs = await listDownloadedPacks();
  let totalTiles = 0;
  let totalBytes = 0;
  for (const p of packs) {
    totalTiles += p.tileCount;
    totalBytes += p.sizeBytes;
  }
  return { totalTiles, totalBytes, packs };
}

export async function deleteOfflinePack(packId: string): Promise<void> {
  const db = await getTileDB();
  const tx = db.transaction(['tiles', 'packs'], 'readwrite');
  const idx = tx.objectStore('tiles').index('by-pack');
  let cursor = await idx.openCursor(IDBKeyRange.only(packId));
  while (cursor) {
    await cursor.delete();
    cursor = await cursor.continue();
  }
  await tx.objectStore('packs').delete(packId);
  await tx.done;
}

export interface PackDownloadProgress {
  completed: number;
  total: number;
  failed: number;
  bytes: number;
}

/**
 * Downloads real OpenStreetMap Standard tiles for a region pack and stores them in IndexedDB.
 * Respects OSM tile servers via polite concurrency (2 parallel requests).
 */
export async function downloadOfflinePack(
  pack: OfflineRegionPack,
  onProgress?: (p: PackDownloadProgress) => void,
  signal?: AbortSignal
): Promise<{ ok: boolean; saved: number; failed: number; bytes: number; aborted: boolean }> {
  const list = tilesForBounds(pack.bounds, pack.minZoom, pack.maxZoom);
  const db = await getTileDB();
  let completed = 0;
  let saved = 0;
  let failed = 0;
  let bytes = 0;
  let cursorIdx = 0;

  const worker = async () => {
    while (cursorIdx < list.length) {
      if (signal?.aborted) return;
      const tile = list[cursorIdx++];
      if (!tile) return;
      const url = OFFLINE_STANDARD_TILE_URL.replace('{z}', String(tile.z))
        .replace('{x}', String(tile.x))
        .replace('{y}', String(tile.y));
      try {
        const fetchInit: RequestInit = signal ? { signal } : {};
        const res = await fetch(url, fetchInit);
        if (!res.ok) {
          failed += 1;
        } else {
          const blob = await res.blob();
          const size = blob.size;
          await db.put('tiles', {
            key: tileKey(pack.layer, tile.z, tile.x, tile.y),
            packId: pack.id,
            layer: pack.layer,
            z: tile.z,
            x: tile.x,
            y: tile.y,
            blob,
            size,
            storedAt: Date.now(),
          });
          saved += 1;
          bytes += size;
        }
      } catch {
        if (signal?.aborted) return;
        failed += 1;
      }
      completed += 1;
      onProgress?.({ completed, total: list.length, failed, bytes });
    }
  };

  await Promise.all([worker(), worker()]);

  if (signal?.aborted) {
    return { ok: false, saved, failed, bytes, aborted: true };
  }

  if (saved > 0) {
    await db.put('packs', {
      packId: pack.id,
      layer: pack.layer,
      tileCount: saved,
      sizeBytes: bytes,
      downloadedAt: Date.now(),
      minZoom: pack.minZoom,
      maxZoom: pack.maxZoom,
    });
  }

  return { ok: saved > 0, saved, failed, bytes, aborted: false };
}

export function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}