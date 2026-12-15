import type { Map as LeafletMap, Point as LeafletPoint } from "leaflet";
import {
  effectiveMarkerStyle,
  formatArea,
  formatDistance,
  polygonAreaSqMeters,
  routeDistance,
} from "./geo";
import { circleArea, isVisible } from "./geo3d";
import type {
  AreaUnitPreference,
  DistanceUnitPreference,
  GeoCircle,
  GeoFolder,
  GeoPolygon,
  GeoRoute,
  MapBookmark,
} from "./dataStore";
import type { Lang } from "./i18n";
import { MapCaptureError, formatEventDateLabel, type ReportPoint } from "./mapReport";

/**
 * Captures for the map report. All rendering is local: Leaflet tiles are
 * stitched from the already-loaded tile <img> elements and the canvas tiles
 * of offline region layers (cross-origin taint is detected and reported,
 * never a silent blank), vectors are drawn from the data model, and
 * MapLibre is screenshotted from its WebGL canvas.
 */

export interface OverlayToggles {
  markers: boolean;
  routes: boolean;
  zones: boolean;
}

/** Meters per screen pixel at the map center (2D, any fractional zoom). */
export function leafletMetersPerPixel(map: LeafletMap): number {
  const center = map.getCenter();
  const p0 = map.latLngToContainerPoint(center);
  const east = map.containerPointToLatLng({ x: p0.x + 100, y: p0.y } as unknown as LeafletPoint);
  const d = map.distance(center, east);
  return d > 0 ? d / 100 : 0;
}

/**
 * Stitches the currently loaded Leaflet tiles (and image overlays) into a
 * canvas at up to 2× container resolution. The returned canvas carries a
 * pre-applied scale transform — draw overlays in CSS pixels afterwards.
 * Throws MapCaptureError when tiles are missing/not loaded or the canvas
 * is tainted by cross-origin tiles without CORS.
 */
