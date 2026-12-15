import L from "leaflet";
import {
  labelRules as protomapsLabelRules,
  leafletLayer,
  paintRules as protomapsPaintRules,
  type LabelRule,
} from "protomaps-leaflet";
import { namedFlavor } from "@protomaps/basemaps";
import type { PMTiles } from "pmtiles";
import { REGION_ATTRIBUTION, type OfflineRegionMeta } from "./offlineRegions";
// Bundled variable fonts (no network): Latin + Arabic label coverage for the
// canvas renderer. families: "Noto Sans Variable", "Noto Sans Arabic Variable".
import "@fontsource-variable/noto-sans";
import "@fontsource-variable/noto-sans-arabic";

/**
 * Leaflet side of the layered offline regions. Each region is a
 * protomaps-leaflet canvas GridLayer (vector tiles rendered locally, no
 * network). Layers stack in the order they are added: the widest/base
 * region first (bottom), details on top inside their bounds — outside a
 * detail's tiles the base canvas underneath shows through.
 *
 * A region's labels can be toggled without rebuilding the layer by
 * flipping `visible` on its label rules and re-laying-out (clearLayout),
 * which is how the base labels step aside inside a covering detail.
 */

export const REGION_FONT_STACK = '"Noto Sans Variable", "Noto Sans Arabic Variable", sans-serif';

type AnySymbolizer = Record<string, unknown> & {
  font?: unknown;
  list?: unknown[];
  symbolizer?: unknown;
};

function rewriteFontValue(font: unknown): unknown {
  if (typeof font === "string") return font.replace(/sans-serif/g, REGION_FONT_STACK);
  if (typeof font === "function") {
    const orig = font as (...args: never[]) => string;
    return (...args: never[]) => rewriteFontValue(orig(...args)) as string;
  }
  return font;
}

/** Points every label symbolizer at the bundled fonts instead of generic sans-serif. */
export function withBundledFonts(rules: LabelRule[]): LabelRule[] {
  const visit = (sym: unknown): void => {
    if (!sym || typeof sym !== "object") return;
    const s = sym as AnySymbolizer;
    const fontAttr = s.font as AnySymbolizer | undefined;
    if (fontAttr && typeof fontAttr === "object") {
      if ("font" in fontAttr) fontAttr.font = rewriteFontValue(fontAttr.font);
      else if (typeof fontAttr["family"] === "string")
        fontAttr["family"] = rewriteFontValue(fontAttr["family"]) as string;
    }
    if (Array.isArray(s.list)) s.list.forEach(visit);
    if (s.symbolizer) visit(s.symbolizer);
  };
  for (const rule of rules) visit(rule.symbolizer);
  return rules;
}

const originalLabelRules = new WeakMap<object, LabelRule[]>();

export interface RegionLeafletLayerLike {
  labelRules: LabelRule[];
  clearLayout(): void;
  rerenderTiles(): void;
  [key: string]: unknown;
}

/** Creates one region's Leaflet layer (not yet added to a map). */
export function createRegionLeafletLayer(
  meta: OfflineRegionMeta,
  pmtiles: PMTiles,
  opts: { lang: string; showSymbols: boolean; isBottom: boolean },
): L.GridLayer {
  // protomaps-leaflet resolves Leaflet from the global `L` (its ESM build
  // does not import the package), so publish ours before calling it.
  (globalThis as { L?: unknown }).L ??= L;
  const flavor = namedFlavor("light");
  const labels = withBundledFonts(protomapsLabelRules(flavor, opts.lang));
  const layer = leafletLayer({
    // protomaps-leaflet bundles pmtiles v3 types; the runtime duck-typing
    // (getZxy/getHeader) is identical in the app's v4 instance.
    url: pmtiles as never,
    paintRules: protomapsPaintRules(flavor),
    labelRules: opts.showSymbols ? labels : labels.map((r) => ({ ...r, visible: false })),
    // Only the bottom (base) region paints the opaque background fill;
    // details are transparent outside their land/water polygons so the
    // base shows at the edges with identical colours.
    ...(opts.isBottom ? { backgroundColor: flavor.background } : {}),
    attribution: REGION_ATTRIBUTION,
    bounds: [
      [meta.bounds[1], meta.bounds[0]],
      [meta.bounds[3], meta.bounds[2]],
    ],
  }) as unknown as L.GridLayer & RegionLeafletLayerLike;
  originalLabelRules.set(layer, labels);
  (layer as unknown as { regionId?: string }).regionId = meta.id;
  return layer;
}

/** Toggles a layer's labels in place (no rebuild) and re-renders its tiles. */
export function setRegionLeafletSymbolsVisible(layer: RegionLeafletLayerLike, show: boolean): void {
  const original = originalLabelRules.get(layer);
  if (!original) return;
  layer.labelRules = show ? original : original.map((r) => ({ ...r, visible: false }));
  layer.clearLayout();
  layer.rerenderTiles();
}

/**
 * Loads the bundled label fonts before canvas text is measured. Best
 * effort with a timeout: a slow font load must never block the map.
 */
export async function ensureRegionFonts(timeoutMs = 2000): Promise<void> {
  try {
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    if (!fonts?.load) return;
    const loads = Promise.all([
      fonts.load('400 12px "Noto Sans Variable"'),
      fonts.load('600 12px "Noto Sans Variable"'),
      fonts.load('400 12px "Noto Sans Arabic Variable"'),
      fonts.load('600 12px "Noto Sans Arabic Variable"'),
    ]);
    await Promise.race([loads, new Promise((resolve) => setTimeout(resolve, timeoutMs))]);
  } catch {
    /* fall back to system sans-serif */
  }
}
