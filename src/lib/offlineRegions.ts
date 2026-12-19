import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { PMTiles, TileType } from "pmtiles";
import { createBlobPMTiles } from "./pmtilesSource";
import { uid } from "./dataStore";

/**
 * Layered offline region maps: user-imported vector PMTiles archives
 * (typically cut from the Protomaps planet build — see
 * `.github/workflows/build-region-pmtiles.yml`) stored in a dedicated
 * IndexedDB database (`tiu-offline-regions`), separate from `tiu-db` and
 * from the raster offline packs (`tiu-offline-tiles`) so the existing pack
 * feature and JSON backups are untouched.
 *
 * Regions stack by coverage: a wide low-zoom archive (the "base") sits at
 * the bottom and smaller high-zoom archives ("details") render on top of
 * it inside their bounds. Outside a detail's bounds the base underneath
 * shows through, so the composite never has blank or mismatched areas.
 */

export interface OfflineRegionMeta {
  id: string;
  name: string;
  fileName: string;
  sizeBytes: number;
  minZoom: number;
  maxZoom: number;
  /** [west, south, east, north] in decimal degrees, from the PMTiles header. */
  bounds: [number, number, number, number];
  visible: boolean;
  importedAt: number;
  /** "vector" (default for older records) or raster satellite imagery. */
  kind?: "vector" | "raster";
  /** Raster opacity 0..1 (satellite layer); absent = fully opaque. */
  opacity?: number;
  /** Satellite license from PMTiles metadata (e.g. "CC BY-NC-SA 4.0"). */
  license?: string;
  /** Satellite imagery year from PMTiles metadata (2018+ only). */
  year?: number;
  /** Satellite attribution from PMTiles metadata, when present. */
  attribution?: string;
}

export const REGION_ATTRIBUTION = "© OpenStreetMap contributors · Protomaps (ODbL)";

export const SATELLITE_LICENSE = "CC BY-NC-SA 4.0";

/** Required EOX attribution for a given Sentinel-2 cloudless year (2018+). */
export function satelliteAttributionForYear(year: number): string {
  return `EOxCloudless https://cloudless.eox.at by EOX IT Services GmbH (Contains modified Copernicus Sentinel data ${year})`;
}

/**
 * Attribution to display for a satellite region: the archive's stored
 * attribution, else derived from its year, else the year-less EOX text.
 * Never invents a year (and never uses retired 2016/2017 branding).
 */
export function satelliteAttributionForRegion(meta: OfflineRegionMeta): string {
  if (meta.attribution) return meta.attribution;
  if (meta.year) return satelliteAttributionForYear(meta.year);
  return "EOxCloudless https://cloudless.eox.at by EOX IT Services GmbH";
}

export function isRasterRegion(meta: OfflineRegionMeta): boolean {
  return meta.kind === "raster";
}

export type RegionImportFailure =
  "not-pmtiles" | "raster" | "vector" | "invalid-header" | "unsupported-year";

export class RegionImportError extends Error {
  readonly reason: RegionImportFailure;
  constructor(reason: RegionImportFailure, message: string) {
    super(message);
    this.reason = reason;
  }
}

interface RegionBlobRecord {
  id: string;
  blob: Blob;
}

interface OfflineRegionsDB extends DBSchema {
  regions: {
    key: string;
    value: OfflineRegionMeta;
  };
  blobs: {
    key: string;
    value: RegionBlobRecord;
  };
}

const REGIONS_DB_NAME = "tiu-offline-regions";
const REGIONS_DB_VERSION = 1;

let regionsDbPromise: Promise<IDBPDatabase<OfflineRegionsDB>> | null = null;

function getRegionsDB(): Promise<IDBPDatabase<OfflineRegionsDB>> {
  if (!regionsDbPromise) {
    regionsDbPromise = openDB<OfflineRegionsDB>(REGIONS_DB_NAME, REGIONS_DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains("regions")) {
          db.createObjectStore("regions", { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains("blobs")) {
          db.createObjectStore("blobs", { keyPath: "id" });
        }
      },
    });
  }
  return regionsDbPromise;
}