export function captureLeafletBaseCanvas(
  map: LeafletMap,
  container: HTMLElement,
): HTMLCanvasElement {
  void map;
  const w = container.clientWidth;
  const h = container.clientHeight;
  if (!w || !h) throw new MapCaptureError("Map has no visible size");
  const scale = Math.min(2, 2400 / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new MapCaptureError("Canvas 2D context unavailable");
  ctx.scale(scale, scale);

  const crect = container.getBoundingClientRect();
  // DOM order is render order (base tiles first, region canvases on top),
  // so stitching in query order composites the layers correctly.
  const tiles = Array.from(
    container.querySelectorAll<HTMLImageElement | HTMLCanvasElement>(
      "img.leaflet-tile, canvas.leaflet-tile, .leaflet-image-layer img",
    ),
  );
  if (tiles.length === 0) throw new MapCaptureError("No map tiles are loaded");

  for (const tile of tiles) {
    const sourceWidth = tile instanceof HTMLCanvasElement ? tile.width : tile.naturalWidth;
    const loaded = tile instanceof HTMLCanvasElement ? sourceWidth > 0 : tile.complete;
    if (!loaded || sourceWidth === 0) {
      throw new MapCaptureError("Some map tiles have not loaded yet");
    }
    const r = tile.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    const x = r.left - crect.left;
    const y = r.top - crect.top;
    // Clip the tile to the visible container rect.
    const dx = Math.max(0, x);
    const dy = Math.max(0, y);
    const dw = Math.min(x + r.width, w) - dx;
    const dh = Math.min(y + r.height, h) - dy;
    if (dw <= 0 || dh <= 0) continue;
    const sourceHeight = tile instanceof HTMLCanvasElement ? tile.height : tile.naturalHeight;
    const sx = ((dx - x) / r.width) * sourceWidth;
    const sy = ((dy - y) / r.height) * sourceHeight;
    const sw = (dw / r.width) * sourceWidth;
    const sh = (dh / r.height) * sourceHeight;
    ctx.drawImage(tile, sx, sy, sw, sh, dx, dy, dw, dh);
  }

  // Taint probe: reading pixels throws when tiles lacked CORS headers.
  try {
    canvas.toDataURL();
  } catch {
    throw new MapCaptureError("Map tiles cannot be captured (cross-origin without CORS)");
  }
  return canvas;
}

export interface LeafletReportData {
  bookmarks: MapBookmark[];
  routes: GeoRoute[];
  polygons: GeoPolygon[];
  circles: GeoCircle[];
  folders: GeoFolder[];
}

/**
 * Draws markers/routes/zones (per toggles) onto a Leaflet base canvas whose
 * context is already scaled to CSS pixels, and returns the projected
 * report points (viewport-filtered) for labels and the points table.
 */
export function drawLeafletOverlays(
  ctx: CanvasRenderingContext2D,
  map: LeafletMap,
  data: LeafletReportData,
  toggles: OverlayToggles,
  lang: Lang,
  distanceUnit: DistanceUnitPreference = "auto",
  areaUnit: AreaUnitPreference = "auto",
  photoImages?: Map<string, HTMLImageElement>,
): ReportPoint[] {
  const size = map.getSize();
  const points: ReportPoint[] = [];
  const project = (lat: number, lng: number) => {
    const p = map.latLngToContainerPoint([lat, lng]);
    return { x: p.x, y: p.y };
  };
  const inView = (x: number, y: number, padPx = 60) =>
    x >= -padPx && y >= -padPx && x <= size.x + padPx && y <= size.y + padPx;

  if (toggles.routes) {
    for (const r of data.routes) {
      if (!isVisible(r, data.folders) || r.points.length < 2) continue;
      const pts = r.points.map(([lat, lng]) => project(lat, lng));
      if (!pts.some((p) => inView(p.x, p.y))) continue;
      ctx.save();
      ctx.beginPath();
      pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 3;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      if (r.style === "dashed") ctx.setLineDash([10, 7]);
      else if (r.style === "dotted") ctx.setLineDash([1, 7]);
      ctx.stroke();
      ctx.restore();
      const first = r.points[0]!;
      const fp = pts[0]!;
      points.push({
        x: fp.x,
        y: fp.y,
        name: r.name,
        lat: first[0],
        lng: first[1],
        kind: "route",
        color: r.color,
        extraLabel: formatDistance(routeDistance(r.points), lang, distanceUnit),
      });
    }
  }

  if (toggles.zones) {
    for (const p of data.polygons) {
      if (!isVisible(p, data.folders) || p.points.length < 3) continue;
      const pts = p.points.map(([lat, lng]) => project(lat, lng));
      if (!pts.some((pt) => inView(pt.x, pt.y))) continue;
      ctx.save();
      ctx.beginPath();
      pts.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
      ctx.closePath();
      ctx.globalAlpha = 0.18;
      ctx.fillStyle = p.color;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
      const lat = p.points.reduce((s, q) => s + q[0], 0) / p.points.length;
      const lng = p.points.reduce((s, q) => s + q[1], 0) / p.points.length;
      const c = project(lat, lng);
      points.push({
        x: c.x,
        y: c.y,
        name: p.name,
        lat,
        lng,
        kind: "zone",
        color: p.color,
        extraLabel: formatArea(polygonAreaSqMeters(p.points), lang, areaUnit),
      });
    }
    const mpp = leafletMetersPerPixel(map);
    for (const c of data.circles) {
      if (!isVisible(c, data.folders)) continue;
      const center = project(c.center[0], c.center[1]);
      if (!inView(center.x, center.y)) continue;
      ctx.save();
      ctx.beginPath();
      ctx.arc(center.x, center.y, mpp > 0 ? c.radius / mpp : 0, 0, Math.PI * 2);
      ctx.globalAlpha = 0.18;
      ctx.fillStyle = c.color;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = c.color;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
      points.push({
        x: center.x,
        y: center.y,
        name: c.name,
        lat: c.center[0],
        lng: c.center[1],
        kind: "zone",
        color: c.color,
        extraLabel: formatArea(circleArea(c.radius), lang, areaUnit),
      });
    }
  }

  if (toggles.markers) {
    for (const b of data.bookmarks) {
      if (!isVisible(b, data.folders)) continue;
      const p = project(b.lat, b.lng);
      if (!inView(p.x, p.y)) continue;
      const ms = effectiveMarkerStyle(b);
      const color = ms.color;
      ctx.save();
      const photoImg = photoImages?.get(b.id);
      if (photoImg) {
        // Circular photo crop at the marker's configured size.
        ctx.beginPath();
        ctx.arc(p.x, p.y, ms.size / 2, 0, Math.PI * 2);
        ctx.clip();
        const side = Math.min(photoImg.naturalWidth, photoImg.naturalHeight);
        ctx.drawImage(
          photoImg,
          (photoImg.naturalWidth - side) / 2,
          (photoImg.naturalHeight - side) / 2,
          side,
          side,
          p.x - ms.size / 2,
          p.y - ms.size / 2,
          ms.size,
          ms.size,
        );
        ctx.restore();
        ctx.save();
        ctx.beginPath();
        ctx.arc(p.x, p.y, ms.size / 2, 0, Math.PI * 2);
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = "#ffffff";
        ctx.stroke();
        ctx.restore();
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, ms.size / 2, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = "#ffffff";
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(2, Math.round((ms.size * 3) / 28)), 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
        ctx.restore();
      }
      points.push({
        x: p.x,
        y: p.y,
        name: b.name,
        lat: b.lat,
        lng: b.lng,
        note: b.note || undefined,
        dateLabel: b.eventDate ? formatEventDateLabel(b.eventDate, lang) : undefined,
        kind: "marker",
        color,
      });
    }
  }

  return points;
}

export interface MapLibreLike {
  getCanvas: () => HTMLCanvasElement;
  triggerRepaint: () => void;
  once: (type: string, listener: () => void) => unknown;
}

/**
 * Screenshots a MapLibre canvas while `prepare` applies the report's
 * layer-visibility choices; `restore` (returned by prepare) always runs
 * afterwards. Throws MapCaptureError when the GL canvas cannot be read
 * (tainted/blank) instead of silently producing a blank map.
 */
export async function captureMapLibreCanvas(
  map: MapLibreLike,
  prepare: () => Promise<() => void>,
): Promise<HTMLCanvasElement> {
  let restore: (() => void) | undefined;
  try {
    restore = await prepare();
    await new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (!done) {
          done = true;
          resolve();
        }
      };
      try {
        map.once("render", finish);
      } catch {
        /* fall through to the timeout */
      }
      map.triggerRepaint();
      window.setTimeout(finish, 900);
    });
    const src = map.getCanvas();
    if (!src.width || !src.height) throw new MapCaptureError("Map canvas is empty");
    const copy = document.createElement("canvas");
    copy.width = src.width;
    copy.height = src.height;
    const ctx = copy.getContext("2d");
    if (!ctx) throw new MapCaptureError("Canvas 2D context unavailable");
    ctx.drawImage(src, 0, 0);
    try {
      copy.toDataURL();
    } catch {
      throw new MapCaptureError("Map canvas cannot be captured (cross-origin tiles without CORS)");
    }
    // Blank-canvas guard: a captured frame with no opaque pixels is the
    // classic preserveDrawingBuffer failure — surface it, never ship blank.
    try {
      const px = ctx.getImageData(0, 0, copy.width, copy.height).data;
      let opaque = 0;
      for (let i = 3; i < px.length; i += 4 * 997) {
        const alpha = px[i];
        if (alpha !== undefined && alpha > 0) opaque += 1;
      }
      if (opaque === 0)
        throw new MapCaptureError("Map rendered blank (tiles may still be loading)");
    } catch (err) {
      if (err instanceof MapCaptureError) throw err;
      throw new MapCaptureError("Map canvas cannot be read");
    }
    return copy;
  } finally {
    restore?.();
  }
}
