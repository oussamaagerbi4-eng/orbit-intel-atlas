import JSZip from 'jszip';
import { sanitizeMarkerSize } from './geo';
import {
  uid,
  type GeoCategory,
  type GeoFolder,
  type GeoPolygon,
  type GeoRoute,
  type KmlImportRecord,
  type MapBookmark,
  type MarkerIconId,
  type RouteLineStyle,
} from './dataStore';

export interface KmlSkippedItem {
  kind: 'NetworkLink' | 'GroundOverlay' | 'Model' | 'Tour' | 'ScreenOverlay' | 'Placemark';
  name: string;
}

export interface KmlIconImage {
  /** Normalized archive path key used to match IconStyle hrefs. */
  key: string;
  name: string;
  blob: Blob;
}

export interface KmlImportUndo {
  markerIds: string[];
  routeIds: string[];
  polygonIds: string[];
  folderIds: string[];
  /** Owned marker-photo ids stored for this import (cleanup-safe). */
  photoIds: string[];
}

export interface KmlImportResult {
  ok: true;
  markers: MapBookmark[];
  routes: GeoRoute[];
  polygons: GeoPolygon[];
  /** New GeoFolders preserving the Document/Folder hierarchy. */
  folders: GeoFolder[];
  /** Explicitly skipped elements (never dropped silently). */
  skipped: KmlSkippedItem[];
  warnings: string[];
  summary: { points: number; lines: number; zones: number; folders: number };
  /** KMZ icon images extracted from the archive (for owned storage by caller). */
  images: KmlIconImage[];
  /** Which imported marker uses which extracted image (by image key). */
  markerIcons: Array<{ markerId: string; imageKey: string }>;
}

export interface KmlImportError {
  ok: false;
  error: 'empty' | 'invalid_xml' | 'not_kml' | 'no_features' | 'invalid_kmz' | 'too_large';
  detail?: string;
}

/** Safety limits (zip-bomb / UI freeze protection). */
export const MAX_KML_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_KMZ_UNCOMPRESSED_BYTES = 50 * 1024 * 1024;
export const MAX_KMZ_ENTRIES = 256;
export const MAX_KML_TEXT_CHARS = 10 * 1024 * 1024;
export const MAX_KMZ_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_KMZ_IMAGES = 50;
export const MAX_KML_FEATURES = 5000;

/** Finds a previous import of the same file content, if any. */
export function findDuplicateKmlImport(
  history: KmlImportRecord[] | undefined,
  hash: string,
): KmlImportRecord | undefined {
  if (!hash) return undefined;
  return (history ?? []).find((r) => r.hash === hash);
}

/** Closest built-in marker icon for an icon image/href name. */
export function kmlIconForImageName(name: string): MarkerIconId {
  const s = name.toLowerCase();
  if (/crosshair|target|reticle|scope/.test(s)) return 'crosshair';
  if (/shield|security|guard/.test(s)) return 'shield';
  if (/eye|observ|recon|camera|view/.test(s)) return 'eye';
  if (/flag|banner/.test(s)) return 'flag';
  if (/radio|antenna|signal|tower|satellite|wifi/.test(s)) return 'radio';
  if (/alert|warning|warn|hazard|danger|exclam/.test(s)) return 'alert';
  return 'pin';
}

const VALID_CATEGORIES = new Set<GeoCategory>([
  'hq',
  'observation',
  'checkpoint',
  'target',
  'logistics',
  'hazard',
  'general',
]);
const VALID_ICONS = new Set<MarkerIconId>([
  'crosshair',
  'shield',
  'eye',
  'flag',
  'radio',
  'alert',
  'pin',
]);
const VALID_STYLES = new Set<RouteLineStyle>(['solid', 'dashed', 'dotted']);

function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Converts #RRGGBB hex to KML AABBGGRR color (default alpha ff). */
export function hexToKmlColor(hex: string, alpha = 'ff'): string {
  const clean = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return `${alpha}eed322`;
  const r = clean.slice(0, 2);
  const g = clean.slice(2, 4);
  const b = clean.slice(4, 6);
  return `${alpha}${b}${g}${r}`.toLowerCase();
}

