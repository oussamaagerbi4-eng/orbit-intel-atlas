import type { Lang } from "./i18n";

/**
 * Map report ("تقرير الخريطة") — settings, scene types and the canvas
 * composer shared by the 2D (Leaflet) and 3D (MapLibre) screens. Everything
 * is rendered locally: all text (including Arabic) is drawn with the canvas
 * text engine, which shapes RTL correctly, and the PDF embeds the composed
 * canvas image so Arabic stays correct there too.
 */

export class MapCaptureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MapCaptureError";
  }
}

export interface MapReportSettings {
  showTitle: boolean;
  showAuthor: boolean;
  showDateTime: boolean;
  showClassification: boolean;
  showMarkers: boolean;
  showRoutes: boolean;
  showZones: boolean;
  showPointsTable: boolean;
  showCoordinates: boolean;
  showNotes: boolean;
  showDistancesAreas: boolean;
  showScaleBar: boolean;
  showNorthArrow: boolean;
  showLegend: boolean;
  title: string;
  author: string;
  classification: string;
}

export type MapReportToggleKey = {
  [K in keyof MapReportSettings]: MapReportSettings[K] extends boolean ? K : never;
}[keyof MapReportSettings];

export const DEFAULT_MAP_REPORT_SETTINGS: MapReportSettings = {
  showTitle: true,
  showAuthor: true,
  showDateTime: true,
  showClassification: false,
  showMarkers: true,
  showRoutes: true,
  showZones: true,
  showPointsTable: true,
  showCoordinates: true,
  showNotes: true,
  showDistancesAreas: true,
  showScaleBar: true,
  showNorthArrow: true,
  showLegend: true,
  title: "",
  author: "",
  classification: "",
};

const BOOLEAN_KEYS = Object.keys(DEFAULT_MAP_REPORT_SETTINGS).filter(
  (k) => typeof (DEFAULT_MAP_REPORT_SETTINGS as never)[k] === "boolean",
) as MapReportToggleKey[];

/** Per-field validation for persisted report settings (older records default). */
export function sanitizeMapReportSettings(value: unknown): MapReportSettings {
  const out: MapReportSettings = { ...DEFAULT_MAP_REPORT_SETTINGS };
  if (value && typeof value === "object") {
    const rec = value as Record<string, unknown>;
    for (const k of BOOLEAN_KEYS) {
      if (typeof rec[k] === "boolean") out[k] = rec[k] as boolean;
    }
    for (const k of ["title", "author", "classification"] as const) {
      if (typeof rec[k] === "string") out[k] = rec[k];
    }
  }
  return out;
}

export type ReportPointKind = "marker" | "route" | "zone";

export interface ReportPoint {
  /** Position in scene (CSS pixel) coordinates. */
  x: number;
  y: number;
  name: string;
  lat: number;
  lng: number;
  note?: string | undefined;
  kind: ReportPointKind;
  color?: string;
  /** Preformatted distance/area label (routes/zones), shown when enabled. */
  extraLabel?: string | undefined;
  /** Preformatted event date label (markers), shown in labels/table. */
  dateLabel?: string | undefined;
}

export interface ReportLegendEntry {
  label: string;
  color: string;
}

/** A captured map (base image + drawn overlays) ready to be composed. */
export interface ReportScene {
  baseCanvas: HTMLCanvasElement;
  /** Scene size in CSS pixels (the coordinate space points use). */
  width: number;
  height: number;
  points: ReportPoint[];
  legend: ReportLegendEntry[];
  metersPerPixel: number;
  bearingDeg: number;
  attribution: string;
  /** Preformatted scale-bar label (localized by the caller). */
  scaleLabel?: string;
}

export interface ReportHeader {
  title?: string;
  author?: string;
  dateTime?: string;
  classification?: string;
}

export interface ComposeOptions {
  lang: Lang;
  settings: MapReportSettings;
  header: ReportHeader;
  /** Output scale relative to scene pixels (preview < 1, export default). */
  scale?: number;
  /** Points-table heading (localized by the caller). */
  tableTitle?: string;
  /** "+N more" line with `{count}` placeholder (localized by the caller). */
  tableMoreLabel?: string;
  /** Test hook: explicit context (jsdom has no canvas implementation). */
  ctxOverride?: CanvasRenderingContext2D;
}

