import { TERRARIUM_URL } from './elevation';
import {
  OFFLINE_STANDARD_TILE_URL,
  cacheTileBlob,
  getCachedTileBlob,
  type OfflineTileLayer,
} from './offlineTiles';

/**
 * MapLibre custom tile protocol (`tiu-tile://{layer}/{z}/{x}/{y}`) backing
 * Geo3D's standard and DEM sources:
 * - cache hit  → served from the persistent offline tile store (works offline,
 *   including downloaded Tunisia packs and previously viewed tiles)
 * - cache miss → fetched from the online tile service and cached for later
 * - offline + miss → transparent tile for raster layers; an error for DEM
 *   tiles (a blank DEM would decode to extreme elevations and spike terrain)
 *
 * Online services remain the fallback, never a silent assumption: tiles are
 * only “offline” when they are actually in the local store.
 */

export const OFFLINE_PROTOCOL = 'tiu-tile';

/** Upper bound for one remote tile fetch; a stalled request must error out
 * instead of hanging MapLibre's tile loading (and its "load" readiness). */
export const OFFLINE_TILE_FETCH_TIMEOUT_MS = 12_000;

async function fetchTileBlob(
  fetchFn: typeof fetch,
  remoteUrl: string,
  timeoutMs: number,
): Promise<Blob> {
  let controller: AbortController | null = null;
  try {
    controller = new AbortController();
  } catch {
    controller = null; // Very old runtime: fall back to an unbounded fetch.
  }
  const timer =
    controller && timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = controller ? await fetchFn(remoteUrl, { signal: controller.signal }) : await fetchFn(remoteUrl);
    if (!res.ok) throw new Error(`tile fetch failed: ${res.status}`);
    return await res.blob();
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

const REMOTE_TEMPLATES: Record<OfflineTileLayer, string> = {
  standard: OFFLINE_STANDARD_TILE_URL,
  aerial: '',
  terrain: '',
  dem: TERRARIUM_URL,
};

// 1×1 transparent PNG returned for raster tiles that are unavailable offline.
const TRANSPARENT_PNG = (() => {
  const bin = atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=',
  );
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
})();

export function offlineTileUrl(layer: OfflineTileLayer, z: number, x: number, y: number): string {
  return `${OFFLINE_PROTOCOL}://${layer}/${z}/${x}/${y}`;
}

/** MapLibre tile URL template for a layer, e.g. `tiu-tile://standard/{z}/{x}/{y}`. */
export function offlineTileTemplate(layer: OfflineTileLayer): string {
  return `${OFFLINE_PROTOCOL}://${layer}/{z}/{x}/{y}`;
}

function parseTileUrl(url: string): { layer: OfflineTileLayer; z: number; x: number; y: number } | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const layer = parsed.hostname as OfflineTileLayer;
  if (layer !== 'standard' && layer !== 'dem') return null;
  const parts = parsed.pathname.split('/').filter(Boolean).map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isInteger(n))) return null;
  const [z, x, y] = parts as [number, number, number];
  if (z < 0 || z > 22 || x < 0 || y < 0 || x >= 2 ** z || y >= 2 ** z) return null;
  return { layer, z, x, y };
}

export async function handleOfflineTileRequest(
  url: string,
  fetchFn: typeof fetch = fetch,
  timeoutMs: number = OFFLINE_TILE_FETCH_TIMEOUT_MS,
): Promise<Response> {
  const tile = parseTileUrl(url);
  if (!tile) return new Response(null, { status: 404 });
  const { layer, z, x, y } = tile;

  const cached = await getCachedTileBlob(layer, z, x, y).catch(() => null);
  if (cached) {
    if (layer === 'dem') notifyDemLoad(true);
    return new Response(cached, {
      headers: { 'Content-Type': cached.type || 'image/png' },
    });
  }

  try {
    const remote = REMOTE_TEMPLATES[layer]
      .replace('{z}', String(z))
      .replace('{x}', String(x))
      .replace('{y}', String(y));
    const blob = await fetchTileBlob(fetchFn, remote, timeoutMs);
    // Best-effort runtime caching: failures must never break map display.
    await cacheTileBlob(layer, z, x, y, blob).catch(() => undefined);
    if (layer === 'dem') notifyDemLoad(true);
    return new Response(blob, {
      headers: { 'Content-Type': blob.type || 'image/png' },
    });
  } catch {
    if (layer === 'dem') {
      notifyDemLoad(false);
      return new Response(null, { status: 404 });
    }
    return new Response(TRANSPARENT_PNG, { headers: { 'Content-Type': 'image/png' } });
  }
}

/**
 * DEM load-outcome reporting for diagnostics. MapLibre suppresses tile
 * error events for 404s (exactly what the offline DEM fallback returns),
 * so failures are reported here, at the point they actually happen.
 * The listener receives one call per DEM tile outcome (true = served).
 */
let demStatusListener: ((ok: boolean) => void) | null = null;

export function onDemLoadStatus(cb: ((ok: boolean) => void) | null): void {
  demStatusListener = cb;
}

function notifyDemLoad(ok: boolean): void {
  try {
    demStatusListener?.(ok);
  } catch {
    /* diagnostics must never break tile serving */
  }
}

let registered = false;

export function registerOfflineTileProtocol(
  addProtocol: (name: string, fn: (params: { url: string }) => Promise<Response>) => void,
): void {
  if (registered) return;
  registered = true;
  addProtocol(OFFLINE_PROTOCOL, ({ url }) => handleOfflineTileRequest(url));
}

let rtlPluginRequested = false;

/**
 * Registers MapLibre's RTL text plugin (Arabic/Hebrew shaping and bidi) at
 * most once per page session. MapLibre's plugin registry is a global
 * singleton that throws on repeat registration, so this guard makes calls
 * safe across Geo3D remounts, map recreation, and StrictMode double
 * effects; an already-loaded plugin (non-"unavailable" status) is also
 * left untouched. Any failure is swallowed: labels fall back to unshaped
 * rendering and the map still initializes.
 */
export function ensureRTLTextPlugin(
  setRTLTextPlugin: (url: string, lazy: boolean) => Promise<void> | void,
  pluginUrl: string,
  getStatus?: () => string,
): void {
  if (rtlPluginRequested) return;
  try {
    if (getStatus && getStatus() !== 'unavailable') return;
  } catch {
    return;
  }
  rtlPluginRequested = true;
  try {
    void Promise.resolve(setRTLTextPlugin(pluginUrl, true)).catch(() => undefined);
  } catch {
    /* Map must still initialize without RTL shaping. */
  }
}