/** Converts KML AABBGGRR color back to #RRGGBB hex. */
export function kmlColorToHex(kmlColor: string | null | undefined): string | undefined {
  if (!kmlColor) return undefined;
  const clean = kmlColor.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{8}$/.test(clean)) return undefined;
  const b = clean.slice(2, 4);
  const g = clean.slice(4, 6);
  const r = clean.slice(6, 8);
  return `#${r}${g}${b}`.toLowerCase();
}

/** Exports markers, routes, and polygons to a standards-compliant KML 2.2 document. */
export function exportGeoToKml(params: {
  name?: string;
  markers: MapBookmark[];
  routes: GeoRoute[];
  polygons: GeoPolygon[];
}): string {
  const docName = escapeXml(params.name || 'TIU Geo Intelligence');
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<kml xmlns="http://www.opengis.net/kml/2.2">',
    '  <Document>',
    `    <name>${docName}</name>`,
  ];

  for (const m of params.markers) {
    const color = m.color || '#22d3ee';
    const cat = m.category || 'general';
    const icon = m.icon || 'pin';
    lines.push('    <Placemark>');
    lines.push(`      <name>${escapeXml(m.name)}</name>`);
    if (m.note) lines.push(`      <description>${escapeXml(m.note)}</description>`);
    lines.push('      <Style>');
    lines.push(`        <IconStyle><color>${hexToKmlColor(color)}</color></IconStyle>`);
    lines.push('      </Style>');
    lines.push('      <ExtendedData>');
    lines.push(`        <Data name="tiu_category"><value>${escapeXml(cat)}</value></Data>`);
    lines.push(`        <Data name="tiu_icon"><value>${escapeXml(icon)}</value></Data>`);
    lines.push(`        <Data name="tiu_color"><value>${escapeXml(color)}</value></Data>`);
    const iconSize = sanitizeMarkerSize(m.iconSize);
    if (iconSize !== undefined) {
      lines.push(`        <Data name="tiu_icon_size"><value>${iconSize}</value></Data>`);
    }
    lines.push('      </ExtendedData>');
    lines.push('      <Point>');
    lines.push(`        <coordinates>${m.lng.toFixed(6)},${m.lat.toFixed(6)},0</coordinates>`);
    lines.push('      </Point>');
    lines.push('    </Placemark>');
  }

  for (const r of params.routes) {
    if (r.points.length < 2) continue;
    const coords = r.points.map(([lat, lng]) => `${lng.toFixed(6)},${lat.toFixed(6)},0`).join(' ');
    lines.push('    <Placemark>');
    lines.push(`      <name>${escapeXml(r.name)}</name>`);
    if (r.description) lines.push(`      <description>${escapeXml(r.description)}</description>`);
    lines.push('      <Style>');
    lines.push(`        <LineStyle><color>${hexToKmlColor(r.color)}</color><width>3</width></LineStyle>`);
    lines.push('      </Style>');
    lines.push('      <ExtendedData>');
    lines.push(`        <Data name="tiu_category"><value>${escapeXml(r.category)}</value></Data>`);
    lines.push(`        <Data name="tiu_style"><value>${escapeXml(r.style)}</value></Data>`);
    lines.push(`        <Data name="tiu_color"><value>${escapeXml(r.color)}</value></Data>`);
    lines.push('      </ExtendedData>');
    lines.push('      <LineString>');
    lines.push('        <tessellate>1</tessellate>');
    lines.push(`        <coordinates>${coords}</coordinates>`);
    lines.push('      </LineString>');
    lines.push('    </Placemark>');
  }

  for (const p of params.polygons) {
    if (p.points.length < 3) continue;
    const closed = [...p.points, p.points[0]!];
    const coords = closed.map(([lat, lng]) => `${lng.toFixed(6)},${lat.toFixed(6)},0`).join(' ');
    lines.push('    <Placemark>');
    lines.push(`      <name>${escapeXml(p.name)}</name>`);
    if (p.description) lines.push(`      <description>${escapeXml(p.description)}</description>`);
    lines.push('      <Style>');
    lines.push(`        <LineStyle><color>${hexToKmlColor(p.color)}</color><width>2</width></LineStyle>`);
    lines.push(`        <PolyStyle><color>${hexToKmlColor(p.color, '44')}</color></PolyStyle>`);
    lines.push('      </Style>');
    lines.push('      <ExtendedData>');
    lines.push(`        <Data name="tiu_category"><value>${escapeXml(p.category)}</value></Data>`);
    lines.push(`        <Data name="tiu_color"><value>${escapeXml(p.color)}</value></Data>`);
    lines.push('      </ExtendedData>');
    lines.push('      <Polygon>');
    lines.push('        <outerBoundaryIs><LinearRing>');
    lines.push(`          <coordinates>${coords}</coordinates>`);
    lines.push('        </LinearRing></outerBoundaryIs>');
    for (const hole of p.holes ?? []) {
      if (hole.length < 3) continue;
      const closedHole = [...hole, hole[0]!];
      const holeCoords = closedHole.map(([lat, lng]) => `${lng.toFixed(6)},${lat.toFixed(6)},0`).join(' ');
      lines.push('        <innerBoundaryIs><LinearRing>');
      lines.push(`          <coordinates>${holeCoords}</coordinates>`);
      lines.push('        </LinearRing></innerBoundaryIs>');
    }
    lines.push('      </Polygon>');
    lines.push('    </Placemark>');
  }

  lines.push('  </Document>');
  lines.push('</kml>');
  return lines.join('\n');
}