/** Nice round scale-bar length (1/2/5 × 10^n meters) for a target pixel width. */
export function niceScaleBar(
  metersPerPixel: number,
  targetPx = 140,
): { meters: number; px: number } {
  if (!(metersPerPixel > 0) || !Number.isFinite(metersPerPixel)) return { meters: 0, px: 0 };
  const raw = metersPerPixel * targetPx;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / pow;
  const nice = norm >= 5 ? 5 : norm >= 2 ? 2 : 1;
  const meters = nice * pow;
  return { meters, px: meters / metersPerPixel };
}

/** Screen rotation for the north arrow: the map bearing rotated clockwise. */
export function northArrowRotationDeg(bearingDeg: number): number {
  return (((-bearingDeg % 360) + 360) % 360) + 0;
}

export interface LatLngBoundsLike {
  north: number;
  south: number;
  east: number;
  west: number;
}

/** Keeps points (lat/lng pairs) inside a bounds box, antimeridian-naive. */
export function pointsInBounds<T extends { lat: number; lng: number }>(
  points: T[],
  b: LatLngBoundsLike,
): T[] {
  return points.filter(
    (p) => p.lat <= b.north && p.lat >= b.south && p.lng <= b.east && p.lng >= b.west,
  );
}

/** Localized medium date for a YYYY-MM-DD event key (Africa/Tunis calendar). */
export function formatEventDateLabel(eventDate: string, lang: Lang): string {
  return new Intl.DateTimeFormat(lang === "ar" ? "ar-TN" : "fr-FR", {
    dateStyle: "medium",
    timeZone: "Africa/Tunis",
  }).format(new Date(`${eventDate}T12:00:00+01:00`));
}

