import JSZip from 'jszip';
import { sanitizeMarkerSize } from './geo';
import {
  uid,
  type GeoCategory,
  type GeoPolygon,
  type GeoRoute,
  type MapBookmark,
  type MarkerIconId,
  type RouteLineStyle,
} from './dataStore';

export interface KmlImportResult {
  ok: true;
  markers: MapBookmark[];
  routes: GeoRoute[];
  polygons: GeoPolygon[];
  warnings: string[];
}

export interface KmlImportError {
  ok: false;
  error: 'empty' | 'invalid_xml' | 'not_kml' | 'no_features' | 'invalid_kmz';
  detail?: string;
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

function readExtendedData(placemark: Element): Record<string, string> {
  const map: Record<string, string> = {};
  for (const dataEl of allDescendantsByLocalName(placemark, 'Data')) {
    const key = dataEl.getAttribute('name');
    if (!key) continue;
    const val = directChildText(dataEl, 'value');
    if (val) map[key] = val;
  }
  return map;
}

/** Parses and validates KML text into TIU markers, routes, and polygons. */
export function parseKmlText(xmlText: string): KmlImportResult | KmlImportError {
  const trimmed = xmlText.trim();
  if (!trimmed) return { ok: false, error: 'empty' };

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

  // Build shared Style map (#id -> color)
  const styleColors = new Map<string, string>();
  for (const styleEl of allDescendantsByLocalName(doc, 'Style')) {
    const id = styleEl.getAttribute('id');
    if (!id) continue;
    const colorEl = firstDescendantByLocalName(styleEl, 'color');
    const hex = kmlColorToHex(colorEl?.textContent);
    if (hex) styleColors.set(`#${id}`, hex);
  }

  const placemarks = allDescendantsByLocalName(doc, 'Placemark');
  const markers: MapBookmark[] = [];
  const routes: GeoRoute[] = [];
  const polygons: GeoPolygon[] = [];
  const warnings: string[] = [];
  const now = Date.now();

  placemarks.forEach((pm, idx) => {
    const name = directChildText(pm, 'name') || `KML #${idx + 1}`;
    const description = directChildText(pm, 'description');
    const ext = readExtendedData(pm);
    const rawCat = ext['tiu_category'] as GeoCategory | undefined;
    const category: GeoCategory = rawCat && VALID_CATEGORIES.has(rawCat) ? rawCat : 'general';
    const rawIcon = ext['tiu_icon'] as MarkerIconId | undefined;
    const icon: MarkerIconId = rawIcon && VALID_ICONS.has(rawIcon) ? rawIcon : 'pin';
    const iconSize = sanitizeMarkerSize(Number(ext['tiu_icon_size']));
    const rawStyle = ext['tiu_style'] as RouteLineStyle | undefined;
    const lineStyle: RouteLineStyle = rawStyle && VALID_STYLES.has(rawStyle) ? rawStyle : 'solid';

    const inlineColor = kmlColorToHex(firstDescendantByLocalName(pm, 'color')?.textContent);
    const styleUrl = directChildText(pm, 'styleUrl');
    const color =
      (ext['tiu_color'] && /^#[0-9a-fA-F]{6}$/.test(ext['tiu_color']) ? ext['tiu_color'] : undefined) ||
      inlineColor ||
      styleColors.get(styleUrl) ||
      '#22d3ee';

    let handled = false;

    for (const ptEl of allDescendantsByLocalName(pm, 'Point')) {
      const coordsEl = firstDescendantByLocalName(ptEl, 'coordinates');
      const pts = parseCoordinateTuples(coordsEl?.textContent || '');
      const first = pts[0];
      if (first) {
        markers.push({
          id: uid('bm'),
          name,
          lat: first[0],
          lng: first[1],
          zoom: 12,
          note: description,
          category,
          icon,
          color,
          ...(iconSize !== undefined ? { iconSize } : {}),
          createdAt: now,
          updatedAt: now,
        });
        handled = true;
      } else {
        warnings.push(`${name}: invalid Point coordinates`);
      }
    }

    for (const lsEl of allDescendantsByLocalName(pm, 'LineString')) {
      const coordsEl = firstDescendantByLocalName(lsEl, 'coordinates');
      const pts = parseCoordinateTuples(coordsEl?.textContent || '');
      if (pts.length >= 2) {
        routes.push({
          id: uid('rt'),
          name,
          description,
          category,
          color,
          style: lineStyle,
          points: pts,
          createdAt: now,
          updatedAt: now,
        });
        handled = true;
      } else {
        warnings.push(`${name}: LineString needs at least 2 valid coordinates`);
      }
    }

    for (const polyEl of allDescendantsByLocalName(pm, 'Polygon')) {
      const outer = firstDescendantByLocalName(polyEl, 'outerBoundaryIs') ?? polyEl;
      const coordsEl = firstDescendantByLocalName(outer, 'coordinates');
      const pts = parseCoordinateTuples(coordsEl?.textContent || '');
      // Strip closing duplicate vertex if present
      if (pts.length >= 4) {
        const a = pts[0];
        const z = pts[pts.length - 1];
        if (a && z && Math.abs(a[0] - z[0]) < 1e-7 && Math.abs(a[1] - z[1]) < 1e-7) {
          pts.pop();
        }
      }
      if (pts.length >= 3) {
        polygons.push({
          id: uid('pg'),
          name,
          description,
          category,
          color,
          points: pts,
          createdAt: now,
          updatedAt: now,
        });
        handled = true;
      } else {
        warnings.push(`${name}: Polygon needs at least 3 valid coordinates`);
      }
    }

    if (!handled) {
      warnings.push(`${name}: unsupported or empty geometry`);
    }
  });

  if (markers.length === 0 && routes.length === 0 && polygons.length === 0) {
    return warnings[0]
      ? { ok: false, error: 'no_features', detail: warnings[0] }
      : { ok: false, error: 'no_features' };
  }

  return { ok: true, markers, routes, polygons, warnings };
}

/** Reads either a .kml text file or a .kmz archive and validates its contents. */
export async function importKmlOrKmzFile(file: File): Promise<KmlImportResult | KmlImportError> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.kmz')) {
    try {
      const zip = await JSZip.loadAsync(await file.arrayBuffer());
      const kmlEntry =
        zip.file('doc.kml') ||
        Object.values(zip.files).find((f) => !f.dir && f.name.toLowerCase().endsWith('.kml'));
      if (!kmlEntry) return { ok: false, error: 'invalid_kmz' };
      const xml = await kmlEntry.async('text');
      return parseKmlText(xml);
    } catch {
      return { ok: false, error: 'invalid_kmz' };
    }
  }
  const xml = await file.text();
  return parseKmlText(xml);
}