function parseCoordinateTuples(raw: string): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  const tokens = raw.trim().split(/\s+/).filter(Boolean);
  for (const tok of tokens) {
    const parts = tok.split(',');
    if (parts.length < 2) continue;
    const lng = Number(parts[0]);
    const lat = Number(parts[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) continue;
    out.push([lat, lng]);
  }
  return out;
}

function directChildText(el: Element, localName: string): string {
  for (const child of Array.from(el.children)) {
    if (child.localName === localName) return (child.textContent || '').trim();
  }
  return '';
}

function firstDescendantByLocalName(root: Element | Document, localName: string): Element | null {
  const all = root.getElementsByTagName('*');
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    if (el && el.localName === localName) return el;
  }
  return null;
}

function allDescendantsByLocalName(root: Element | Document, localName: string): Element[] {
  const all = root.getElementsByTagName('*');
  const res: Element[] = [];
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    if (el && el.localName === localName) res.push(el);
  }
  return res;
}

function cleanText(raw: string, max = 2000): string {
  return raw
    // Stripping control characters from imported KML text is intentional
    // protection against smuggled control payloads in names/descriptions.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

/**
 * Sanitizes a KML description: markup is flattened to plain text, scripts,
 * styles, frames, forms and images (remote content) are dropped entirely,
 * and only text remains. The result is stored as a plain note/description,
 * never as HTML.
 */
export function sanitizeKmlDescription(raw: string): string {
  if (!raw) return '';
  try {
    const frag = new DOMParser().parseFromString(`<div>${raw}</div>`, 'text/html');
    frag.querySelectorAll('script, style, iframe, object, embed, form, link, meta, img, svg, math').forEach((n) => n.remove());
    return cleanText(frag.body?.textContent || '', 2000);
  } catch {
    return cleanText(raw.replace(/<[^>]*>/g, ' '), 2000);
  }
}

function readExtendedData(placemark: Element): Record<string, string> {
  const map: Record<string, string> = {};
  const extEl =
    Array.from(placemark.children).find((c) => c.localName === 'ExtendedData') ?? null;
  const scope: Element = extEl ?? placemark;
  for (const dataEl of allDescendantsByLocalName(scope, 'Data')) {
    const key = dataEl.getAttribute('name');
    if (!key) continue;
    const val = cleanText(directChildText(dataEl, 'value') || dataEl.textContent || '', 500);
    if (val) map[key] = val;
  }
  for (const dataEl of allDescendantsByLocalName(scope, 'SimpleData')) {
    const key = dataEl.getAttribute('name');
    if (!key) continue;
    const val = cleanText(dataEl.textContent || '', 500);
    if (val && !(key in map)) map[key] = val;
  }
  return map;
}

/** Appends non-TIU ExtendedData entries as plain "key: value" lines. */
function extendedDataLines(ext: Record<string, string>): string[] {
  return Object.entries(ext)
    .filter(([k]) => !k.startsWith('tiu_'))
    .map(([k, v]) => `${k}: ${v}`);
}

function validDatePart(raw: string): string | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw.trim());
  if (!m) return undefined;
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