/**
 * Validates and stores one imported .pmtiles file. Only vector (MVT)
 * archives are accepted — the bundled Protomaps basemap style renders
 * vector tiles; raster archives are rejected with a clear reason.
 * The display name prefers the file name (planet extracts all carry the
 * generic metadata name "Protomaps Basemap").
 */
/** Structural minimum of a browser/Node File usable as an import source. */
export interface RegionImportFile {
  name?: string;
  size: number;
  slice: (
    start?: number,
    end?: number,
  ) => { size: number; arrayBuffer: () => Promise<ArrayBuffer> };
  arrayBuffer: () => Promise<ArrayBuffer>;
}

async function importRegionKind(
  file: RegionImportFile,
  kind: "vector" | "raster",
): Promise<OfflineRegionMeta> {
  const fileName = file.name ?? "region.pmtiles";
  if (!fileName.toLowerCase().endsWith(".pmtiles") || file.size === 0) {
    throw new RegionImportError("not-pmtiles", "not a .pmtiles file");
  }
  const pmtiles = createBlobPMTiles(file as unknown as Blob, `import-check:${fileName}`);
  let header;
  try {
    header = await pmtiles.getHeader();
  } catch {
    throw new RegionImportError("not-pmtiles", "unreadable PMTiles header");
  }
  if (header.specVersion !== 3) {
    throw new RegionImportError("not-pmtiles", `unsupported PMTiles spec v${header.specVersion}`);
  }
  const isVector = header.tileType === TileType.Mvt || header.tileType === TileType.Mlt;
  if (kind === "vector" && !isVector) {
    throw new RegionImportError(
      "raster",
      "raster PMTiles are not supported; import a vector archive",
    );
  }
  if (kind === "raster" && isVector) {
    throw new RegionImportError(
      "vector",
      "vector PMTiles are not supported here; import a raster satellite archive",
    );
  }
  if (
    kind === "raster" &&
    header.tileType !== TileType.Png &&
    header.tileType !== TileType.Jpeg &&
    header.tileType !== TileType.Webp &&
    header.tileType !== TileType.Unknown
  ) {
    throw new RegionImportError("raster", "unsupported raster tile type");
  }
  const boundsValid =
    Number.isFinite(header.minLon) &&
    Number.isFinite(header.minLat) &&
    Number.isFinite(header.maxLon) &&
    Number.isFinite(header.maxLat) &&
    header.minLon < header.maxLon &&
    header.minLat < header.maxLat;
  const zoomsValid =
    Number.isInteger(header.minZoom) &&
    Number.isInteger(header.maxZoom) &&
    header.minZoom >= 0 &&
    header.maxZoom <= 22 &&
    header.minZoom <= header.maxZoom;
  if (!boundsValid || !zoomsValid) {
    throw new RegionImportError("invalid-header", "invalid PMTiles bounds or zoom range");
  }
  let metadataName: string | undefined;
  let satelliteLicense: string | undefined;
  let satelliteYear: number | undefined;
  let satelliteAttribution: string | undefined;
  try {
    const metadata = (await pmtiles.getMetadata()) as {
      name?: unknown;
      license?: unknown;
      year?: unknown;
      attribution?: unknown;
      format?: unknown;
    };
    if (typeof metadata.name === "string" && metadata.name.trim())
      metadataName = metadata.name.trim();
    if (kind === "raster") {
      if (typeof metadata.license === "string" && metadata.license.trim())
        satelliteLicense = metadata.license.trim().slice(0, 120);
      if (typeof metadata.attribution === "string" && metadata.attribution.trim())
        satelliteAttribution = metadata.attribution.trim().slice(0, 300);
      const rawYear =
        typeof metadata.year === "number"
          ? metadata.year
          : typeof metadata.year === "string"
            ? Number.parseInt(metadata.year, 10)
            : Number.NaN;
      if (Number.isFinite(rawYear)) satelliteYear = Math.trunc(rawYear);
      // 2016/2017 cloudless layers are retired and must be rejected, as is
      // any archive still carrying the old s2maps/2016&2017 attribution.
      const oldBranding = satelliteAttribution
        ? /s2maps\.eu|Sentinel-2 cloudless/i.test(satelliteAttribution)
        : false;
      if ((satelliteYear !== undefined && satelliteYear < 2018) || oldBranding) {
        throw new RegionImportError(
          "unsupported-year",
          "Sentinel-2 cloudless 2016/2017 archives are not supported; import a 2018+ (CC BY-NC-SA 4.0) archive",
        );
      }
      // Some converters leave tile_type UNKNOWN (0) for JPEG archives
      // (go-pmtiles from MBTiles). Accept UNKNOWN only when the archive
      // metadata positively proves a trusted raster satellite source:
      // raster format + CC BY-NC-SA 4.0 license + a 2018+ year whose
      // attribution matches that exact year.
      if (header.tileType === TileType.Unknown) {
        const format =
          typeof metadata.format === "string" ? metadata.format.trim().toLowerCase() : "";
        const trusted =
          (format === "jpeg" || format === "jpg" || format === "png" || format === "webp") &&
          satelliteLicense === SATELLITE_LICENSE &&
          satelliteYear !== undefined &&
          satelliteAttribution === satelliteAttributionForYear(satelliteYear);
        if (!trusted) {
          throw new RegionImportError(
            "raster",
            "unknown tile type without trusted satellite metadata (format/license/year/attribution)",
          );
        }
      }
    }
  } catch (err) {
    if (err instanceof RegionImportError) throw err;
    /* metadata is optional; the file name is a fine fallback */
  }
  const fileBase = fileName.replace(/\.pmtiles$/i, "").trim();
  const meta: OfflineRegionMeta = {
    id: uid("region"),
    name: fileBase || metadataName || "Region",
    fileName,
    sizeBytes: file.size,
    minZoom: header.minZoom,
    maxZoom: header.maxZoom,
    bounds: [header.minLon, header.minLat, header.maxLon, header.maxLat],
    visible: true,
    importedAt: Date.now(),
    kind,
    ...(kind === "raster"
      ? {
          opacity: 1,
          ...(satelliteLicense ? { license: satelliteLicense } : {}),
          ...(satelliteYear !== undefined ? { year: satelliteYear } : {}),
          ...(satelliteAttribution ? { attribution: satelliteAttribution } : {}),
        }
      : {}),
  };
  const db = await getRegionsDB();
  const tx = db.transaction(["regions", "blobs"], "readwrite");
  void tx
    .objectStore("regions")
    .put(meta)
    .catch(() => undefined);
  void tx
    .objectStore("blobs")
    .put({ id: meta.id, blob: file as unknown as Blob })
    .catch(() => undefined);
  await tx.done;
  return meta;
}

