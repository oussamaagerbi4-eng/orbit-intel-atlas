import { layers as basemapLayers, LIGHT } from "@protomaps/basemaps";
import { Protocol, type PMTiles } from "pmtiles";
import type { LayerSpecification, SourceSpecification } from "maplibre-gl";
import {
  REGION_ATTRIBUTION,
  isRasterRegion,
  regionSymbolsVisible,
  satelliteAttributionForRegion,
  sortRegionsForStacking,
  type OfflineRegionMeta,
} from "./offlineRegions";

/**
 * MapLibre side of the layered offline regions: one `pmtiles://` vector
 * source per imported region, styled with the bundled Protomaps basemap
 * layers (glyphs/sprite are local files, see Geo3DScreen's style). Sources
 * stack widest-first; only the bottom region paints a background layer so
 * detail rectangles never show a mismatched fill over the base — outside a
 * detail's tiles the base underneath shows through unchanged.
 */

export const REGION_SOURCE_PREFIX = "region:";

export function regionSourceId(id: string): string {
  return `${REGION_SOURCE_PREFIX}${id}`;
}

export function regionTileUrl(id: string): string {
  return `pmtiles://${id}/{z}/{x}/{y}`;
}

/** Minimal map surface used here (real MapLibre maps satisfy it structurally). */
export interface RegionMapLike {
  getStyle(): { layers?: Array<{ id: string; type?: string; source?: string }> } | undefined;
  getLayer(id: string): unknown;
  getSource(id: string): unknown;
  addSource(id: string, source: SourceSpecification): void;
  removeSource(id: string): void;
  addLayer(layer: LayerSpecification, beforeId?: string): void;
  removeLayer(id: string): void;
  setLayoutProperty(layerId: string, name: string, value: unknown): void;
  setPaintProperty?(layerId: string, name: string, value: unknown): void;
}

export interface RegionMapLibreEntry {
  meta: OfflineRegionMeta;
  pmtiles: PMTiles;
}

/**
 * Bundled basemap layers for one region, ids namespaced per region.
 * `isBottom` regions (the widest/base archive) keep the opaque background
 * layer; detail regions skip it so their tile rectangle never masks the
 * base map underneath at the edges.
 */
export function buildRegionStyleLayers(
  meta: OfflineRegionMeta,
  opts: { lang: string; isBottom: boolean },
): LayerSpecification[] {
  const sourceId = regionSourceId(meta.id);
  const generated = basemapLayers(sourceId, LIGHT, { lang: opts.lang });
  const out: LayerSpecification[] = [];
  for (const layer of generated) {
    if (!opts.isBottom && layer.type === "background") continue;
    out.push({ ...layer, id: `${meta.id}:${layer.id}` } as LayerSpecification);
  }
  return out;
}

let liveVectorIds = new Set<string>();
let liveSatelliteIds = new Set<string>();

let activeProtocol: Protocol | null = null;
let protocolRegistered = false;

function ensureRegionProtocol(maplibregl: {
  addProtocol(name: string, fn: unknown): void;
  removeProtocol?(name: string): void;
}): Protocol {
  if (!activeProtocol) activeProtocol = new Protocol();
  if (!protocolRegistered) {
    try {
      maplibregl.addProtocol("pmtiles", activeProtocol.tile);
    } catch {
      // Another owner (the PMTiles spike screen) registered first: replace it.
      try {
        maplibregl.removeProtocol?.("pmtiles");
        maplibregl.addProtocol("pmtiles", activeProtocol.tile);
      } catch {
        /* protocol unavailable; region sources will simply not load */
      }
    }
    protocolRegistered = true;
  }
  return activeProtocol;
}

/**
 * Reconciles the map's region sources/layers with the current entries:
 * removes sources for deleted/hidden regions, adds new ones below
 * `beforeId` (Geo3D's first user layer) in stacking order.
 */
export function syncRegionsToMapLibre(
  map: RegionMapLike,
  maplibregl: {
    addProtocol(name: string, fn: unknown): void;
    removeProtocol?(name: string): void;
  },
  entries: RegionMapLibreEntry[],
  opts: { lang: string; beforeId?: string },
): void {
  if (typeof map.getStyle !== "function" || typeof map.addSource !== "function") return;
  const protocol = ensureRegionProtocol(maplibregl);
  const sorted = sortRegionsForStacking(entries.map((e) => e.meta));
  const byId = new Map(entries.map((e) => [e.meta.id, e]));
  const desired = sorted
    .map((meta) => byId.get(meta.id))
    .filter((e): e is RegionMapLibreEntry => Boolean(e));

  for (const entry of desired) protocol.add(entry.pmtiles);
  const desiredIds = new Set(desired.map((e) => e.meta.id));
  liveVectorIds = desiredIds;
  for (const key of [...protocol.tiles.keys()]) {
    if (!desiredIds.has(key) && !liveSatelliteIds.has(key)) protocol.tiles.delete(key);
  }

  const styleLayers = map.getStyle()?.layers ?? [];
  const regionLayers = styleLayers.filter(
    (l) => typeof l.source === "string" && l.source.startsWith(REGION_SOURCE_PREFIX),
  );
  const staleSources = new Set<string>();
  for (const layer of regionLayers) {
    const sourceId = layer.source as string;
    const regionId = sourceId.slice(REGION_SOURCE_PREFIX.length);
    if (!desiredIds.has(regionId)) {
      map.removeLayer(layer.id);
      staleSources.add(sourceId);
    }
  }
  for (const sourceId of staleSources) {
    try {
      map.removeSource(sourceId);
    } catch {
      /* source already gone */
    }
  }

  const beforeId = opts.beforeId && map.getLayer(opts.beforeId) ? opts.beforeId : undefined;
  desired.forEach((entry, index) => {
    const { meta } = entry;
    const sourceId = regionSourceId(meta.id);
    if (!map.getSource(sourceId)) {
      map.addSource(sourceId, {
        type: "vector",
        tiles: [regionTileUrl(meta.id)],
        // The archive only contains tiles inside its header bounds; telling
        // MapLibre avoids requesting (and 404ing) tiles outside the area.
        bounds: meta.bounds,
        minzoom: meta.minZoom,
        maxzoom: meta.maxZoom,
        attribution: REGION_ATTRIBUTION,
      } as SourceSpecification);
    }
    const existingIds = new Set((map.getStyle()?.layers ?? []).map((l) => l.id));
    for (const layer of buildRegionStyleLayers(meta, {
      lang: opts.lang,
      isBottom: index === 0,
    })) {
      if (!existingIds.has(layer.id)) map.addLayer(layer, beforeId);
    }
  });
}

