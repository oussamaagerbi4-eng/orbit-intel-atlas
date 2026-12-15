import type { AreaUnitPreference, DistanceUnitPreference, GeoCategory, MarkerIconId } from './dataStore';
import type { Lang } from './i18n';

/** Tunisia's extent as [[south, west], [north, east]]; the map opens fitted to it. */
export const TUNISIA_BOUNDS: [[number, number], [number, number]] = [
  [30.23, 7.52],
  [37.55, 11.6],
];

export const TUNISIA_CENTER: [number, number] = [33.89, 9.56];

export type MapDirection = 'rtl' | 'ltr';

/**
 * Leaflet places its own controls by physical corner, so they must follow the reading
 * direction: zoom sits at the top-start corner and the attribution at the bottom-end one,
 * leaving top-end for the layer switcher and bottom-start for the route buttons.
 */
export function controlCorners(dir: MapDirection): {
  zoom: 'topleft' | 'topright';
  attribution: 'bottomleft' | 'bottomright';
} {
  return dir === 'rtl'
    ? { zoom: 'topright', attribution: 'bottomleft' }
    : { zoom: 'topleft', attribution: 'bottomright' };
}

// ---------------------------------------------------------------------------
// Coordinate parsing, validation & formatting (DD, DDM, DMS)
// ---------------------------------------------------------------------------

export type CoordinateParseResult =
  | { ok: true; lat: number; lng: number; format: 'dd' | 'dms' }
  | { ok: false; reason: 'not_coords' | 'out_of_range' | 'invalid_dms' };

