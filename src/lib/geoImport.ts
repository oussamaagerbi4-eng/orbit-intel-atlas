import {
  uid,
  type GeoPolygon,
  type GeoRoute,
  type MapBookmark,
} from './dataStore';

/**
 * Converts user-provided GeoJSON (RFC 7946) into TIU's existing geo types.
 * Points become bookmarks, lines become routes, polygon outer rings become
 * zones. Anything unrecognized or out of range is skipped, never guessed.
 * Coordinates are validated as WGS84 [lng, lat] with finite in-range values.
 */

export interface GeoJsonImport {
  markers: MapBookmark[];
  routes: GeoRoute[];
  polygons: GeoPolygon[];
}

type LngLat = [number, number];

function cleanPair(pair: unknown): LngLat | null {
  if (!Array.isArray(pair) || pair.length < 2) return null;
  const lng = Number(pair[0]);
  const lat = Number(pair[1]);
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
  if (lng < -180 || lng > 180 || lat < -90 || lat > 90) return null;
  return [lng, lat];
}

function cleanLine(coords: unknown): LngLat[] {
  if (!Array.isArray(coords)) return [];
  const out: LngLat[] = [];
  for (const c of coords) {
    const p = cleanPair(c);
    if (!p) continue;
    const prev = out[out.length - 1];
    if (prev && Math.abs(prev[0] - p[0]) < 1e-9 && Math.abs(prev[1] - p[1]) < 1e-9) continue;
    out.push(p);
  }
  return out;
}

function ringToPoints(ring: unknown): Array<[number, number]> {
  const line = cleanLine(ring);
  // Drop the closing duplicate of the first point.
  if (line.length > 1) {
    const first = line[0]!;
    const last = line[line.length - 1]!;
    if (Math.abs(first[0] - last[0]) < 1e-9 && Math.abs(first[1] - last[1]) < 1e-9) line.pop();
  }
  return line.map((p): [number, number] => [p[1], p[0]]);
}

function propString(props: Record<string, unknown> | null, ...keys: string[]): string {
  if (!props) return '';
  for (const k of keys) {
    const v = props[k];
    if (typeof v === 'string' && v.trim()) return v;
  }
  return '';
}

export function parseGeoJson(input: unknown): GeoJsonImport | null {
  if (!input || typeof input !== 'object') return null;
  const root = input as { type?: unknown; features?: unknown; geometry?: unknown };
  let features: unknown[] = [];
  if (root.type === 'FeatureCollection' && Array.isArray(root.features)) {
    features = root.features;
  } else if (root.type === 'Feature') {
    features = [root];
  } else if (root.type && root.geometry === undefined && typeof root.type === 'string') {
    // A bare geometry object.
    features = [{ type: 'Feature', properties: {}, geometry: root }];
  } else {
    return null;
  }

  const now = Date.now();
  const markers: MapBookmark[] = [];
  const routes: GeoRoute[] = [];
  const polygons: GeoPolygon[] = [];

  const addMarker = (ll: LngLat, name: string, description: string) => {
    markers.push({
      id: uid('bm'),
      name: name || `GeoJSON ${markers.length + 1}`,
      lat: ll[1],
      lng: ll[0],
      zoom: 12,
      note: description,
      createdAt: now,
      updatedAt: now,
      category: 'general',
      icon: 'pin',
      color: '#22d3ee',
    });
  };
  const addRoute = (line: LngLat[], name: string, description: string) => {
    if (line.length < 2) return;
    routes.push({
      id: uid('rt'),
      name: name || `GeoJSON ${routes.length + 1}`,
      description,
      category: 'general',
      color: '#22d3ee',
      style: 'solid',
      points: line.map((p): [number, number] => [p[1], p[0]]),
      createdAt: now,
      updatedAt: now,
    });
  };
  const addPolygon = (ring: unknown, name: string, description: string) => {
    const pts = ringToPoints(ring);
    if (pts.length < 3) return;
    polygons.push({
      id: uid('pg'),
      name: name || `GeoJSON ${polygons.length + 1}`,
      description,
      category: 'general',
      color: '#3b82f6',
      points: pts,
      createdAt: now,
      updatedAt: now,
    });
  };

  for (const f of features) {
    if (!f || typeof f !== 'object') continue;
    const feature = f as { geometry?: { type?: unknown; coordinates?: unknown } | null; properties?: Record<string, unknown> | null };
    const geom = feature.geometry;
    if (!geom || typeof geom.type !== 'string') continue;
    const name = propString(feature.properties ?? null, 'name', 'title', 'label');
    const description = propString(feature.properties ?? null, 'description', 'desc', 'note');
    switch (geom.type) {
      case 'Point': {
        const p = cleanPair(geom.coordinates);
        if (p) addMarker(p, name, description);
        break;
      }
      case 'MultiPoint': {
        if (Array.isArray(geom.coordinates))
          for (const c of geom.coordinates) {
            const p = cleanPair(c);
            if (p) addMarker(p, name, description);
          }
        break;
      }
      case 'LineString':
        addRoute(cleanLine(geom.coordinates), name, description);
        break;
      case 'MultiLineString':
        if (Array.isArray(geom.coordinates))
          for (const line of geom.coordinates) addRoute(cleanLine(line), name, description);
        break;
      case 'Polygon':
        if (Array.isArray(geom.coordinates)) addPolygon(geom.coordinates[0], name, description);
        break;
      case 'MultiPolygon':
        if (Array.isArray(geom.coordinates))
          for (const poly of geom.coordinates)
            if (Array.isArray(poly)) addPolygon(poly[0], name, description);
        break;
      default:
        break;
    }
  }

  return { markers, routes, polygons };
}

/**
 * MBTiles / PMTiles assessment gate.
 *
 * Neither format can be served by the current MapLibre setup as-is:
 * PMTiles needs the `pmtiles` protocol library plus a range reader for
 * local files, and MBTiles needs a SQLite engine in the browser — both are
 * heavyweight for Android storage today. This validator is the safe first
 * step: it proves a user file is structurally what it claims to be (and
 * within a sane size budget) so a future implementation can accept it
 * without ever presenting an invalid archive as supported.
 */
export const MAX_TILE_ARCHIVE_BYTES = 256 * 1024 * 1024;

export type TileArchiveValidation =
  | { ok: true; format: "pmtiles" | "mbtiles"; size: number }
  | { ok: false; reason: "empty" | "too-large" | "unsupported-format" | "bad-header" };

export function validateTileArchive(
  file: { name: string; size: number },
  header: ArrayBuffer,
): TileArchiveValidation {
  const lower = file.name.toLowerCase();
  const format = lower.endsWith(".pmtiles")
    ? ("pmtiles" as const)
    : lower.endsWith(".mbtiles")
      ? ("mbtiles" as const)
      : null;
  if (!format) return { ok: false, reason: "unsupported-format" };
  if (file.size === 0) return { ok: false, reason: "empty" };
  if (file.size > MAX_TILE_ARCHIVE_BYTES) return { ok: false, reason: "too-large" };
  const bytes = new Uint8Array(header);
  const text = (from: number, to: number) =>
    Array.from(bytes.slice(from, to), (b) => String.fromCharCode(b)).join("");
  const headerOk =
    format === "pmtiles" ? text(0, 7) === "PMTiles" : text(0, 16) === "SQLite format 3\0";
  if (!headerOk) return { ok: false, reason: "bad-header" };
  return { ok: true, format, size: file.size };
}