/** Event date from TimeStamp (<when>) or TimeSpan (<begin>/<end>). */
function placemarkEventDate(placemark: Element): string | undefined {
  const tsEl = Array.from(placemark.children).find((c) => c.localName === 'TimeStamp');
  if (tsEl) {
    const when = validDatePart(directChildText(tsEl, 'when'));
    if (when) return when;
  }
  const spanEl = Array.from(placemark.children).find((c) => c.localName === 'TimeSpan');
  if (spanEl) {
    return (
      validDatePart(directChildText(spanEl, 'begin')) ||
      validDatePart(directChildText(spanEl, 'end'))
    );
  }
  return undefined;
}

interface ResolvedKmlStyle {
  iconColor?: string | undefined;
  iconHref?: string | undefined;
  iconScale?: number | undefined;
  lineColor?: string | undefined;
  polyColor?: string | undefined;
}

function parseStyleElement(styleEl: Element): ResolvedKmlStyle {
  const out: ResolvedKmlStyle = {};
  const iconEl = Array.from(styleEl.children).find((c) => c.localName === 'IconStyle');
  if (iconEl) {
    out.iconColor = kmlColorToHex(directChildText(iconEl, 'color'));
    const href = directChildText(iconEl, 'href');
    if (href) out.iconHref = href;
    const scale = Number(directChildText(iconEl, 'scale'));
    if (Number.isFinite(scale) && scale > 0) out.iconScale = scale;
  }
  const lineEl = Array.from(styleEl.children).find((c) => c.localName === 'LineStyle');
  if (lineEl) out.lineColor = kmlColorToHex(directChildText(lineEl, 'color'));
  const polyEl = Array.from(styleEl.children).find((c) => c.localName === 'PolyStyle');
  if (polyEl) out.polyColor = kmlColorToHex(directChildText(polyEl, 'color'));
  return out;
}

/** Normalizes a KMZ href for matching against archive entries. */
function normalizeKmlHref(href: string): string {
  let s = href.trim().split('#')[0]?.split('?')[0] ?? '';
  try {
    s = decodeURIComponent(s);
  } catch {
    // Keep the raw href when it is not valid URI encoding.
  }
  return s.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
}

function isRemoteHref(href: string): boolean {
  return /^https?:\/\//i.test(href.trim());
}

export interface ParseKmlOptions {
  /** KMZ archive images keyed by normalized path (see normalizeKmlHref). */
  images?: Map<string, KmlIconImage>;
  /** Fallback name for an unnamed Document/folder (usually the file name). */
  documentName?: string;
}

/**
 * Parses and validates KML text into TIU markers, routes, polygons and
 * GeoFolders, preserving the Document/Folder hierarchy. Never expands
 * external entities: documents declaring <!ENTITY are rejected outright.
 */
