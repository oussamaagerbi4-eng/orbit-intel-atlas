import { getData, putData } from './fileStore';
import {
  DEFAULT_WEATHER_THRESHOLDS,
  sanitizeThresholds,
  type WeatherThresholds,
} from './weather';
import {
  DEFAULT_MAP_REPORT_SETTINGS,
  sanitizeMapReportSettings,
  type MapReportSettings,
} from './mapReport';
import { sanitizeGeoFolders } from './geoFolders';
import { MARKER_ICONS, sanitizeMarkerSize } from './geo';

export interface Folder {
  id: string;
  name: string;
  parentId: string | null;
  scope: 'workspace' | 'presentation' | 'report' | 'project' | 'center';
  createdAt: number;
}

export interface ActivityEntry {
  id: string;
  kind: 'import' | 'create' | 'update' | 'delete' | 'move' | 'rename' | 'archive';
  title: string;
  detail: string;
  at: number;
}

export interface ProjectTask {
  id: string;
  title: string;
  done: boolean;
  children: ProjectTask[];
}

export type ProjectStatus = 'planning' | 'active' | 'on-hold' | 'completed' | 'archived';
export type ProjectPriority = 'low' | 'medium' | 'high' | 'critical';

export interface ProjectAttachment {
  fileId: string;
  name: string;
}

export interface Project {
  id: string;
  name: string;
  description: string;
  category: string;
  status: ProjectStatus;
  priority: ProjectPriority;
  startDate: string;
  dueDate: string;
  completedAt: string | null;
  tasks: ProjectTask[];
  notes: string;
  attachmentIds: string[];
  folderId: string | null;
  createdAt: number;
  updatedAt: number;
}

export type GeoCategory =
  | 'hq'
  | 'observation'
  | 'checkpoint'
  | 'target'
  | 'logistics'
  | 'hazard'
  | 'general';

export type MarkerIconId = 'crosshair' | 'shield' | 'eye' | 'flag' | 'radio' | 'alert' | 'pin';
export type RouteLineStyle = 'solid' | 'dashed' | 'dotted';
export type MapBaseLayer = 'standard' | 'aerial' | 'terrain';

export interface KmlImportRecord {
  /** Content hash (fileService.hashBlob) of the imported .kml/.kmz file. */
  hash: string;
  name: string;
  at: number;
}

export interface MapBookmark {
  id: string;
  name: string;
  lat: number;
  lng: number;
  zoom: number;
  note: string;
  createdAt: number;
  /** Optional tactical metadata added in the Geo upgrade; older bookmarks stay valid. */
  category?: GeoCategory;
  icon?: MarkerIconId;
  color?: string;
  /** Optional/additive marker diameter in px (16–72, default 28); older records omit it. */
  iconSize?: number | undefined;
  /** Optional/additive StoredFile id of the marker photo (local blob); absent = glyph marker. */
  photoId?: string | undefined;
  /** Optional/additive extra marker-owned photo ids (gallery beyond the main photo). */
  photoIds?: string[] | undefined;
  /** Optional/additive marker-owned attachment file ids (documents/data). */
  attachmentIds?: string[] | undefined;
  /** Optional/additive event date (YYYY-MM-DD) shown in the point detail card/reports. */
  eventDate?: string | undefined;
  updatedAt?: number;
  /** Folder in the 3D workspace ("My Places" style). */
  folderId?: string;
  hidden?: boolean;
}

export interface GeoRoute {
  id: string;
  name: string;
  description: string;
  category: GeoCategory;
  color: string;
  style: RouteLineStyle;
  points: Array<[number, number]>;
  createdAt: number;
  updatedAt: number;
  folderId?: string;
  hidden?: boolean;
}

export interface GeoPolygon {
  id: string;
  name: string;
  description: string;
  category: GeoCategory;
  color: string;
  points: Array<[number, number]>;
  /** Optional/additive KML polygon holes (inner rings); absent = filled polygon. */
  holes?: Array<Array<[number, number]>>;
  createdAt: number;
  updatedAt: number;
  folderId?: string;
  hidden?: boolean;
}

export interface GeoCircle {
  id: string;
  name: string;
  description: string;
  category: GeoCategory;
  color: string;
  /** [lat, lng] */
  center: [number, number];
  /** Radius in meters. */
  radius: number;
  createdAt: number;
  updatedAt: number;
  folderId?: string;
  hidden?: boolean;
}

export interface GeoFolder {
  id: string;
  name: string;
  hidden?: boolean;
  createdAt: number;
  /** Optional/additive: parent folder id; absent = root (older records are flat). */
  parentId?: string | undefined;
}