function parseDmsPart(raw: string): { value: number; hemi: string | null } | { error: 'invalid_dms' } | null {
  const s = raw.trim().toUpperCase();
  // Match DMS or DDM: e.g. 36°48'23.4"N, 36d 48m 23s N, 36° 48.5' N, N36°48'23"
  const re =
    /^([NSEW])?\s*([+-]?\d{1,3})\s*[°Dº]\s*(\d{1,2}(?:\.\d+)?)\s*['′M]?\s*(?:(\d{1,2}(?:\.\d+)?)\s*(?:["″S]|'')?)?\s*([NSEW])?$/;
  const m = s.match(re);
  if (!m) return null;
  const hemi = m[1] || m[5] || null;
  const degRaw = Number(m[2]);
  const min = Number(m[3]);
  const sec = m[4] !== undefined ? Number(m[4]) : 0;
  if (!Number.isFinite(degRaw) || !Number.isFinite(min) || !Number.isFinite(sec)) {
    return { error: 'invalid_dms' };
  }
  if (min < 0 || min >= 60 || sec < 0 || sec >= 60) {
    return { error: 'invalid_dms' };
  }
  const sign = degRaw < 0 || hemi === 'S' || hemi === 'W' ? -1 : 1;
  const abs = Math.abs(degRaw) + min / 60 + sec / 3600;
  return { value: sign * abs, hemi };
}

/**
 * Parses decimal degrees ("36.8065, 10.1815", "36.8065°N 10.1815°E") and
 * DMS / DDM ("36°48'23"N 10°10'53"E"). Returns a structured result distinguishing
 * plain place queries ('not_coords') from malformed or out-of-range coordinates.
 */
export function parseCoordinates(input: string): CoordinateParseResult {
  const text = input.trim();
  if (!text) return { ok: false, reason: 'not_coords' };

  // 1. Try DMS / DDM pair (contains degree symbol or explicit d/m/s markers)
  if (/[°º'′"″]|\d\s*[dD]\s*\d/.test(text)) {
    // Split into two parts by comma, semicolon, or whitespace after hemisphere/seconds
    let parts: string[] = [];
    if (text.includes(',') || text.includes(';')) {
      parts = text.split(/[,;]+/).map((p) => p.trim()).filter(Boolean);
    } else {
      const matches = text.match(
        /[NSEW]?\s*[+-]?\d{1,3}\s*[°Dº]\s*\d{1,2}(?:\.\d+)?\s*['′M]?\s*(?:\d{1,2}(?:\.\d+)?\s*(?:["″S]|'')?)?\s*[NSEW]?/gi
      );
      if (matches && matches.length === 2) parts = matches.map((p) => p.trim());
    }
    if (parts.length === 2 && parts[0] && parts[1]) {
      const a = parseDmsPart(parts[0]);
      const b = parseDmsPart(parts[1]);
      if (a && 'error' in a) return { ok: false, reason: 'invalid_dms' };
      if (b && 'error' in b) return { ok: false, reason: 'invalid_dms' };
      if (a && b) {
        let lat = a.value;
        let lng = b.value;
        if ((a.hemi === 'E' || a.hemi === 'W') && (b.hemi === 'N' || b.hemi === 'S')) {
          lat = b.value;
          lng = a.value;
        }
        if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
          return { ok: false, reason: 'out_of_range' };
        }
        return { ok: true, lat, lng, format: 'dms' };
      }
    }
    // Also allow decimal degrees with °N / °E suffixes
    const ddHemi = text.match(
      /^([NS])?\s*([+-]?\d{1,3}(?:\.\d+)?)\s*[°º]?\s*([NS])?\s*[,;\s]+\s*([EW])?\s*([+-]?\d{1,3}(?:\.\d+)?)\s*[°º]?\s*([EW])?$/i
    );
    if (ddHemi) {
      const latH = (ddHemi[1] || ddHemi[3] || '').toUpperCase();
      const lngH = (ddHemi[4] || ddHemi[6] || '').toUpperCase();
      let lat = Number(ddHemi[2]);
      let lng = Number(ddHemi[5]);
      if (latH === 'S') lat = -Math.abs(lat);
      if (lngH === 'W') lng = -Math.abs(lng);
      if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        return { ok: false, reason: 'out_of_range' };
      }
      return { ok: true, lat, lng, format: 'dd' };
    }
    return { ok: false, reason: 'invalid_dms' };
  }

  // 2. Try plain decimal degrees: "36.8065, 10.1815" or "36.8065 10.1815" or "36.8065 N 10.1815 E"
  const dd = text.match(
    /^([NS])?\s*([+-]?\d+(?:\.\d+)?)\s*([NS])?\s*[,;\s]+\s*([EW])?\s*([+-]?\d+(?:\.\d+)?)\s*([EW])?$/i
  );
  if (dd) {
    const latH = (dd[1] || dd[3] || '').toUpperCase();
    const lngH = (dd[4] || dd[6] || '').toUpperCase();
    let lat = Number(dd[2]);
    let lng = Number(dd[5]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return { ok: false, reason: 'not_coords' };
    if (latH === 'S') lat = -Math.abs(lat);
    if (lngH === 'W') lng = -Math.abs(lng);
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return { ok: false, reason: 'out_of_range' };
    }
    return { ok: true, lat, lng, format: 'dd' };
  }

  return { ok: false, reason: 'not_coords' };
}

export function formatDD(lat: number, lng: number, precision = 5): string {
  return `${lat.toFixed(precision)}, ${lng.toFixed(precision)}`;
}

function toDmsComponent(value: number, posHemi: string, negHemi: string): string {
  const hemi = value >= 0 ? posHemi : negHemi;
  const abs = Math.abs(value);
  const deg = Math.floor(abs);
  const minFloat = (abs - deg) * 60;
  const min = Math.floor(minFloat);
  const sec = (minFloat - min) * 60;
  return `${deg}°${String(min).padStart(2, '0')}′${sec.toFixed(1).padStart(4, '0')}″${hemi}`;
}

export function formatDMS(lat: number, lng: number): string {
  return `${toDmsComponent(lat, 'N', 'S')} ${toDmsComponent(lng, 'E', 'W')}`;
}

// ---------------------------------------------------------------------------
// Geodesic distance & spherical polygon area (WGS84 mean radius)
// ---------------------------------------------------------------------------

const EARTH_RADIUS_M = 6371008.8;
const DEG_TO_RAD = Math.PI / 180;

/** Great-circle Haversine distance in meters between two [lat, lng] coordinates. */
export function haversineDistance(a: [number, number], b: [number, number]): number {
  const dLat = (b[0] - a[0]) * DEG_TO_RAD;
  const dLng = (b[1] - a[1]) * DEG_TO_RAD;
  const lat1 = a[0] * DEG_TO_RAD;
  const lat2 = b[0] * DEG_TO_RAD;
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Total geodesic length in meters along an ordered sequence of [lat, lng] points. */
export function routeDistance(points: Array<[number, number]>): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    if (prev && curr) total += haversineDistance(prev, curr);
  }
  return total;
}