export function parseKmlText(
  xmlText: string,
  options: ParseKmlOptions = {},
): KmlImportResult | KmlImportError {
  const trimmed = xmlText.trim();
  if (!trimmed) return { ok: false, error: 'empty' };
  if (trimmed.length > MAX_KML_TEXT_CHARS) return { ok: false, error: 'too_large' };
  if (/<!ENTITY/i.test(trimmed)) {
    return { ok: false, error: 'invalid_xml', detail: 'external entities are not allowed' };
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(trimmed, 'application/xml');
  const parseErr = doc.getElementsByTagName('parsererror')[0];
  if (parseErr) {
    return { ok: false, error: 'invalid_xml', detail: (parseErr.textContent || '').slice(0, 140) };
  }

  const root = doc.documentElement;
  if (!root || root.localName.toLowerCase() !== 'kml') {
    return { ok: false, error: 'not_kml' };
  }

  // Shared styles by id, plus StyleMap normal-state resolution.
  const styleById = new Map<string, ResolvedKmlStyle>();
  for (const styleEl of allDescendantsByLocalName(doc, 'Style')) {
    const id = styleEl.getAttribute('id');
    if (id) styleById.set(id, parseStyleElement(styleEl));
  }
  const styleMapNormal = new Map<string, string>();
  for (const mapEl of allDescendantsByLocalName(doc, 'StyleMap')) {
    const id = mapEl.getAttribute('id');
    if (!id) continue;
    for (const pair of Array.from(mapEl.children).filter((c) => c.localName === 'Pair')) {
      const key = directChildText(pair, 'key').toLowerCase();
      const url = directChildText(pair, 'styleUrl');
      if (url && (key === 'normal' || !styleMapNormal.has(id))) styleMapNormal.set(id, url);
    }
  }
  function resolveStyleUrl(url: string, depth = 0): ResolvedKmlStyle {
    if (depth > 3) return {};
    const id = url.trim().replace(/^#/, '');
    const viaMap = styleMapNormal.get(id);
    if (viaMap) return resolveStyleUrl(viaMap, depth + 1);
    return styleById.get(id) ?? {};
  }

  const markers: MapBookmark[] = [];
  const routes: GeoRoute[] = [];
  const polygons: GeoPolygon[] = [];
  const folders: GeoFolder[] = [];
  const skipped: KmlSkippedItem[] = [];
  const warnings: string[] = [];
  const markerIcons: KmlImportResult['markerIcons'] = [];
  const imagesByKey = options.images ?? new Map<string, KmlIconImage>();
  const now = Date.now();
  let featureCount = 0;
  let folderSeq = 0;

  function folderNameOf(el: Element, fallback: string): string {
    return cleanText(directChildText(el, 'name'), 200) || fallback;
  }

  function recordSkipped(kind: KmlSkippedItem['kind'], el: Element) {
    skipped.push({ kind, name: folderNameOf(el, kind) });
  }

  const usedImageKeys = new Set<string>();

  function ringPoints(boundaryEl: Element | null): Array<[number, number]> {
    if (!boundaryEl) return [];
    const coordsEl = firstDescendantByLocalName(boundaryEl, 'coordinates');
    const pts = parseCoordinateTuples(coordsEl?.textContent || '');
    if (pts.length >= 4) {
      const a = pts[0];
      const z = pts[pts.length - 1];
      if (a && z && Math.abs(a[0] - z[0]) < 1e-7 && Math.abs(a[1] - z[1]) < 1e-7) pts.pop();
    }
    return pts;
  }

  function processPlacemark(pm: Element, folderId: string | undefined) {
    const name = cleanText(directChildText(pm, 'name'), 300) || `KML #${featureCount + 1}`;
    if (featureCount >= MAX_KML_FEATURES) {
      skipped.push({ kind: 'Placemark', name });
      warnings.push(`${name}: skipped (feature limit ${MAX_KML_FEATURES})`);
      return;
    }
    const description = sanitizeKmlDescription(directChildText(pm, 'description'));
    const ext = readExtendedData(pm);
    const extLines = extendedDataLines(ext);
    const eventDate = placemarkEventDate(pm);
    const rawCat = ext['tiu_category'] as GeoCategory | undefined;
    const category: GeoCategory = rawCat && VALID_CATEGORIES.has(rawCat) ? rawCat : 'general';
    const rawIcon = ext['tiu_icon'] as MarkerIconId | undefined;
    const rawStyle = ext['tiu_style'] as RouteLineStyle | undefined;
    const lineStyle: RouteLineStyle = rawStyle && VALID_STYLES.has(rawStyle) ? rawStyle : 'solid';
    const tiuColor =
      ext['tiu_color'] && /^#[0-9a-fA-F]{6}$/.test(ext['tiu_color']) ? ext['tiu_color'] : undefined;

    const styleUrl = directChildText(pm, 'styleUrl');
    const urlStyle = styleUrl ? resolveStyleUrl(styleUrl) : {};
    const inlineStyleEl = Array.from(pm.children).find((c) => c.localName === 'Style');
    const inlineStyle = inlineStyleEl ? parseStyleElement(inlineStyleEl) : {};
    const style: ResolvedKmlStyle = {
      iconColor: inlineStyle.iconColor ?? urlStyle.iconColor,
      iconHref: inlineStyle.iconHref ?? urlStyle.iconHref,
      iconScale: inlineStyle.iconScale ?? urlStyle.iconScale,
      lineColor: inlineStyle.lineColor ?? urlStyle.lineColor,
      polyColor: inlineStyle.polyColor ?? urlStyle.polyColor,
    };

    const folderProp = folderId ? { folderId } : {};
    const noteText = [description, ...extLines].filter(Boolean).join('\n');
    const datedDescription = [eventDate, description, ...extLines].filter(Boolean).join('\n');
    let handled = false;

    if (firstDescendantByLocalName(pm, 'Model')) {
      skipped.push({ kind: 'Model', name });
    }

    for (const ptEl of allDescendantsByLocalName(pm, 'Point')) {
      const coordsEl = firstDescendantByLocalName(ptEl, 'coordinates');
      const pts = parseCoordinateTuples(coordsEl?.textContent || '');
      const first = pts[0];
      if (!first) {
        warnings.push(`${name}: invalid Point coordinates`);
        continue;
      }
      const href = style.iconHref;
      let icon: MarkerIconId =
        rawIcon && VALID_ICONS.has(rawIcon) ? rawIcon : href ? kmlIconForImageName(href) : 'pin';
      if (href && !rawIcon) icon = kmlIconForImageName(href);
      const extSize = sanitizeMarkerSize(Number(ext['tiu_icon_size']));
      const scaleSize =
        style.iconScale !== undefined
          ? sanitizeMarkerSize(Math.round(28 * style.iconScale))
          : undefined;
      const iconSize = extSize ?? scaleSize;
      const markerId = uid('bm');
      if (href && isRemoteHref(href)) {
        warnings.push(`${name}: remote icon not loaded (${href.slice(0, 80)})`);
      } else if (href) {
        const key = normalizeKmlHref(href);
        const image =
          imagesByKey.get(key) ?? imagesByKey.get(key.split('/').pop() ?? '');
        if (image) {
          usedImageKeys.add(image.key);
          markerIcons.push({ markerId, imageKey: image.key });
        } else if (imagesByKey.size > 0) {
          warnings.push(`${name}: icon image not found in archive (${href.slice(0, 80)})`);
        }
      }
      markers.push({
        id: markerId,
        name,
        lat: first[0],
        lng: first[1],
        zoom: 12,
        note: noteText,
        category,
        icon,
        color: tiuColor || style.iconColor || '#22d3ee',
        ...(iconSize !== undefined ? { iconSize } : {}),
        ...(eventDate ? { eventDate } : {}),
        ...folderProp,
        createdAt: now,
        updatedAt: now,
      });
      featureCount += 1;
      handled = true;
    }

    const lineColor = tiuColor || style.lineColor || style.iconColor || '#22d3ee';
    for (const lsEl of allDescendantsByLocalName(pm, 'LineString')) {
      const coordsEl = firstDescendantByLocalName(lsEl, 'coordinates');
      const pts = parseCoordinateTuples(coordsEl?.textContent || '');
      if (pts.length >= 2) {
        routes.push({
          id: uid('rt'),
          name,
          description: datedDescription,
          category,
          color: lineColor,
          style: lineStyle,
          points: pts,
          ...folderProp,
          createdAt: now,
          updatedAt: now,
        });
        featureCount += 1;
        handled = true;
      } else {
        warnings.push(`${name}: LineString needs at least 2 valid coordinates`);
      }
    }

    const polyColor = tiuColor || style.polyColor || style.lineColor || style.iconColor || '#22d3ee';
    for (const polyEl of allDescendantsByLocalName(pm, 'Polygon')) {
      const pts = ringPoints(firstDescendantByLocalName(polyEl, 'outerBoundaryIs') ?? polyEl);
      if (pts.length >= 3) {
        const holes: Array<Array<[number, number]>> = [];
        for (const innerEl of allDescendantsByLocalName(polyEl, 'innerBoundaryIs')) {
          const hole = ringPoints(innerEl);
          if (hole.length >= 3 && holes.length < 100) holes.push(hole);
        }
        polygons.push({
          id: uid('pg'),
          name,
          description: datedDescription,
          category,
          color: polyColor,
          points: pts,
          ...(holes.length > 0 ? { holes } : {}),
          ...folderProp,
          createdAt: now,
          updatedAt: now,
        });
        featureCount += 1;
        handled = true;
      } else {
        warnings.push(`${name}: Polygon needs at least 3 valid coordinates`);
      }
    }

    if (!handled) {
      warnings.push(`${name}: unsupported or empty geometry`);
    }
  }

  function createKmlFolder(el: Element, parentId: string | undefined, fallback: string): string {
    const id = uid('gf');
    folders.push({
      id,
      name: folderNameOf(el, fallback),
      ...(parentId ? { parentId } : {}),
      createdAt: now,
    });
    return id;
  }

  function walkChildren(container: Element, parentFolderId: string | undefined) {
    for (const child of Array.from(container.children)) {
      switch (child.localName) {
        case 'Document': {
          const id = createKmlFolder(
            child,
            parentFolderId,
            options.documentName || 'Document',
          );
          walkChildren(child, id);
          break;
        }
        case 'Folder': {
          folderSeq += 1;
          const id = createKmlFolder(child, parentFolderId, `Folder ${folderSeq}`);
          walkChildren(child, id);
          break;
        }
        case 'Placemark':
          processPlacemark(child, parentFolderId);
          break;
        case 'NetworkLink':
          recordSkipped('NetworkLink', child);
          break;
        case 'GroundOverlay':
          recordSkipped('GroundOverlay', child);
          break;
        case 'ScreenOverlay':
          recordSkipped('ScreenOverlay', child);
          break;
        case 'Tour':
          recordSkipped('Tour', child);
          break;
        default:
          break;
      }
    }
  }

  walkChildren(root, undefined);
  // Tours can also live as gx:Tour under Document; the walk above covers
  // direct children, so also catch any nested tour elements by local name.
  for (const tourEl of allDescendantsByLocalName(doc, 'Tour')) {
    if (!skipped.some((s) => s.kind === 'Tour' && s.name === folderNameOf(tourEl, 'Tour'))) {
      recordSkipped('Tour', tourEl);
    }
  }

  if (markers.length === 0 && routes.length === 0 && polygons.length === 0) {
    return warnings[0]
      ? { ok: false, error: 'no_features', detail: warnings[0] }
      : { ok: false, error: 'no_features' };
  }

  return {
    ok: true,
    markers,
    routes,
    polygons,
    folders,
    skipped,
    warnings,
    summary: {
      points: markers.length,
      lines: routes.length,
      zones: polygons.length,
      folders: folders.length,
    },
    images: [
      ...new Map(
        [...imagesByKey.values()]
          .filter((img) => usedImageKeys.has(img.key))
          .map((img) => [img.key, img] as const),
      ).values(),
    ],
    markerIcons,
  };
}

class ZipEntryTooLargeError extends Error {
  constructor() {
    super('zip entry exceeds decompressed size limit');
    this.name = 'ZipEntryTooLargeError';
  }
}

interface ZipStreamHelper {
  on(event: 'data', cb: (chunk: Uint8Array) => void): ZipStreamHelper;
  on(event: 'end', cb: () => void): ZipStreamHelper;
  on(event: 'error', cb: (err: Error) => void): ZipStreamHelper;
  resume(): void;
  pause(): void;
}

/**
 * Streams a zip entry through JSZip's internalStream, counting the real
 * decompressed bytes and aborting (pausing the stream) as soon as either
 * the per-entry limit or the shared remaining budget is exceeded. Declared
 * central-directory sizes are never trusted for this: a forged size cannot
 * bypass the limit because counting happens on actual inflated chunks.
 */
function readZipEntryLimited(
  entry: JSZip.JSZipObject,
  maxBytes: number,
  budget: { remaining: number },
): Promise<Uint8Array<ArrayBuffer>> {
  const loose = entry as unknown as { internalStream: (type: string) => ZipStreamHelper };
  const stream = loose.internalStream('uint8array');
  const chunks: Uint8Array[] = [];
  let total = 0;
  let settled = false;
  return new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
    stream.on('data', (chunk) => {
      if (settled) return;
      const bytes = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
      total += bytes.byteLength;
      budget.remaining -= bytes.byteLength;
      if (total > maxBytes || budget.remaining < 0) {
        settled = true;
        stream.pause();
        reject(new ZipEntryTooLargeError());
        return;
      }
      chunks.push(bytes);
    });
    stream.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
    stream.on('end', () => {
      if (settled) return;
      settled = true;
      const out = new Uint8Array(total);
      let offset = 0;
      for (const c of chunks) {
        out.set(c, offset);
        offset += c.byteLength;
      }
      resolve(out);
    });
    stream.resume();
  });
}