export interface CustomMapRecord {
  id: string;
  fileId: string;
  name: string;
  bounds: [[number, number], [number, number]];
  createdAt: number;
}

export interface GeoLayerVisibility {
  markers: boolean;
  routes: boolean;
  polygons: boolean;
  tunisiaOverlay: boolean;
  customMaps: boolean;
  /** Optional for backward compatibility with older saved records (undefined = visible). */
  governorates?: boolean | undefined;
  delegations?: boolean | undefined;
  /** Optional 3D buildings layer (undefined = OFF; unlike the flags above). */
  buildings?: boolean | undefined;
  /** Optional heatmap layer over visible bookmarks (undefined = OFF). */
  heatmap?: boolean | undefined;
}

/** Last 3D-map camera position, restored when returning to Geo3D. Center is [lng, lat]. */
export interface GeoCamera {
  center: [number, number];
  zoom: number;
  pitch?: number;
  bearing?: number;
}

/** User measurement-unit preferences. "auto" keeps the magnitude-based defaults. */
export type DistanceUnitPreference = 'auto' | 'm' | 'km';
export type AreaUnitPreference = 'auto' | 'm2' | 'ha' | 'km2';

/**
 * Optional timeline filter for dated markers (bookmarks with eventDate).
 * Absent = disabled (everything shows, today's behavior); month null = whole year.
 */
export interface TimelineSettings {
  enabled: boolean;
  year: number;
  month: number | null;
  /** Optional/additive: undated markers stay visible while filtering (default ON; only explicit false hides them). */
  showUndated?: boolean | undefined;
}

export interface GeoSettings {
  baseLayer: MapBaseLayer;
  visibility: GeoLayerVisibility;
  camera?: GeoCamera | undefined;
  /** Optional/additive: older records without these load as "auto". */
  distanceUnit?: DistanceUnitPreference | undefined;
  areaUnit?: AreaUnitPreference | undefined;
  /** Optional/additive: older records without it load as disabled. */
  timeline?: TimelineSettings | undefined;
}

/**
 * Pending File Center folder undo, persisted alongside app data so the undo
 * action survives an app reload. File contents/hashes/blobs are never part
 * of it: it carries only folder records and metadata snapshots.
 */
export interface PendingFileSnapshotEntry {
  id: string;
  name: string;
  centerFolderId?: string | null | undefined;
  updatedAt: number;
}

export type PendingCenterUndo =
  | {
      kind: 'folderRename';
      folderId: string;
      previousName: string;
      labelKey: 'renamedUndo';
    }
  | {
      kind: 'folderDelete';
      folder: Folder;
      snapshot: PendingFileSnapshotEntry[];
      subfolderParents: Array<{ id: string; parentId: string | null }>;
      labelKey: 'folderDeletedUndo';
    };

export interface AppData {
  folders: Folder[];
  activity: ActivityEntry[];
  projects: Project[];
  bookmarks: MapBookmark[];
  routes: GeoRoute[];
  polygons: GeoPolygon[];
  circles: GeoCircle[];
  geoFolders: GeoFolder[];
  customMaps: CustomMapRecord[];
  geoSettings: GeoSettings;
  /** Optional/additive: older records without it load the default thresholds. */
  weatherThresholds?: WeatherThresholds;
  /** Optional/additive: older records without it load default report settings. */
  mapReportSettings?: MapReportSettings;
  /** Optional/additive: pending folder undo; older records have none. */
  pendingCenterUndo?: PendingCenterUndo | null;
  /** Optional/additive: KML/KMZ import fingerprints for duplicate detection. */
  kmlImports?: KmlImportRecord[];
  language: 'ar' | 'fr';
  theme: 'dark' | 'light';
}

const APP_KEY = 'appData';

export const DEFAULT_GEO_SETTINGS: GeoSettings = {
  baseLayer: 'standard',
  distanceUnit: 'auto',
  areaUnit: 'auto',
  visibility: {
    markers: true,
    routes: true,
    polygons: true,
    tunisiaOverlay: true,
    customMaps: true,
    governorates: true,
    delegations: true,
  },
};

const DEFAULT_DATA: AppData = {
  folders: [],
  activity: [],
  projects: [],
  bookmarks: [],
  routes: [],
  polygons: [],
  circles: [],
  geoFolders: [],
  customMaps: [],
  geoSettings: DEFAULT_GEO_SETTINGS,
  weatherThresholds: DEFAULT_WEATHER_THRESHOLDS,
  mapReportSettings: DEFAULT_MAP_REPORT_SETTINGS,
  language: 'ar',
  theme: 'dark',
};