export function formatReportCoords(lat: number, lng: number): string {
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

const INK = "#111827";
const MUTED = "#4b5563";
const MAX_TABLE_ROWS = 60;

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.arcTo(x + w, y, x + w, y + rad, rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.arcTo(x + w, y + h, x + w - rad, y + h, rad);
  ctx.lineTo(x + rad, y + h);
  ctx.arcTo(x, y + h, x, y + h - rad, rad);
  ctx.lineTo(x, y + rad);
  ctx.arcTo(x, y, x + rad, y, rad);
  ctx.closePath();
}

function truncateToWidth(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  const ellipsis = "…";
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(text.slice(0, mid) + ellipsis).width <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return text.slice(0, lo) + ellipsis;
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [text];
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const trial = current ? `${current} ${word}` : word;
    if (current && ctx.measureText(trial).width > maxWidth) {
      lines.push(current);
      current = word;
    } else {
      current = trial;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Composes the final report canvas: white page, optional header lines, the
 * captured map (with always-on attribution), point labels, legend, north
 * arrow, scale bar, and the points table. All text goes through the canvas
 * text engine, so Arabic shaping/RTL is correct in PNG and PDF alike.
 */
export function composeReportCanvas(
  scene: ReportScene,
  opts: ComposeOptions,
  target?: HTMLCanvasElement,
): HTMLCanvasElement {
  const { lang, settings, header } = opts;
  const rtl = lang === "ar";
  const scale = opts.scale ?? Math.min(2.5, Math.max(1, 1600 / Math.max(1, scene.width)));
  const pad = 24;
  const contentW = scene.width;

  const canvas = target ?? document.createElement("canvas");
  const ctx = (opts.ctxOverride ?? canvas.getContext("2d")) as CanvasRenderingContext2D;
  if (!ctx) throw new MapCaptureError("Canvas 2D context unavailable");

  // Header lines (resolved texts; undefined/empty lines are skipped).
  const headerLines: Array<{ text: string; size: number; weight: string; color: string }> = [];
  if (settings.showTitle && header.title)
    headerLines.push({ text: header.title, size: 24, weight: "bold", color: INK });
  if (settings.showAuthor && header.author)
    headerLines.push({ text: header.author, size: 14, weight: "normal", color: MUTED });
  if (settings.showDateTime && header.dateTime)
    headerLines.push({ text: header.dateTime, size: 13, weight: "normal", color: MUTED });
  if (settings.showClassification && header.classification)
    headerLines.push({ text: header.classification, size: 13, weight: "bold", color: "#b91c1c" });

  // Measure header height first (wrapping depends on font metrics).
  ctx.save();
  ctx.scale(scale, scale);
  const headerWrapped: Array<{ lines: string[]; size: number; weight: string; color: string }> = [];
  let headerH = 0;
  for (const line of headerLines) {
    ctx.font = `${line.weight} ${line.size}px Inter, Cairo, sans-serif`;
    const wrapped = wrapText(ctx, line.text, contentW - 8);
    headerWrapped.push({ ...line, lines: wrapped });
    headerH += wrapped.length * (line.size + 6) + 2;
  }
  if (headerWrapped.length > 0) headerH += 10;

  // Points table sizing.
  const tableRows = settings.showPointsTable ? scene.points : [];
  const shownRows = tableRows.slice(0, MAX_TABLE_ROWS);
  const extraRows = tableRows.length - shownRows.length;
  const rowH = 20;
  let tableH = 0;
  if (settings.showPointsTable && tableRows.length > 0) {
    tableH = 26 + shownRows.length * rowH + (extraRows > 0 ? rowH : 0) + 8;
  }

  const mapY = pad + headerH;
  const totalW = contentW + pad * 2;
  const totalH = mapY + scene.height + tableH + pad + 22; // + attribution line room handled inside map strip

  canvas.width = Math.round(totalW * scale);
  canvas.height = Math.round(totalH * scale);
  ctx.setTransform(scale, 0, 0, scale, 0, 0);

  // Page background.
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, totalW, totalH);

  const textX = rtl ? pad + contentW : pad;
  ctx.textAlign = rtl ? "right" : "left";
  ctx.direction = rtl ? "rtl" : "ltr";
  ctx.textBaseline = "top";

  // Header.
  let hy = pad;
  for (const line of headerWrapped) {
    ctx.font = `${line.weight} ${line.size}px Inter, Cairo, sans-serif`;
    ctx.fillStyle = line.color;
    for (const part of line.lines) {
      ctx.fillText(part, textX, hy);
      hy += line.size + 6;
    }
    hy += 2;
  }
  if (headerWrapped.length > 0) {
    ctx.strokeStyle = "#d1d5db";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad, hy - 4);
    ctx.lineTo(pad + contentW, hy - 4);
    ctx.stroke();
  }

  // Map image.
  ctx.drawImage(scene.baseCanvas, pad, mapY, scene.width, scene.height);
  ctx.strokeStyle = "#9ca3af";
  ctx.lineWidth = 1;
  ctx.strokeRect(pad, mapY, scene.width, scene.height);

  const attrH = 20;
  const mapBottom = mapY + scene.height;

  // Point labels (coordinates / notes / distances-areas per toggles).
  const kindEnabled = (kind: ReportPoint["kind"]) =>
    kind === "marker"
      ? settings.showMarkers
      : kind === "route"
        ? settings.showRoutes
        : settings.showZones;
  ctx.font = "11px Inter, Cairo, sans-serif";
  for (const p of scene.points) {
    if (!kindEnabled(p.kind)) continue;
    const lines: Array<{ text: string; ltr?: boolean }> = [];
    if (settings.showNotes) {
      lines.push({ text: p.name });
      if (p.note) lines.push({ text: p.note });
      if (p.dateLabel) lines.push({ text: p.dateLabel });
    }
    if (settings.showDistancesAreas && p.extraLabel) lines.push({ text: p.extraLabel });
    if (settings.showCoordinates) lines.push({ text: formatReportCoords(p.lat, p.lng), ltr: true });
    if (lines.length === 0) continue;

    const maxW = Math.max(...lines.map((l) => ctx.measureText(l.text).width));
    const boxW = maxW + 12;
    const boxH = lines.length * 15 + 8;
    let bx = pad + p.x + 10;
    let by = mapY + p.y - boxH - 8;
    if (bx + boxW > pad + contentW) bx = pad + p.x - boxW - 10;
    if (by < mapY + 4) by = mapY + p.y + 10;
    ctx.fillStyle = "rgba(255,255,255,0.88)";
    rr(ctx, bx, by, boxW, boxH, 6);
    ctx.fill();
    ctx.strokeStyle = "rgba(107,114,128,0.6)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.textAlign = "left";
    lines.forEach((line, i) => {
      ctx.direction = line.ltr ? "ltr" : rtl ? "rtl" : "ltr";
      ctx.textAlign = line.ltr ? "left" : rtl ? "right" : "left";
      const tx = line.ltr || !rtl ? bx + 6 : bx + boxW - 6;
      ctx.fillText(line.text, tx, by + 4 + i * 15);
    });
    ctx.direction = rtl ? "rtl" : "ltr";
    ctx.textAlign = rtl ? "right" : "left";
  }

  // Legend (inside map, end corner, above the attribution strip).
  if (settings.showLegend && scene.legend.length > 0) {
    ctx.font = "12px Inter, Cairo, sans-serif";
    const labelW = Math.max(...scene.legend.map((e) => ctx.measureText(e.label).width));
    const boxW = labelW + 44;
    const boxH = scene.legend.length * 20 + 14;
    const bx = rtl ? pad + 10 : pad + contentW - boxW - 10;
    const by = mapBottom - attrH - boxH - 10;
    ctx.fillStyle = "rgba(255,255,255,0.9)";
    rr(ctx, bx, by, boxW, boxH, 8);
    ctx.fill();
    ctx.strokeStyle = "rgba(107,114,128,0.6)";
    ctx.stroke();
    scene.legend.forEach((entry, i) => {
      const ly = by + 8 + i * 20;
      ctx.fillStyle = entry.color;
      ctx.fillRect(bx + 8, ly + 2, 16, 10);
      ctx.fillStyle = INK;
      ctx.direction = rtl ? "rtl" : "ltr";
      ctx.textAlign = rtl ? "right" : "left";
      const tx = rtl ? bx + boxW - 30 : bx + 30;
      ctx.fillText(entry.label, tx, ly);
    });
    ctx.direction = rtl ? "rtl" : "ltr";
    ctx.textAlign = rtl ? "right" : "left";
  }

  // North arrow (inside map, start-top corner).
  if (settings.showNorthArrow) {
    const cx = pad + (rtl ? contentW - 26 : 26);
    const cy = mapY + 26;
    ctx.fillStyle = "rgba(255,255,255,0.9)";
    ctx.beginPath();
    ctx.arc(cx, cy, 17, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(107,114,128,0.7)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((northArrowRotationDeg(scene.bearingDeg) * Math.PI) / 180);
    ctx.fillStyle = "#b91c1c";
    ctx.beginPath();
    ctx.moveTo(0, -11);
    ctx.lineTo(5, 4);
    ctx.lineTo(0, 1);
    ctx.lineTo(-5, 4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = INK;
    ctx.font = "bold 9px Inter, Cairo, sans-serif";
    ctx.textAlign = "center";
    ctx.direction = "ltr";
    ctx.fillText("N", cx, cy + 5);
    ctx.textAlign = rtl ? "right" : "left";
    ctx.direction = rtl ? "rtl" : "ltr";
  }

  // Scale bar (inside map, start corner above attribution).
  if (settings.showScaleBar) {
    const { meters, px } = niceScaleBar(scene.metersPerPixel);
    if (meters > 0) {
      const label = scene.scaleLabel ?? `${meters} m`;
      const bx = pad + 10;
      const by = mapBottom - attrH - 18;
      const half = px / 2;
      ctx.font = "11px Inter, Cairo, sans-serif";
      ctx.fillStyle = "rgba(255,255,255,0.9)";
      rr(ctx, bx - 6, by - 16, px + 12, 30, 6);
      ctx.fill();
      ctx.fillStyle = INK;
      ctx.textAlign = rtl ? "right" : "left";
      ctx.direction = rtl ? "rtl" : "ltr";
      ctx.fillText(label, bx, by - 14);
      ctx.fillStyle = "#111827";
      ctx.fillRect(bx, by, half, 5);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(bx + half, by, half, 5);
      ctx.strokeStyle = "#111827";
      ctx.lineWidth = 1;
      ctx.strokeRect(bx, by, px, 5);
      ctx.beginPath();
      ctx.moveTo(bx + half, by);
      ctx.lineTo(bx + half, by + 5);
      ctx.stroke();
    }
  }

  // Attribution — always included, inside the map bottom strip.
  ctx.fillStyle = "rgba(17,24,39,0.72)";
  ctx.fillRect(pad, mapBottom - attrH, contentW, attrH);
  ctx.fillStyle = "#ffffff";
  ctx.font = "11px Inter, Cairo, sans-serif";
  ctx.direction = "ltr";
  ctx.textAlign = "left";
  ctx.fillText(
    truncateToWidth(ctx, scene.attribution, contentW - 16),
    pad + 8,
    mapBottom - attrH + 4,
  );
  ctx.direction = rtl ? "rtl" : "ltr";
  ctx.textAlign = rtl ? "right" : "left";

  // Points table below the map.
  if (settings.showPointsTable && tableRows.length > 0) {
    let ty = mapBottom + 14;
    ctx.font = "bold 15px Inter, Cairo, sans-serif";
    ctx.fillStyle = INK;
    if (opts.tableTitle) {
      ctx.fillText(truncateToWidth(ctx, opts.tableTitle, contentW - 8), textX, ty);
      ty += 24;
    }
    ctx.font = "12px Inter, Cairo, sans-serif";
    for (const row of shownRows) {
      let line = `${row.name} — ${formatReportCoords(row.lat, row.lng)}`;
      if (row.dateLabel) line += ` · ${row.dateLabel}`;
      if (row.extraLabel) line += ` · ${row.extraLabel}`;
      if (row.note) line += ` · ${row.note}`;
      ctx.direction = rtl ? "rtl" : "ltr";
      ctx.textAlign = rtl ? "right" : "left";
      ctx.fillStyle = INK;
      ctx.fillText(truncateToWidth(ctx, line, contentW - 8), textX, ty + 3);
      ty += rowH;
    }
    if (extraRows > 0 && opts.tableMoreLabel) {
      ctx.fillStyle = MUTED;
      ctx.fillText(opts.tableMoreLabel.replace("{count}", String(extraRows)), textX, ty + 3);
    }
  }

  ctx.restore();
  return canvas;
}

/**
 * Loads the bundled Cairo/Inter faces used by the report canvas so exports
 * never fall back to a system font. Safe no-op when fonts already loaded
 * or the FontFace API is unavailable (the stack still renders).
 */
export async function ensureReportFonts(): Promise<void> {
  try {
    await Promise.all([
      document.fonts.load("400 16px Inter"),
      document.fonts.load("700 16px Inter"),
      document.fonts.load("400 16px Cairo"),
      document.fonts.load("700 16px Cairo"),
    ]);
  } catch {
    /* best-effort: preview/export fall back to the font stack */
  }
}

/** Renders the composed canvas to a PNG blob; throws MapCaptureError if tainted. */
export function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new MapCaptureError("PNG encoding failed"));
      }, "image/png");
    } catch {
      reject(new MapCaptureError("Canvas is tainted by cross-origin map tiles"));
    }
  });
}

/**
 * Builds a one-page PDF embedding the composed report canvas as an image.
 * Text is already shaped/rendered into the image by the canvas engine, so
 * Arabic stays correct without font embedding.
 */
export async function canvasToPdfBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  const { jsPDF } = await import("jspdf");
  const landscape = canvas.width >= canvas.height;
  const doc = new jsPDF({ orientation: landscape ? "landscape" : "portrait", unit: "mm" });
  const pageW = landscape ? 297 : 210;
  const pageH = landscape ? 210 : 297;
  const margin = 10;
  const ratio = canvas.height / canvas.width;
  const imgW = pageW - margin * 2;
  let imgH = imgW * ratio;
  const availH = pageH - margin * 2;
  let imgW2 = imgW;
  if (imgH > availH) {
    imgH = availH;
    imgW2 = imgH / ratio;
  }
  doc.addImage(canvas.toDataURL("image/jpeg", 0.92), "JPEG", margin, margin, imgW2, imgH);
  return doc.output("blob");
}

/** Saves via the Android share sheet in the APK, anchor download on web. */
export async function downloadBlob(blob: Blob, filename: string): Promise<void> {
  const { downloadBlob: saveEverywhere } = await import("./nativeSave");
  await saveEverywhere(blob, filename);
}