/** Imports a vector PMTiles region (existing behavior). */
export function importRegionFile(file: RegionImportFile): Promise<OfflineRegionMeta> {
  return importRegionKind(file, "vector");
}

/** Imports a raster satellite PMTiles archive (e.g. Sentinel-2 cloudless). */
export function importSatelliteFile(file: RegionImportFile): Promise<OfflineRegionMeta> {
  return importRegionKind(file, "raster");
}

/** All imported regions, oldest import first. */
export async function listRegions(): Promise<OfflineRegionMeta[]> {
  try {
    const db = await getRegionsDB();
    const all = await db.getAll("regions");
    return all.sort((a, b) => a.importedAt - b.importedAt);
  } catch {
    return [];
  }
}

export async function getRegionBlob(id: string): Promise<Blob | null> {
  try {
    const db = await getRegionsDB();
    const rec = await db.get("blobs", id);
    return rec ? rec.blob : null;
  } catch {
    return null;
  }
}

export async function deleteRegion(id: string): Promise<void> {
  const db = await getRegionsDB();
  const tx = db.transaction(["regions", "blobs"], "readwrite");
  void tx
    .objectStore("regions")
    .delete(id)
    .catch(() => undefined);
  void tx
    .objectStore("blobs")
    .delete(id)
    .catch(() => undefined);
  await tx.done;
  pmtilesCache.delete(id);
}