function validCamera(cam: GeoCamera | undefined): GeoCamera | undefined {
  if (!cam || !Array.isArray(cam.center) || cam.center.length !== 2) return undefined;
  const [lng, lat] = cam.center;
  if (
    !Number.isFinite(lng) ||
    !Number.isFinite(lat) ||
    lng < -180 ||
    lng > 180 ||
    lat < -90 ||
    lat > 90 ||
    !Number.isFinite(cam.zoom) ||
    cam.zoom < 0 ||
    cam.zoom > 22
  ) {
    return undefined;
  }
  const out: GeoCamera = { center: [lng, lat], zoom: cam.zoom };
  if (typeof cam.pitch === "number" && Number.isFinite(cam.pitch) && cam.pitch >= 0 && cam.pitch <= 85)
    out.pitch = cam.pitch;
  if (typeof cam.bearing === "number" && Number.isFinite(cam.bearing)) out.bearing = cam.bearing;
  return out;
}

function validDistanceUnit(v: unknown): DistanceUnitPreference {
  return v === 'm' || v === 'km' ? v : 'auto';
}

function validAreaUnit(v: unknown): AreaUnitPreference {
  return v === 'm2' || v === 'ha' || v === 'km2' ? v : 'auto';
}

/**
 * Timeline settings are optional/additive: anything malformed falls back to
 * disabled with the current year (Africa/Tunis) and no month selected.
 */