const KMZ_IMAGE_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
};

function zipEntryUncompressedSize(entry: JSZip.JSZipObject): number | undefined {
  const loose = entry as unknown as {
    uncompressedSize?: number;
    _data?: { uncompressedSize?: number };
  };
  const size = loose._data?.uncompressedSize ?? loose.uncompressedSize;
  return typeof size === 'number' && Number.isFinite(size) ? size : undefined;
}

const KMZ_IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp']);

/**
 * Reads either a .kml text file or a .kmz archive and validates its contents.
 * KMZ safety limits: compressed size, entry count, total uncompressed size,
 * per-image size/count are all capped before extraction (zip-bomb guard);
 * the KML text itself is capped again in parseKmlText.
 */
export async function importKmlOrKmzFile(file: File): Promise<KmlImportResult | KmlImportError> {
  if (file.size > MAX_KML_FILE_BYTES) return { ok: false, error: 'too_large' };
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.kmz')) {
    try {
      const zip = await JSZip.loadAsync(await file.arrayBuffer());
      const entries = Object.values(zip.files).filter((f) => !f.dir);
      if (entries.length > MAX_KMZ_ENTRIES) return { ok: false, error: 'too_large' };
      let totalUncompressed = 0;
      for (const entry of entries) {
        const size = zipEntryUncompressedSize(entry);
        if (size !== undefined) totalUncompressed += size;
        if (totalUncompressed > MAX_KMZ_UNCOMPRESSED_BYTES) {
          return { ok: false, error: 'too_large' };
        }
      }
      const kmlEntry =
        zip.file('doc.kml') ||
        entries.find((f) => f.name.toLowerCase().endsWith('.kml'));
      if (!kmlEntry) return { ok: false, error: 'invalid_kmz' };
      const kmlSize = zipEntryUncompressedSize(kmlEntry);
      if (kmlSize !== undefined && kmlSize > MAX_KML_TEXT_CHARS) {
        return { ok: false, error: 'too_large' };
      }
      // Streamed, counted decompression: aborts mid-entry when the real
      // decompressed byte count exceeds the limit (declared sizes in the
      // central directory may lie and are only a cheap pre-check above).
      const budget = { remaining: MAX_KMZ_UNCOMPRESSED_BYTES };
      const xmlBytes = await readZipEntryLimited(kmlEntry, MAX_KML_TEXT_CHARS, budget);
      const xml = new TextDecoder().decode(xmlBytes);

      const images = new Map<string, KmlIconImage>();
      for (const entry of entries) {
        if (images.size >= MAX_KMZ_IMAGES) break;
        const ext = entry.name.split('.').pop()?.toLowerCase() ?? '';
        if (!KMZ_IMAGE_EXTENSIONS.has(ext)) continue;
        const size = zipEntryUncompressedSize(entry);
        if (size !== undefined && size > MAX_KMZ_IMAGE_BYTES) continue;
        let bytes: Uint8Array<ArrayBuffer>;
        try {
          bytes = await readZipEntryLimited(entry, MAX_KMZ_IMAGE_BYTES, budget);
        } catch (err) {
          if (err instanceof ZipEntryTooLargeError) throw err;
          continue;
        }
        if (bytes.byteLength === 0) continue;
        const blob = new Blob([bytes], { type: KMZ_IMAGE_MIME[ext] ?? 'image/png' });
        const key = normalizeKmlHref(entry.name);
        const name = entry.name.split('/').pop() || entry.name;
        images.set(key, { key, name, blob });
        // Also index by bare filename so hrefs like "icon.png" match "images/icon.png".
        const base = entry.name.split('/').pop()?.toLowerCase();
        if (base && base !== key) images.set(base, { key, name, blob });
      }
      return parseKmlText(xml, { images, documentName: file.name.replace(/\.kmz$/i, '') });
    } catch (err) {
      if (err instanceof ZipEntryTooLargeError) return { ok: false, error: 'too_large' };
      return { ok: false, error: 'invalid_kmz' };
    }
  }
  const xml = await file.text();
  if (xml.length > MAX_KML_TEXT_CHARS) return { ok: false, error: 'too_large' };
  return parseKmlText(xml, { documentName: file.name.replace(/\.kml$/i, '') });
}