export async function setRegionOpacity(id: string, opacity: number): Promise<void> {
  const db = await getRegionsDB();
  const meta = await db.get("regions", id);
  if (!meta) return;
  const clamped = Math.min(1, Math.max(0, opacity));
  await db.put("regions", { ...meta, kind: "raster", opacity: Math.round(clamped * 100) / 100 });
}

export async function setRegionVisible(id: string, visible: boolean): Promise<void> {
  const db = await getRegionsDB();
  const meta = await db.get("regions", id);
  if (!meta) return;
  await db.put("regions", { ...meta, visible });
}

/** PMTiles instances are memoized per region id (keyed for pmtiles:// URLs). */
const pmtilesCache = new Map<string, PMTiles>();

export function getRegionPMTiles(meta: OfflineRegionMeta, blob: Blob): PMTiles {
  let existing = pmtilesCache.get(meta.id);
  if (!existing) {
    existing = createBlobPMTiles(blob, meta.id);
    pmtilesCache.set(meta.id, existing);
  }
  return existing;
}

/** Drops the memoized PMTiles reader (after deletion). */
export function forgetRegionPMTiles(id: string): void {
  pmtilesCache.delete(id);
}

// ---------------------------------------------------------------------------
// Stacking / visibility rules (pure, shared by the 2D and 3D renderers)
// ---------------------------------------------------------------------------

export function regionBoundsArea(region: OfflineRegionMeta): number {
  const [west, south, east, north] = region.bounds;
  return Math.max(0, east - west) * Math.max(0, north - south);
}

export function boundsOverlap(
  a: OfflineRegionMeta["bounds"],
  b: OfflineRegionMeta["bounds"],
): boolean {
  return a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
}

export function boundsContainPoint(
  bounds: OfflineRegionMeta["bounds"],
  lat: number,
  lng: number,
): boolean {
  return lng >= bounds[0] && lng <= bounds[2] && lat >= bounds[1] && lat <= bounds[3];
}

/**
 * Visible regions in render order (bottom first): widest coverage first so
 * a base archive underlies every detail; ties break toward the lower
 * minZoom, then import order.
 */
export function sortRegionsForStacking(regions: OfflineRegionMeta[]): OfflineRegionMeta[] {
  return regions
    .filter((r) => r.visible && !isRasterRegion(r))
    .slice()
    .sort(
      (a, b) =>
        regionBoundsArea(b) - regionBoundsArea(a) ||
        a.minZoom - b.minZoom ||
        a.importedAt - b.importedAt,
    );
}

/** True when another visible region is a higher-zoom detail overlapping this one. */
function hasCoveringDetail(
  region: OfflineRegionMeta,
  visibleRegions: OfflineRegionMeta[],
  predicate: (detail: OfflineRegionMeta) => boolean,
): boolean {
  return visibleRegions.some(
    (other) =>
      other.visible &&
      other.id !== region.id &&
      other.minZoom > region.minZoom &&
      boundsOverlap(other.bounds, region.bounds) &&
      predicate(other),
  );
}

/**
 * Whether this region's text/symbol labels should render at the current
 * camera. Labels hide only while the camera center is inside a covering
 * detail at/above the detail's minZoom (the detail draws its own labels
 * there); everywhere else the region keeps its labels, so zooming into an
 * area without a detail still shows the base map's labels.
 */
export function regionSymbolsVisible(
  region: OfflineRegionMeta,
  visibleRegions: OfflineRegionMeta[],
  center: { lat: number; lng: number } | null,
  zoom: number,
): boolean {
  if (!center) return true;
  return !hasCoveringDetail(region, visibleRegions, (detail) => {
    return zoom >= detail.minZoom && boundsContainPoint(detail.bounds, center.lat, center.lng);
  });
}

/**
 * Signature of everything that changes how regions render for a camera
 * position. Renderers rebuild/relabel only when this changes.
 */
export function regionsRenderSignature(
  visibleRegions: OfflineRegionMeta[],
  center: { lat: number; lng: number } | null,
  zoom: number,
): string {
  return visibleRegions
    .map(
      (r) =>
        `${r.id}:${r.name}:${r.minZoom}-${r.maxZoom}:${regionSymbolsVisible(r, visibleRegions, center, zoom) ? 1 : 0}`,
    )
    .join("|");
}