/**
 * Shows/hides each region's symbol (label) layers for the current camera:
 * a base region's labels step aside only while the camera center is inside
 * a covering detail region at/above its minZoom.
 */
export function applyRegionSymbolVisibility(
  map: RegionMapLike,
  visibleRegions: OfflineRegionMeta[],
  center: { lat: number; lng: number } | null,
  zoom: number,
): void {
  if (typeof map.getStyle !== "function") return;
  const byId = new Map(visibleRegions.map((r) => [r.id, r]));
  for (const layer of map.getStyle()?.layers ?? []) {
    if (layer.type !== "symbol") continue;
    if (typeof layer.source !== "string" || !layer.source.startsWith(REGION_SOURCE_PREFIX))
      continue;
    const meta = byId.get(layer.source.slice(REGION_SOURCE_PREFIX.length));
    if (!meta) continue;
    const show = regionSymbolsVisible(meta, visibleRegions, center, zoom);
    try {
      map.setLayoutProperty(layer.id, "visibility", show ? "visible" : "none");
    } catch {
      /* layer removed mid-sync */
    }
  }
}

export const SATELLITE_SOURCE_PREFIX = "satellite:";

export function satelliteSourceId(id: string): string {
  return `${SATELLITE_SOURCE_PREFIX}${id}`;
}

export function satelliteLayerId(id: string): string {
  return `${id}:satellite`;
}

/**
 * Reconciles raster satellite sources/layers (one per visible raster
 * region) below `beforeId`. The source maxzoom is the archive's own max
 * zoom: MapLibre overzooms those tiles smoothly beyond it (the app shows a
 * "limited detail" notice there). Opacity is applied on every sync.
 */
export function syncSatelliteToMapLibre(
  map: RegionMapLike,
  maplibregl: {
    addProtocol(name: string, fn: unknown): void;
    removeProtocol?(name: string): void;
  },
  entries: RegionMapLibreEntry[],
  opts: { beforeId?: string },
): void {
  if (typeof map.getStyle !== "function" || typeof map.addSource !== "function") return;
  const protocol = ensureRegionProtocol(maplibregl);
  const desired = entries
    .filter((e) => isRasterRegion(e.meta) && e.meta.visible)
    .slice()
    .sort((a, b) => a.meta.importedAt - b.meta.importedAt);
  for (const entry of desired) protocol.add(entry.pmtiles);
  const desiredIds = new Set(desired.map((e) => e.meta.id));
  liveSatelliteIds = desiredIds;
  for (const key of [...protocol.tiles.keys()]) {
    if (!desiredIds.has(key) && !liveVectorIds.has(key)) protocol.tiles.delete(key);
  }

  const styleLayers = map.getStyle()?.layers ?? [];
  const staleSources = new Set<string>();
  for (const layer of styleLayers) {
    if (typeof layer.source !== "string" || !layer.source.startsWith(SATELLITE_SOURCE_PREFIX))
      continue;
    const regionId = layer.source.slice(SATELLITE_SOURCE_PREFIX.length);
    if (!desiredIds.has(regionId)) {
      map.removeLayer(layer.id);
      staleSources.add(layer.source);
    }
  }
  for (const sourceId of staleSources) {
    try {
      map.removeSource(sourceId);
    } catch {
      /* source already gone */
    }
  }

  const beforeId = opts.beforeId && map.getLayer(opts.beforeId) ? opts.beforeId : undefined;
  for (const entry of desired) {
    const { meta } = entry;
    const sourceId = satelliteSourceId(meta.id);
    const layerId = satelliteLayerId(meta.id);
    const opacity = meta.opacity ?? 1;
    if (!map.getSource(sourceId)) {
      map.addSource(sourceId, {
        type: "raster",
        tiles: [regionTileUrl(meta.id)],
        tileSize: 256,
        bounds: meta.bounds,
        minzoom: meta.minZoom,
        maxzoom: meta.maxZoom,
        attribution: satelliteAttributionForRegion(meta),
      } as SourceSpecification);
    }
    if (!map.getLayer(layerId)) {
      map.addLayer(
        {
          id: layerId,
          type: "raster",
          source: sourceId,
          paint: { "raster-opacity": opacity, "raster-resampling": "linear" },
        } as LayerSpecification,
        beforeId,
      );
    } else if (typeof map.setPaintProperty === "function") {
      try {
        map.setPaintProperty(layerId, "raster-opacity", opacity);
      } catch {
        /* layer removed mid-sync */
      }
    }
  }
}