/** Perimeter in meters of a closed polygon defined by [lat, lng] vertices. */
export function polygonPerimeter(points: Array<[number, number]>): number {
  if (points.length < 2) return 0;
  const open = routeDistance(points);
  const first = points[0];
  const last = points[points.length - 1];
  return first && last && points.length >= 3 ? open + haversineDistance(last, first) : open;
}

/**
 * Geodesic polygon area in square meters using the spherical excess formula
 * (Chamberlain & Duquette, NASA JPL). Accurate on WGS84 for tactical and regional areas.
 */
export function polygonAreaSqMeters(points: Array<[number, number]>): number {
  if (points.length < 3) return 0;
  let total = 0;
  const len = points.length;
  for (let i = 0; i < len; i++) {
    const p1 = points[i];
    const p2 = points[(i + 1) % len];
    if (!p1 || !p2) continue;
    const lng1 = p1[1] * DEG_TO_RAD;
    const lng2 = p2[1] * DEG_TO_RAD;
    const lat1 = p1[0] * DEG_TO_RAD;
    const lat2 = p2[0] * DEG_TO_RAD;
    total += (lng2 - lng1) * (2 + Math.sin(lat1) + Math.sin(lat2));
  }
  return Math.abs((total * EARTH_RADIUS_M * EARTH_RADIUS_M) / 2);
}

export function formatDistance(meters: number, lang: Lang, unit: DistanceUnitPreference = 'auto'): string {
  const mLabel = lang === 'ar' ? 'م' : 'm';
  const kmLabel = lang === 'ar' ? 'كم' : 'km';
  if (unit === 'm') {
    return `${Math.round(meters)} ${mLabel}`;
  }
  if (unit === 'km') {
    const km = meters / 1000;
    const decimals = km >= 100 ? 1 : 2;
    return `${km.toFixed(decimals)} ${kmLabel}`;
  }
  // "auto" (and any invalid value): magnitude-based, unchanged behaviour.
  if (meters < 1000) {
    return `${Math.round(meters)} ${mLabel}`;
  }
  const km = meters / 1000;
  const decimals = km >= 100 ? 1 : 2;
  return `${km.toFixed(decimals)} ${kmLabel}`;
}

export function formatArea(sqMeters: number, lang: Lang, unit: AreaUnitPreference = 'auto'): string {
  const m2Label = lang === 'ar' ? 'م²' : 'm²';
  const haLabel = lang === 'ar' ? 'هكتار' : 'ha';
  const km2Label = lang === 'ar' ? 'كم²' : 'km²';
  if (unit === 'm2') {
    return `${Math.round(sqMeters)} ${m2Label}`;
  }
  if (unit === 'ha') {
    return `${(sqMeters / 10_000).toFixed(2)} ${haLabel}`;
  }
  if (unit === 'km2') {
    const sqKm = sqMeters / 1_000_000;
    return `${sqKm.toFixed(sqKm >= 100 ? 1 : 2)} ${km2Label}`;
  }
  // "auto" (and any invalid value): magnitude-based, unchanged behaviour.
  if (sqMeters < 10_000) {
    return `${Math.round(sqMeters)} ${m2Label}`;
  }
  if (sqMeters < 1_000_000) {
    return `${(sqMeters / 10_000).toFixed(2)} ${haLabel}`;
  }
  const sqKm = sqMeters / 1_000_000;
  return `${sqKm.toFixed(sqKm >= 100 ? 1 : 2)} ${km2Label}`;
}