function sanitizeTimeline(v: unknown): TimelineSettings | undefined {
  if (!v || typeof v !== "object") return undefined;
  const rec = v as Record<string, unknown>;
  const nowYear = Number(new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis" }).format(new Date()).slice(0, 4));
  const rawYear = rec["year"];
  const year =
    typeof rawYear === "number" && Number.isFinite(rawYear) && rawYear >= 1970 && rawYear <= 2100
      ? Math.round(rawYear)
      : nowYear;
  const rawMonth = rec["month"];
  const month =
    typeof rawMonth === "number" && Number.isInteger(rawMonth) && rawMonth >= 1 && rawMonth <= 12
      ? rawMonth
      : null;
  return { enabled: rec["enabled"] === true, year, month, showUndated: rec["showUndated"] !== false };
}

function validEventDate(v: unknown): boolean {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T12:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/**
 * Repairs persisted marker appearance fields: invalid icon/color are dropped
 * (renderers fall back to category defaults) and iconSize is clamped into
 * 16–72px or dropped (-> default 28). All other fields pass through.
 */
function sanitizeBookmark(b: MapBookmark): MapBookmark {
  if (!b || typeof b !== "object") return b;
  const out = { ...b };
  const size = sanitizeMarkerSize(b.iconSize);
  if (size === undefined) delete out.iconSize;
  else out.iconSize = size;
  if (out.icon !== undefined && !MARKER_ICONS.includes(out.icon)) delete out.icon;
  if (out.color !== undefined && !/^#[0-9a-fA-F]{6}$/.test(out.color)) delete out.color;
  if (out.photoId !== undefined && (typeof out.photoId !== "string" || !out.photoId)) {
    delete out.photoId;
  }
  for (const key of ["photoIds", "attachmentIds"] as const) {
    const list = out[key];
    if (list !== undefined) {
      if (!Array.isArray(list)) delete out[key];
      else {
        const cleaned = [...new Set(list.filter((v) => typeof v === "string" && v.length > 0))];
        if (cleaned.length > 0) out[key] = cleaned;
        else delete out[key];
      }
    }
  }
  if (out.eventDate !== undefined && !validEventDate(out.eventDate)) delete out.eventDate;
  return out;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

type LooseRecord = {
  kind?: unknown;
  folderId?: unknown;
  previousName?: unknown;
  folder?: unknown;
  snapshot?: unknown;
  subfolderParents?: unknown;
  id?: unknown;
  name?: unknown;
  parentId?: unknown;
  scope?: unknown;
  createdAt?: unknown;
  centerFolderId?: unknown;
  updatedAt?: unknown;
};

function sanitizePendingCenterUndo(value: unknown): PendingCenterUndo | null {
  if (!isRecord(value)) return null;
  const v = value as LooseRecord;
  if (v.kind === 'folderRename') {
    if (typeof v.folderId === 'string' && v.folderId && typeof v.previousName === 'string') {
      return {
        kind: 'folderRename',
        folderId: v.folderId,
        previousName: v.previousName,
        labelKey: 'renamedUndo',
      };
    }
    return null;
  }
  if (v.kind === 'folderDelete') {
    const f = isRecord(v.folder) ? (v.folder as LooseRecord) : null;
    const folderOk =
      f !== null &&
      typeof f.id === 'string' &&
      f.id !== '' &&
      typeof f.name === 'string' &&
      (typeof f.parentId === 'string' || f.parentId === null) &&
      f.scope === 'center' &&
      typeof f.createdAt === 'number';
    const snapshotOk =
      Array.isArray(v.snapshot) &&
      v.snapshot.every((s) => {
        if (!isRecord(s)) return false;
        const e = s as LooseRecord;
        return (
          typeof e.id === 'string' &&
          typeof e.name === 'string' &&
          (typeof e.centerFolderId === 'string' ||
            e.centerFolderId === null ||
            e.centerFolderId === undefined) &&
          typeof e.updatedAt === 'number'
        );
      });
    const parentsOk =
      Array.isArray(v.subfolderParents) &&
      v.subfolderParents.every((s) => {
        if (!isRecord(s)) return false;
        const e = s as LooseRecord;
        return (
          typeof e.id === 'string' && (typeof e.parentId === 'string' || e.parentId === null)
        );
      });
    if (folderOk && snapshotOk && parentsOk) {
      return {
        kind: 'folderDelete',
        folder: v.folder as Folder,
        snapshot: v.snapshot as PendingFileSnapshotEntry[],
        subfolderParents: v.subfolderParents as Array<{
          id: string;
          parentId: string | null;
        }>,
        labelKey: 'folderDeletedUndo',
      };
    }
  }
  return null;
}

export async function loadAppData(): Promise<AppData> {
  const stored = await getData<Partial<AppData>>(APP_KEY);
  return {
    ...DEFAULT_DATA,
    ...stored,
    bookmarks: Array.isArray(stored?.bookmarks) ? stored.bookmarks.map(sanitizeBookmark) : [],
    routes: Array.isArray(stored?.routes) ? stored.routes : [],
    polygons: Array.isArray(stored?.polygons) ? stored.polygons : [],
    circles: Array.isArray(stored?.circles) ? stored.circles : [],
    geoFolders: sanitizeGeoFolders(stored?.geoFolders),
    customMaps: Array.isArray(stored?.customMaps) ? stored.customMaps : [],
    geoSettings: {
      baseLayer: stored?.geoSettings?.baseLayer ?? DEFAULT_GEO_SETTINGS.baseLayer,
      visibility: {
        ...DEFAULT_GEO_SETTINGS.visibility,
        ...(stored?.geoSettings?.visibility ?? {}),
      },
      // Camera is optional and self-validating: older records/backups have
      // none, malformed values fall back to the default view.
      camera: validCamera(stored?.geoSettings?.camera),
      // Unit preferences are additive: missing/invalid values (older records
      // or backups) safely default to "auto".
      distanceUnit: validDistanceUnit(stored?.geoSettings?.distanceUnit),
      areaUnit: validAreaUnit(stored?.geoSettings?.areaUnit),
      timeline: sanitizeTimeline(stored?.geoSettings?.timeline),
    },
    // Weather thresholds are additive and self-validating per field.
    weatherThresholds: sanitizeThresholds(stored?.weatherThresholds),
    // Map report settings are additive and self-validating per field.
    mapReportSettings: sanitizeMapReportSettings(stored?.mapReportSettings),
    // Pending folder undo is additive: malformed/absent values drop to null.
    pendingCenterUndo: sanitizePendingCenterUndo(stored?.pendingCenterUndo),
    kmlImports: Array.isArray(stored?.kmlImports)
      ? stored.kmlImports
          .filter(
            (r): r is KmlImportRecord =>
              !!r &&
              typeof r === 'object' &&
              typeof (r as KmlImportRecord).hash === 'string' &&
              typeof (r as KmlImportRecord).name === 'string' &&
              typeof (r as KmlImportRecord).at === 'number',
          )
          .slice(0, 50)
      : [],
  };
}

export async function saveAppData(data: AppData): Promise<void> {
  await putData(APP_KEY, data);
}

export function uid(prefix = 'id'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function pushActivity(
  data: AppData,
  kind: ActivityEntry['kind'],
  title: string,
  detail: string
): Promise<AppData> {
  const entry: ActivityEntry = { id: uid('act'), kind, title, detail, at: Date.now() };
  return { ...data, activity: [entry, ...data.activity].slice(0, 100) };
}