// ---------------------------------------------------------------------------
// Tactical marker categories, colors & inline SVG symbols
// ---------------------------------------------------------------------------

export const GEO_CATEGORIES: GeoCategory[] = [
  'hq',
  'observation',
  'checkpoint',
  'target',
  'logistics',
  'hazard',
  'general',
];

export const GEO_COLORS: string[] = [
  '#22d3ee', // cyan (TIU primary)
  '#3b82f6', // electric blue
  '#10b981', // emerald
  '#f59e0b', // amber
  '#ef4444', // red
  '#a855f7', // violet
  '#94a3b8', // slate
];

export const MARKER_ICONS: MarkerIconId[] = [
  'crosshair',
  'shield',
  'eye',
  'flag',
  'radio',
  'alert',
  'pin',
];

export const CATEGORY_DEFAULTS: Record<GeoCategory, { icon: MarkerIconId; color: string }> = {
  hq: { icon: 'shield', color: '#3b82f6' },
  observation: { icon: 'eye', color: '#22d3ee' },
  checkpoint: { icon: 'flag', color: '#f59e0b' },
  target: { icon: 'crosshair', color: '#ef4444' },
  logistics: { icon: 'radio', color: '#10b981' },
  hazard: { icon: 'alert', color: '#ef4444' },
  general: { icon: 'pin', color: '#22d3ee' },
};

const ICON_GLYPHS: Record<MarkerIconId, string> = {
  crosshair:
    '<circle cx="12" cy="12" r="5" fill="none" stroke="#fff" stroke-width="2"/><line x1="12" y1="3" x2="12" y2="7" stroke="#fff" stroke-width="2"/><line x1="12" y1="17" x2="12" y2="21" stroke="#fff" stroke-width="2"/><line x1="3" y1="12" x2="7" y2="12" stroke="#fff" stroke-width="2"/><line x1="17" y1="12" x2="21" y2="12" stroke="#fff" stroke-width="2"/>',
  shield:
    '<path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6l7-3z" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"/>',
  eye:
    '<path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z" fill="none" stroke="#fff" stroke-width="2"/><circle cx="12" cy="12" r="2.5" fill="#fff"/>',
  flag:
    '<path d="M6 21V4m0 0h10l-2 4 2 4H6" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  radio:
    '<circle cx="12" cy="12" r="2.2" fill="#fff"/><path d="M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7M5.5 5.5a9 9 0 0 0 0 13M18.5 5.5a9 9 0 0 1 0 13" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/>',
  alert:
    '<path d="M12 4L3.5 19h17L12 4z" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"/><line x1="12" y1="10" x2="12" y2="14" stroke="#fff" stroke-width="2"/><circle cx="12" cy="16.8" r="1" fill="#fff"/>',
  pin: '<circle cx="12" cy="12" r="4" fill="#fff"/>',
};

export const MARKER_DEFAULT_SIZE = 28;
export const MARKER_MIN_SIZE = 16;
export const MARKER_MAX_SIZE = 72;

/** Validates a persisted marker size: finite numbers clamp into range, else undefined. */
export function sanitizeMarkerSize(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.min(MARKER_MAX_SIZE, Math.max(MARKER_MIN_SIZE, Math.round(value)));
}

/**
 * The single source of marker appearance shared by Geo2D, Geo3D and the map
 * report: category defaults fill any missing/invalid icon/color, and the
 * size falls back to 28px. Custom values always win over category defaults.
 */
export function effectiveMarkerStyle(b: {
  category?: GeoCategory | undefined;
  icon?: MarkerIconId | undefined;
  color?: string | undefined;
  iconSize?: number | undefined;
}): { icon: MarkerIconId; color: string; size: number } {
  const cat = b.category ?? 'general';
  const def = CATEGORY_DEFAULTS[cat] ?? CATEGORY_DEFAULTS.general;
  const icon = b.icon && MARKER_ICONS.includes(b.icon) ? b.icon : def.icon;
  const color = b.color && /^#[0-9a-fA-F]{6}$/.test(b.color) ? b.color : def.color;
  return { icon, color, size: sanitizeMarkerSize(b.iconSize) ?? MARKER_DEFAULT_SIZE };
}

/** Builds crisp tactical SVG marker HTML for Leaflet DivIcon / MapLibre DOM markers. */
export function markerSvgHtml(icon: MarkerIconId, color: string, selected = false, size = MARKER_DEFAULT_SIZE): string {
  const safeColor = /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#22d3ee';
  const safeSize = sanitizeMarkerSize(size) ?? MARKER_DEFAULT_SIZE;
  const glyph = Math.max(8, Math.round((safeSize * 15) / 28));
  const ring = selected ? `0 0 0 4px ${safeColor}55, 0 0 14px ${safeColor}` : `0 2px 8px rgba(0,0,0,0.45)`;
  return `<div style="width:${safeSize}px;height:${safeSize}px;border-radius:50%;background:${safeColor};border:2px solid #0b1220;box-shadow:${ring};display:flex;align-items:center;justify-content:center;transition:transform .15s ease;">
    <svg viewBox="0 0 24 24" width="${glyph}" height="${glyph}" aria-hidden="true">${ICON_GLYPHS[icon] ?? ICON_GLYPHS.pin}</svg>
  </div>`;
}

/** Builds circular photo-marker HTML (object URL crop) for Leaflet/MapLibre DOM markers. */
export function markerPhotoHtml(url: string, size: number, selected = false, color = '#22d3ee'): string {
  const safeSize = sanitizeMarkerSize(size) ?? MARKER_DEFAULT_SIZE;
  const safeColor = /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#22d3ee';
  const safeUrl = url.replace(/["<>&]/g, '');
  const ring = selected ? `0 0 0 4px ${safeColor}55, 0 0 14px ${safeColor}` : `0 2px 8px rgba(0,0,0,0.45)`;
  return `<div style="width:${safeSize}px;height:${safeSize}px;border-radius:50%;overflow:hidden;border:2px solid #0b1220;box-shadow:${ring};background:${safeColor};">
    <img src="${safeUrl}" alt="" style="width:100%;height:100%;object-fit:cover;display:block;" />
  </div>`;
}

/**
 * Timeline membership for a dated bookmark. Disabled/absent timeline shows
 * everything; an enabled timeline only shows bookmarks whose eventDate falls
 * in the selected month (or whole year when month is null). Undated
 * bookmarks stay visible by default and hide only when the separate
 * "show undated" switch is explicitly off. Pure prefix match on the
 * YYYY-MM-DD key — the stored date itself is never modified.
 */
export function bookmarkInTimeline(
  b: { eventDate?: string | undefined },
  timeline:
    | { enabled: boolean; year: number; month: number | null; showUndated?: boolean | undefined }
    | undefined,
): boolean {
  if (!timeline?.enabled) return true;
  if (!b.eventDate) return timeline.showUndated !== false;
  const prefix = timeline.month
    ? `${timeline.year}-${String(timeline.month).padStart(2, '0')}`
    : `${timeline.year}`;
  return b.eventDate.startsWith(prefix);
}

export function routeDashArray(style: 'solid' | 'dashed' | 'dotted'): string | undefined {
  if (style === 'dashed') return '10 6';
  if (style === 'dotted') return '2 6';
  return undefined;
}
