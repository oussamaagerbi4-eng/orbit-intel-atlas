import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { Link } from "@tanstack/react-router";
import {
  Circle as CircleIcon,
  Eye,
  EyeOff,
  FolderPlus,
  Layers,
  MapPin,
  Mountain,
  Pentagon,
  Route as RouteIcon,
  Ruler,
  Check,
  Trash2,
  Undo2,
  Download,
  Upload,
  Globe2,
  Box,
  LocateFixed,
  Crosshair,
  X,
  Pencil,
  Activity,
  Search,
  Loader2,
  FileText,
} from "lucide-react";
import { useApp } from "@/context/AppContext";
import { t } from "@/lib/i18n";
import { PAGE_PATHS } from "@/lib/pages";
import {
  CATEGORY_DEFAULTS,
  GEO_CATEGORIES,
  GEO_COLORS,
  MARKER_ICONS,
  TUNISIA_CENTER,
  formatArea,
  formatDD,
  formatDistance,
  formatDMS,
  bookmarkInTimeline,
  effectiveMarkerStyle,
  haversineDistance,
  markerPhotoHtml,
  markerSvgHtml,
  parseCoordinates,
  polygonAreaSqMeters,
  polygonPerimeter,
  routeDistance,
} from "@/lib/geo";
import { TUNISIA_BORDER_POLYGON, searchTunisiaPlaces, type TunisiaPlace } from "@/lib/tunisiaData";
import {
  circleArea,
  circleRing,
  buildGeoJson,
  destinationPoint,
  isVisible,
  type FeatureKind,
  type FeatureRef,
} from "@/lib/geo3d";
import { elevationProfile, type ProfileSample } from "@/lib/elevation";
import { ensureRTLTextPlugin, offlineTileTemplate, onDemLoadStatus, registerOfflineTileProtocol } from "@/lib/offlineProtocol";
// Local bundled RTL text plugin (no CDN): Vite emits this as a separate
// asset that the PWA precaches, so Arabic shaping also works offline.
// The relative path is required: the package's "exports" map only exposes
// its main entry, so the prebuilt dist bundle cannot be imported as a
// package subpath.
import rtlTextPluginUrl from "../../node_modules/@mapbox/mapbox-gl-rtl-text/dist/mapbox-gl-rtl-text.js?url";
import {
  exportGeoToKml,
  findDuplicateKmlImport,
  importKmlOrKmzFile,
  kmlIconForImageName,
  MAX_KML_FILE_BYTES,
  type KmlImportResult,
  type KmlImportUndo,
  type KmlSkippedItem,
} from "@/lib/kml";
import { hashBlob } from "@/lib/fileService";
import { heatMapLibreColorExpression, sampleHeatPoints } from "@/lib/heat";
import { MapReportPanel } from "@/components/MapReportPanel";
import { LayerManager } from "@/components/LayerManager";
import { ColorRow } from "@/components/ColorRow";
import { MarkerSizeControl } from "@/components/MarkerSizeControl";
import { MarkerPhotoPicker } from "@/components/MarkerPhotoPicker";
import { PointDetailSheet } from "@/components/PointDetailSheet";
import {
  cleanupUnusedOwnedFiles,
  cleanupUnusedPhoto,
  releaseAllMarkerPhotoUrls,
  resolveMarkerPhotoUrl,
  storeMarkerPhoto,
} from "@/lib/markerPhotos";
import {
  MapCaptureError,
  formatEventDateLabel,
  niceScaleBar,
  type ReportLegendEntry,
  type ReportPoint,
  type ReportScene,
} from "@/lib/mapReport";
import { captureMapLibreCanvas, type OverlayToggles } from "@/lib/mapReportCapture";
import { loadAdminBoundaries } from "@/lib/adminBoundaries";
import { parseGeoJson } from "@/lib/geoImport";
import {
  satelliteAttributionForRegion,
  getRegionBlob,
  getRegionPMTiles,
  isRasterRegion,
  listRegions,
  sortRegionsForStacking,
} from "@/lib/offlineRegions";
import {
  REGION_SOURCE_PREFIX,
  applyRegionSymbolVisibility,
  syncRegionsToMapLibre,
  syncSatelliteToMapLibre,
  type RegionMapLibreEntry,
} from "@/lib/offlineRegionsMaplibre";
import { OfflineRegionsPanel } from "@/components/OfflineRegionsPanel";
import {
  DEM_REGION_PACKS,
  OFFLINE_REGION_PACKS,
  deleteOfflinePack,
  downloadOfflinePack,
  estimateDemPackBytes,
  estimatePackTileCount,
  formatByteSize,
  getOfflineStorageStats,
  type DownloadedPackMeta,
  type OfflineRegionPack,
  type OfflineStorageStats,
  type PackDownloadProgress,
} from "@/lib/offlineTiles";
import {
  uid,
  type GeoCamera,
  type GeoCategory,
  type GeoCircle,
  type GeoPolygon,
  type GeoRoute,
  type MapBaseLayer,
  type MapBookmark,
  type MarkerIconId,
  type RouteLineStyle,
} from "@/lib/dataStore";
import { ElevationProfile } from "@/components/ElevationProfile";
import { MeasurementUnitSettings } from "@/components/MeasurementUnitSettings";
import { CustomSelect } from "@/components/CustomSelect";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import type { TranslationKey } from "@/lib/i18n";

type Tool = "none" | "marker" | "route" | "zone" | "circle" | "measure";
type LatLng = [number, number];
type PanelTab = "view" | "layers" | "item" | null;
type Override = {
  kind: FeatureKind;
  id: string;
  points?: LatLng[];
  center?: LatLng;
  radius?: number;
} | null;

const catKey = (c: GeoCategory) => `cat_${c}` as TranslationKey;
const fieldCls =
  "w-full glass rounded-xl px-3 py-2 text-sm outline-hidden focus:ring-2 focus:ring-accent-500/40";
const chipCls =
  "flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium glass transition-colors";
const activeChip = "ring-2 ring-accent-500/60 text-accent-500";
const ESRI =
  "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
// Hard camera ceiling for Geo3D, matching the Standard and Satellite raster
// sources' maxzoom (19) in buildStyle below. MapLibre enforces this for every
// camera path (scroll/touch handlers, flyTo/easeTo/fitBounds, controls), so
// tiles are never overzoomed past the highest zoom the sources actually serve.
const GEO3D_MAX_ZOOM = 19;
const BASES: MapBaseLayer[] = ["aerial", "standard", "terrain"];

const emptyFc = { type: "FeatureCollection" as const, features: [] as never[] };

function buildStyle(): maplibregl.StyleSpecification {
  // TUNISIA_BORDER_POLYGON is already closed (last point repeats the first);
  // only append the first point when it is not.
  const borderLast = TUNISIA_BORDER_POLYGON[TUNISIA_BORDER_POLYGON.length - 1]!;
  const borderRing =
    borderLast[0] === TUNISIA_BORDER_POLYGON[0]![0] && borderLast[1] === TUNISIA_BORDER_POLYGON[0]![1]
      ? TUNISIA_BORDER_POLYGON
      : [...TUNISIA_BORDER_POLYGON, TUNISIA_BORDER_POLYGON[0]!];
  return {
    version: 8,
    // Bundled basemap assets (scripts/fetch-basemap-fonts.py): glyphs and
    // the light sprite ship with the app bundle so region labels render
    // fully offline — no CDN fetch at any zoom or platform.
    glyphs: `${import.meta.env.BASE_URL}fonts/glyphs/{fontstack}/{range}.pbf`,
    sprite: `${import.meta.env.BASE_URL}sprites/v4/light`,
    projection: { type: "globe" },
    sky: { "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 1, 5, 1, 7, 0] },
    sources: {
      standard: {
        type: "raster",
        // Offline-first protocol: downloaded packs / cache hit → local store;
        // miss → online OSM fetch (cached for next time). See offlineProtocol.
        tiles: [offlineTileTemplate("standard")],
        tileSize: 256,
        maxzoom: 19,
        attribution: "© OpenStreetMap contributors",
      },
      aerial: {
        type: "raster",
        tiles: [ESRI],
        tileSize: 256,
        maxzoom: 19,
        attribution: "Tiles © Esri — Maxar, Earthstar Geographics",
      },
      terrain: {
        type: "raster",
        tiles: ["a", "b", "c"].map((s) => `https://${s}.tile.opentopomap.org/{z}/{x}/{y}.png`),
        tileSize: 256,
        maxzoom: 17,
        attribution: "© OpenTopoMap (CC-BY-SA)",
      },
      dem: {
        type: "raster-dem",
        tiles: [offlineTileTemplate("dem")],
        encoding: "terrarium",
        tileSize: 256,
        maxzoom: 15,
        attribution: "Terrain: Mapzen / AWS Open Data",
      },
      // Online-only vector buildings (OpenFreeMap planet, OpenMapTiles schema:
      // source-layer "building" with render_height/render_min_height/colour/
      // hide_3d). TileJSON `url` form so the dated tile path stays current;
      // the source maxzoom is 14 and MapLibre overzooms beyond it. Data ©
      // OpenStreetMap contributors (ODbL) via OpenFreeMap/OpenMapTiles.
      buildings: {
        type: "vector",
        url: "https://tiles.openfreemap.org/planet",
        attribution: "© OpenStreetMap contributors · OpenFreeMap / OpenMapTiles",
      },
      lines: { type: "geojson", data: emptyFc },
      zones: { type: "geojson", data: emptyFc },
      heatpts: { type: "geojson", data: emptyFc },
      draft: { type: "geojson", data: emptyFc },
      govbound: { type: "geojson", data: emptyFc },
      delbound: { type: "geojson", data: emptyFc },
      tunisia: {
        type: "geojson",
        data: {
          type: "Feature",
          properties: {},
          geometry: {
            type: "LineString",
            coordinates: borderRing.map(([la, ln]) => [
              ln,
              la,
            ]),
          },
        },
      },
    },
    layers: [
      { id: "bg", type: "background", paint: { "background-color": "#0b1220" } },
      { id: "base-standard", type: "raster", source: "standard", layout: { visibility: "none" } },
      { id: "base-aerial", type: "raster", source: "aerial" },
      { id: "base-terrain", type: "raster", source: "terrain", layout: { visibility: "none" } },
      {
        id: "tunisia-line",
        type: "line",
        source: "tunisia",
        paint: { "line-color": "#22d3ee", "line-width": 2, "line-dasharray": [3, 2] },
      },
      {
        id: "gov-fill",
        type: "fill",
        source: "govbound",
        paint: { "fill-color": "#22d3ee", "fill-opacity": 0.05 },
      },
      {
        id: "gov-line",
        type: "line",
        source: "govbound",
        paint: { "line-color": "#22d3ee", "line-width": 1.4, "line-opacity": 0.75, "line-dasharray": [2, 1.2] },
      },
      {
        id: "gov-label",
        type: "symbol",
        source: "govbound",
        minzoom: 5,
        layout: {
          "text-field": ["get", "name"],
          "text-font": ["Noto Sans Regular"],
          "text-size": 12,
          "text-allow-overlap": false,
        },
        paint: {
          "text-color": "#a5f3fc",
          "text-halo-color": "#0b1220",
          "text-halo-width": 1.2,
        },
      },
      {
        id: "del-line",
        type: "line",
        source: "delbound",
        paint: { "line-color": "#f59e0b", "line-width": 0.8, "line-opacity": 0.45, "line-dasharray": [1, 1.4] },
      },
      {
        // Marker density heatmap (OFF by default): native MapLibre heat
        // layer over the visible bookmarks; data set only while enabled.
        id: "heatmap",
        type: "heatmap",
        source: "heatpts",
        layout: { visibility: "none" },
        paint: {
          "heatmap-radius": [
            "interpolate",
            ["linear"],
            ["zoom"],
            0,
            18,
            10,
            28,
            16,
            42,
          ],
          "heatmap-intensity": 1.1,
          "heatmap-opacity": 0.85,
          "heatmap-color": heatMapLibreColorExpression() as never,
        },
      },
      {
        // 3D buildings prototype (online only, OFF by default): genuine
        // fill-extrusion from the verified OpenMapTiles "building" layer.
        // Heights come from render_height (already derived from levels at
        // tile generation); parts hidden via hide_3d are skipped.
        id: "buildings-3d",
        type: "fill-extrusion",
        source: "buildings",
        "source-layer": "building",
        // The OpenMapTiles building layer starts at zoom 13 in the source.
        minzoom: 13,
        layout: { visibility: "none" },
        filter: ["any", ["!", ["has", "hide_3d"]], ["==", ["get", "hide_3d"], false]],
        paint: {
          // Real per-building colour wins when the tile carries it; otherwise
          // a muted Mediterranean palette graded by height (sand → ochre →
          // bronze → blue-grey), avoiding a single flat grey for every block.
          "fill-extrusion-color": [
            "coalesce",
            ["get", "colour"],
            [
              "step",
              ["coalesce", ["get", "render_height"], 6],
              "#dbc7a3",
              6,
              "#cda87f",
              12,
              "#b38b62",
              25,
              "#8fa3b5",
              50,
              "#6d8aa3",
            ],
          ],
          // Floor of 3m: zero/invalid source heights stay visible instead of
          // collapsing to invisible extrusions.
          "fill-extrusion-height": ["max", ["coalesce", ["get", "render_height"], 6], 3],
          "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
          "fill-extrusion-opacity": 0.85,
          "fill-extrusion-vertical-gradient": true,
        },
      },
      {
        id: "zone-fill",
        type: "fill",
        source: "zones",
        paint: {
          "fill-color": ["get", "color"],
          "fill-opacity": ["case", ["==", ["get", "selected"], 1], 0.32, 0.18],
        },
      },
      {
        id: "zone-line",
        type: "line",
        source: "zones",
        paint: {
          "line-color": ["get", "color"],
          "line-width": ["case", ["==", ["get", "selected"], 1], 4, 2.5],
        },
      },
      {
        id: "route-hit",
        type: "line",
        source: "lines",
        paint: { "line-color": "#000", "line-opacity": 0, "line-width": 20 },
      },
      {
        id: "route-solid",
        type: "line",
        source: "lines",
        filter: ["==", ["get", "style"], "solid"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": ["get", "color"],
          "line-width": ["case", ["==", ["get", "selected"], 1], 6, 4],
        },
      },
      {
        id: "route-dashed",
        type: "line",
        source: "lines",
        filter: ["==", ["get", "style"], "dashed"],
        paint: {
          "line-color": ["get", "color"],
          "line-width": ["case", ["==", ["get", "selected"], 1], 6, 4],
          "line-dasharray": [2, 1.5],
        },
      },
      {
        id: "route-dotted",
        type: "line",
        source: "lines",
        filter: ["==", ["get", "style"], "dotted"],
        paint: {
          "line-color": ["get", "color"],
          "line-width": ["case", ["==", ["get", "selected"], 1], 6, 4],
          "line-dasharray": [0.1, 2],
        },
      },
      {
        id: "draft-fill",
        type: "fill",
        source: "draft",
        filter: ["==", ["geometry-type"], "Polygon"],
        paint: { "fill-color": "#f59e0b", "fill-opacity": 0.18 },
      },
      {
        id: "draft-line",
        type: "line",
        source: "draft",
        filter: ["!=", ["geometry-type"], "Point"],
        paint: { "line-color": "#f59e0b", "line-width": 3, "line-dasharray": [2, 1] },
      },
      {
        id: "draft-pts",
        type: "circle",
        source: "draft",
        filter: ["==", ["geometry-type"], "Point"],
        paint: {
          "circle-radius": 5,
          "circle-color": "#f59e0b",
          "circle-stroke-color": "#0b1220",
          "circle-stroke-width": 2,
        },
      },
    ],
    terrain: { source: "dem", exaggeration: 1.3 },
  };
}

function bounds(points: LatLng[]): maplibregl.LngLatBoundsLike | null {
  if (!points.length) return null;
  const b = new maplibregl.LngLatBounds(
    [points[0]![1], points[0]![0]],
    [points[0]![1], points[0]![0]],
  );
  for (const p of points) b.extend([p[1], p[0]]);
  return b;
}

export function Geo3DPage() {
  const { data, mutate, showToast, ready } = useApp();
  const lang = data.language;
  const settings = data.geoSettings;
  const distanceUnit = settings.distanceUnit ?? "auto";
  const areaUnit = settings.areaUnit ?? "auto";
  const vis = settings.visibility;
  const folders = data.geoFolders;

  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<Map<string, maplibregl.Marker>>(new Map());
  const handlesRef = useRef<maplibregl.Marker[]>([]);
  const hoverMarkerRef = useRef<maplibregl.Marker | null>(null);
  const searchMarkerRef = useRef<maplibregl.Marker | null>(null);
  const kmlInputRef = useRef<HTMLInputElement>(null);
  const [kmlReport, setKmlReport] = useState<{
    summary: KmlImportResult["summary"];
    skipped: KmlSkippedItem[];
    undo: KmlImportUndo;
  } | null>(null);
  const [pendingKmlDuplicate, setPendingKmlDuplicate] = useState<{
    res: KmlImportResult;
    hash: string;
    fileName: string;
  } | null>(null);
  const [mapZoom, setMapZoom] = useState<number | null>(null);
  const geoJsonInputRef = useRef<HTMLInputElement>(null);
  const packAbortRef = useRef<AbortController | null>(null);
  const regionEntriesRef = useRef<RegionMapLibreEntry[]>([]);
  const regionLangRef = useRef<string | null>(null);
  const baseLayerLiveRef = useRef(settings.baseLayer);
  baseLayerLiveRef.current = settings.baseLayer;
  const profileBoxRef = useRef<HTMLDivElement>(null);

  // Readiness epoch: 0 = not ready; incremented once when readiness is first
  // confirmed for a map (latched — see confirmReady in the creation effect).
  const [mapReady, setMapReady] = useState(0);
  const [tool, setTool] = useState<Tool>("none");
  const [draft, setDraft] = useState<LatLng[]>([]);
  const [circleCenter, setCircleCenter] = useState<LatLng | null>(null);
  const [circleEdge, setCircleEdge] = useState<LatLng | null>(null);
  const [selected, setSelected] = useState<FeatureRef | null>(null);
  const [editing, setEditing] = useState(false);
  const [tab, setTab] = useState<PanelTab>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [cursor, setCursor] = useState<{ lat: number; lng: number; ele: number | null } | null>(
    null,
  );
  const [globe, setGlobe] = useState(true);
  const [tilted, setTilted] = useState(false);
  const [exaggeration, setExaggeration] = useState(1.3);
  const [online, setOnline] = useState(() =>
    typeof navigator === "undefined" ? true : navigator.onLine,
  );
  const [profilePts, setProfilePts] = useState<LatLng[] | null>(null);
  const [profile, setProfile] = useState<ProfileSample[] | "loading" | null>(null);
  const [hoverSample, setHoverSample] = useState<ProfileSample | null>(null);
  const [confirmDel, setConfirmDel] = useState<{ ref: FeatureRef } | null>(
    null,
  );
  const [override, setOverride] = useState<Override>(null);
  const [mapError, setMapError] = useState(false);
  const [demLoadFailed, setDemLoadFailed] = useState(false);
  const [webglLost, setWebglLost] = useState(false);
  const [mapRetry, setMapRetry] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [placeResults, setPlaceResults] = useState<TunisiaPlace[]>([]);
  const [onlineResults, setOnlineResults] = useState<
    Array<{ display_name: string; lat: string; lon: string }>
  >([]);
  const [searching, setSearching] = useState(false);
  const [govData, setGovData] = useState<unknown>(null);
  const [delData, setDelData] = useState<unknown>(null);
  const [packs, setPacks] = useState<DownloadedPackMeta[]>([]);
  const [packBusy, setPackBusy] = useState<string | null>(null);
  const [packProgress, setPackProgress] = useState<PackDownloadProgress | null>(null);
  const [packToDelete, setPackToDelete] = useState<string | null>(null);
  const [storageStats, setStorageStats] = useState<OfflineStorageStats | null>(null);
  const [boundaryInfo, setBoundaryInfo] = useState<{
    level: "governorates" | "delegations";
    props: Record<string, string>;
  } | null>(null);

  // Latest state for map event handlers (registered once).
  const live = useRef({ tool, draft, circleCenter, selected, editing });
  live.current = { tool, draft, circleCenter, selected, editing };
  // MapLibre handlers are registered once, so clicks must reach the latest render.
  const onMapClickRef = useRef<(e: maplibregl.MapMouseEvent) => void>(() => {});
  const finishDraftRef = useRef<() => void>(() => {});
  // Camera restored from the previous visit. Refreshed on every render
  // until the map exists, so a pre-load fallback value can't stick.
  const initialCameraRef = useRef(settings.camera);
  if (!mapRef.current) initialCameraRef.current = settings.camera;
  const lastCameraRef = useRef<string | null>(null);
  const cameraTimerRef = useRef<number | null>(null);
  const pendingCameraRef = useRef<GeoCamera | null>(null);
  // True only when we disabled doubleClickZoom for drawing and must restore it.
  const drawZoomWasEnabledRef = useRef(false);
  const demFailStreakRef = useRef(0);

  // DEM diagnostics: a single transient tile failure is normal (pan/zoom
  // churn); only repeated failures surface the hint. Successes decay the
  // streak by one instead of resetting it, so a few cached tiles succeeding
  // cannot mask other tiles that are still failing; the hint clears only
  // once the net streak drops back below the threshold.
  function noteDemResult(ok: boolean) {
    if (ok) {
      demFailStreakRef.current = Math.max(0, demFailStreakRef.current - 1);
      if (demFailStreakRef.current < 3) setDemLoadFailed(false);
    } else {
      demFailStreakRef.current += 1;
      if (demFailStreakRef.current >= 3) setDemLoadFailed(true);
    }
  }

  // Camera saves are debounced: `moveend` fires for every animation frame of
  // a flight/pan, and each save rewrites the whole persisted app record.
  // flushCameraSave runs on idle (debounce), on page-hide, and on unmount.
  function flushCameraSave() {
    if (cameraTimerRef.current !== null) {
      window.clearTimeout(cameraTimerRef.current);
      cameraTimerRef.current = null;
    }
    const camera = pendingCameraRef.current;
    if (!camera) return;
    pendingCameraRef.current = null;
    const key = JSON.stringify(camera);
    if (lastCameraRef.current === key) return;
    lastCameraRef.current = key;
    mutate((d) => ({ ...d, geoSettings: { ...d.geoSettings, camera } }));
  }
  function scheduleCameraSave(camera: GeoCamera) {
    pendingCameraRef.current = camera;
    if (cameraTimerRef.current !== null) window.clearTimeout(cameraTimerRef.current);
    cameraTimerRef.current = window.setTimeout(flushCameraSave, 800);
  }

  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState === "hidden") flushCameraSave();
    };
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("pagehide", onHidden);
    return () => {
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("pagehide", onHidden);
      flushCameraSave();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  // --- Map creation -------------------------------------------------------
  useEffect(() => {
    if (!ready || !containerRef.current) return;
    // Duplicate-init guard: if a previous map survived (remount/retry races),
    // remove it instead of stacking a second canvas in the same container.
    if (mapRef.current) {
      try {
        mapRef.current.remove();
      } catch {
        /* already removed */
      }
      mapRef.current = null;
    }
    let map: maplibregl.Map | null = null;
    let raf = 0;
    let readyPoll: number | null = null;
    let readyHandler: (() => void) | null = null;
    let demErrorHandler: ((e: unknown) => void) | null = null;
    let demDataHandler: ((e: unknown) => void) | null = null;
    let webglLostHandler: ((e: Event) => void) | null = null;
    let demCanvasEl: HTMLCanvasElement | null = null;
    try {
      registerOfflineTileProtocol((name, fn) => {
        const mp = maplibregl as unknown as {
          addProtocol?: (n: string, f: (p: { url: string }) => Promise<Response>) => void;
        };
        mp.addProtocol?.(name, fn);
      });
      // Arabic/Hebrew shaping for vector symbol labels. Registered once per
      // session (guarded) and before the map exists; failures are swallowed
      // inside ensureRTLTextPlugin so map creation is never blocked.
      ensureRTLTextPlugin(
        (url, lazy) => maplibregl.setRTLTextPlugin(url, lazy),
        rtlTextPluginUrl,
        () => maplibregl.getRTLTextPluginStatus(),
      );
      const cam = initialCameraRef.current;
      // One-time migration of the legacy flat default camera (pitch ~0 at
      // national zoom, saved by pre-terrain-default builds): raise it once
      // to the terrain-friendly start and persist it through the normal
      // save path below. Custom cameras never match both conditions and
      // stay untouched; after migration pitch is 50, so this cannot repeat.
      const isLegacyFlatCam =
        !!cam && Math.abs(cam.pitch ?? 0) < 0.5 && cam.zoom <= 5.5;
      const startCam: GeoCamera | undefined = isLegacyFlatCam
        ? {
            center: cam!.center,
            zoom: 8.5,
            pitch: 50,
            ...(cam!.bearing !== undefined ? { bearing: cam!.bearing } : {}),
          }
        : cam;
      map = new maplibregl.Map({
        container: containerRef.current,
        style: buildStyle(),
        center: startCam ? [startCam.center[0], startCam.center[1]] : [TUNISIA_CENTER[1], TUNISIA_CENTER[0]],
        // Clamp a restored camera saved before this ceiling existed (older
        // records may hold zoom up to 22); maxZoom below enforces it after.
        // No saved camera: start tilted at a zoom where relief is visible.
        // A saved camera is restored exactly as-is (clamped above), except
        // the one-time legacy-flat migration just above.
        zoom: startCam ? Math.min(startCam.zoom, GEO3D_MAX_ZOOM) : 8.5,
        pitch: startCam?.pitch ?? 50,
        bearing: startCam?.bearing ?? 0,
        maxZoom: GEO3D_MAX_ZOOM,
        maxPitch: 85,
        attributionControl: { compact: true },
        // Required so the map report can screenshot the WebGL canvas.
        canvasContextAttributes: { preserveDrawingBuffer: true },
      });
      mapRef.current = map;
      if (isLegacyFlatCam && startCam) {
        const migrated = startCam;
        void mutate((d) => ({ ...d, geoSettings: { ...d.geoSettings, camera: migrated } }));
      }
      const markerStore = markersRef.current;
      map.addControl(
        new maplibregl.NavigationControl({ visualizePitch: true, showCompass: true, showZoom: true }),
        "top-right",
      );
      map.addControl(
        new maplibregl.GeolocateControl({
          positionOptions: { enableHighAccuracy: true },
          trackUserLocation: true,
        }),
        "top-right",
      );
      const fsHost = containerRef.current.parentElement?.parentElement ?? null;
      map.addControl(
        new maplibregl.FullscreenControl(fsHost ? { container: fsHost } : {}),
        "top-right",
      );
      map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");
      // Readiness: "load" alone is not a safe sync gate — it only fires once
      // every tile settles, so one stalled tile would hide all saved objects
      // while the base map already renders. Sync instead once the style
      // document is loaded and our GeoJSON sources are registered
      // (getSource), which does NOT wait for raster/DEM tile settlement.
      // isStyleLoaded()/loaded() remain only as guarded fallbacks when
      // source inspection is unavailable. Readiness latches for this map's
      // lifetime: transient tile-loading states must never reset it (the app
      // never reloads the style), so repeated styledata/idle events cannot
      // re-trigger synchronization or marker recreation.
      let readyLatched = false;
      const confirmReady = () => {
        if (readyLatched) return;
        if (mapRef.current !== map) return; // Map was removed/replaced.
        let loadedNow: boolean;
        try {
          if (typeof map!.getSource === "function") {
            loadedNow = Boolean(map!.getSource("lines")) && Boolean(map!.getSource("zones"));
          } else if (typeof map!.isStyleLoaded === "function") {
            loadedNow = Boolean(map!.isStyleLoaded());
          } else if (typeof map!.loaded === "function") {
            loadedNow = Boolean(map!.loaded());
          } else {
            loadedNow = true;
          }
        } catch {
          return;
        }
        if (!loadedNow) return;
        readyLatched = true;
        if (readyPoll !== null) {
          window.clearInterval(readyPoll);
          readyPoll = null;
        }
        setMapReady((epoch) => epoch + 1);
      };
      readyHandler = confirmReady;
      map.on("load", confirmReady);
      map.on("styledata", confirmReady);
      map.on("idle", confirmReady);
      // Bounded backstop for a missed load/styledata edge (max ~60s). It never
      // marks ready on elapsed time alone — confirmReady verifies sources.
      let pollAttempts = 0;
      readyPoll = window.setInterval(() => {
        pollAttempts += 1;
        confirmReady();
        if (pollAttempts >= 120 && readyPoll !== null) {
          window.clearInterval(readyPoll);
          readyPoll = null;
        }
      }, 500);

      // DEM diagnostics: the tile protocol reports served/failed DEM tiles
      // directly (MapLibre suppresses error events for 404 tile failures);
      // map 'error'/'data' events are a supplementary signal, classified
      // strictly to the dem source so other layers never trigger the hint.
      const onDemStatus = (ok: boolean) => {
        if (mapRef.current === map) noteDemResult(ok);
      };
      onDemLoadStatus(onDemStatus);
      demErrorHandler = (e: unknown) => {
        if (mapRef.current !== map) return;
        const ev = e as {
          sourceId?: unknown;
          target?: { id?: unknown } | null;
          error?: { message?: unknown } | null;
        } | null;
        const sourceId =
          typeof ev?.sourceId === "string"
            ? ev.sourceId
            : typeof ev?.target?.id === "string"
              ? ev.target.id
              : "";
        const msg = typeof ev?.error?.message === "string" ? ev.error.message : "";
        if (sourceId === "dem" || msg.includes("tiu-tile://dem") || msg.includes("/dem/"))
          noteDemResult(false);
      };
      map.on("error", demErrorHandler);
      demDataHandler = (e: unknown) => {
        if (mapRef.current !== map) return;
        const ev = e as { sourceId?: unknown; dataType?: unknown; sourceDataType?: unknown } | null;
        if (ev?.sourceId === "dem" && ev?.dataType === "source" && ev?.sourceDataType === "content")
          noteDemResult(true);
      };
      map.on("data", demDataHandler);
      demCanvasEl = map.getCanvasContainer().querySelector("canvas");
      webglLostHandler = (e: Event) => {
        e.preventDefault();
        if (mapRef.current === map) setWebglLost(true);
      };
      demCanvasEl?.addEventListener("webglcontextlost", webglLostHandler);

      map.on("mousemove", (e) => {
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(() => {
          if (mapRef.current !== map) return; // Map was removed/replaced meanwhile.
          const ele = map!.queryTerrainElevation(e.lngLat);
          setCursor({
            lat: e.lngLat.lat,
            lng: e.lngLat.lng,
            ele: typeof ele === "number" ? ele : null,
          });
          const s = live.current;
          if (s.tool === "circle" && s.circleCenter) setCircleEdge([e.lngLat.lat, e.lngLat.lng]);
        });
      });
      map.on("click", (e) => onMapClickRef.current(e));
      map.on("dblclick", (e) => {
        const s = live.current;
        if (s.editing) {
          e.preventDefault(); // Vertex double-click deletes a point; don't zoom too.
          return;
        }
        if (s.tool === "route" || s.tool === "zone") {
          e.preventDefault();
          finishDraftRef.current();
        }
      });
      map.on("moveend", () => {
        if (mapRef.current !== map) return;
        setMapZoom(map!.getZoom());
        // Region base labels step aside inside covering details (and back).
        const visibleRegions = sortRegionsForStacking(
          regionEntriesRef.current.map((e) => e.meta),
        );
        if (visibleRegions.length > 0 && baseLayerLiveRef.current === "standard") {
          const cc = map!.getCenter();
          applyRegionSymbolVisibility(map!, visibleRegions, { lat: cc.lat, lng: cc.lng }, map!.getZoom());
        }
        const c = map!.getCenter();
        const r6 = (v: number) => Math.round(v * 1e6) / 1e6;
        scheduleCameraSave({
          center: [r6(c.lng), r6(c.lat)],
          zoom: Math.round(map!.getZoom() * 100) / 100,
          pitch: Math.round(map!.getPitch() * 10) / 10,
          bearing: Math.round(map!.getBearing() * 10) / 10,
        });
      });
      setMapError(false);
    } catch {
      // WebGL unavailable or map construction failed: show the fallback
      // panel with retry instead of crashing/blanking the whole screen.
      if (readyPoll !== null) {
        window.clearInterval(readyPoll);
        readyPoll = null;
      }
      try {
        map?.remove();
      } catch {
        /* nothing to remove */
      }
      if (mapRef.current === map) mapRef.current = null;
      setMapError(true);
      return;
    }

    const created = map;
    const markerStore = markersRef.current;
    return () => {
      cancelAnimationFrame(raf);
      if (readyPoll !== null) {
        window.clearInterval(readyPoll);
        readyPoll = null;
      }
      if (readyHandler) {
        try {
          created.off("load", readyHandler);
          created.off("styledata", readyHandler);
          created.off("idle", readyHandler);
        } catch {
          /* map already gone */
        }
      }
      onDemLoadStatus(null);
      if (demErrorHandler) {
        try {
          created.off("error", demErrorHandler);
        } catch {
          /* map already gone */
        }
      }
      if (demDataHandler) {
        try {
          created.off("data", demDataHandler);
        } catch {
          /* map already gone */
        }
      }
      if (webglLostHandler && demCanvasEl) {
        demCanvasEl.removeEventListener("webglcontextlost", webglLostHandler);
      }
      if (drawZoomWasEnabledRef.current) {
        try {
          created.doubleClickZoom?.enable();
        } catch {
          /* map already gone */
        }
        drawZoomWasEnabledRef.current = false;
      }
      markerStore.forEach((m) => m.remove());
      markerStore.clear();
      handlesRef.current.forEach((m) => m.remove());
      handlesRef.current = [];
      hoverMarkerRef.current?.remove();
      hoverMarkerRef.current = null;
      searchMarkerRef.current?.remove();
      searchMarkerRef.current = null;
      created.remove();
      if (mapRef.current === created) mapRef.current = null;
      setMapReady(0);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapRetry, ready]);

  // --- Base layer / view options -----------------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    for (const b of BASES)
      map.setLayoutProperty(
        `base-${b}`,
        "visibility",
        b === settings.baseLayer ? "visible" : "none",
      );
  }, [settings.baseLayer, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    map.setLayoutProperty("tunisia-line", "visibility", vis.tunisiaOverlay ? "visible" : "none");
  }, [vis.tunisiaOverlay, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (exaggeration <= 0) map.setTerrain(null);
    else map.setTerrain({ source: "dem", exaggeration });
  }, [exaggeration, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    map.setProjection({ type: globe ? "globe" : "mercator" });
  }, [globe, mapReady]);

  // While drawing route/zone/measure, double-tap must not trigger MapLibre's
  // tap-zoom: it consumes the double-tap and suppresses the dblclick used to
  // finish. Disable it for those tools only and restore the previous state
  // on finish/cancel/tool-switch (this effect); map cleanup also restores.
  // If it was already disabled before drawing, it is never enabled here.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const zoom = map.doubleClickZoom;
    if (!zoom) return;
    if (tool === "route" || tool === "zone" || tool === "measure") {
      if (zoom.isEnabled()) {
        zoom.disable();
        drawZoomWasEnabledRef.current = true;
      }
    } else if (drawZoomWasEnabledRef.current) {
      zoom.enable();
      drawZoomWasEnabledRef.current = false;
    }
  }, [tool, mapReady]);

  // --- Offline administrative boundaries (cached in IndexedDB) ----------
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    void (async () => {
      const [gov, del] = await Promise.all([
        loadAdminBoundaries("governorates"),
        loadAdminBoundaries("delegations"),
      ]);
      if (cancelled) return;
      setGovData(gov);
      setDelData(del);
    })();
    return () => {
      cancelled = true;
    };
  }, [ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (govData)
      (map.getSource("govbound") as maplibregl.GeoJSONSource | undefined)?.setData(govData as never);
    if (delData)
      (map.getSource("delbound") as maplibregl.GeoJSONSource | undefined)?.setData(delData as never);
  }, [govData, delData, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const v = vis.governorates === false ? "none" : "visible";
    map.setLayoutProperty("gov-fill", "visibility", v);
    map.setLayoutProperty("gov-line", "visibility", v);
    map.setLayoutProperty("gov-label", "visibility", v);
  }, [vis.governorates, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    map.setLayoutProperty("del-line", "visibility", vis.delegations === false ? "none" : "visible");
  }, [vis.delegations, mapReady]);

  // 3D buildings: OFF unless explicitly enabled (undefined counts as OFF).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    map.setLayoutProperty(
      "buildings-3d",
      "visibility",
      vis.buildings === true ? "visible" : "none",
    );
  }, [vis.buildings, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    map.setLayoutProperty("gov-label", "text-field", ["get", lang === "ar" ? "name_ar" : "name"]);
  }, [lang, mapReady]);

  // Heatmap: OFF unless explicitly enabled (undefined counts as OFF). Points
  // come from the same visible-bookmark filter as the markers (folders +
  // timeline), so the density always matches what is on screen.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    map.setLayoutProperty("heatmap", "visibility", vis.heatmap === true ? "visible" : "none");
    const src = map.getSource("heatpts") as maplibregl.GeoJSONSource | undefined;
    if (!src) return;
    if (vis.heatmap !== true) {
      src.setData(emptyFc as never);
      return;
    }
    const visible = sampleHeatPoints(
      data.bookmarks.filter((b) => isVisible(b, folders) && bookmarkInTimeline(b, settings.timeline)),
    );
    src.setData({
      type: "FeatureCollection",
      features: visible.map((b) => ({
        type: "Feature" as const,
        properties: {},
        geometry: { type: "Point" as const, coordinates: [b.lng, b.lat] },
      })),
    } as never);
  }, [vis.heatmap, data.bookmarks, folders, settings.timeline, mapReady]);

  // --- Offline tile packs --------------------------------------------------
  const refreshPacks = useCallback(async () => {
    try {
      const stats = await getOfflineStorageStats();
      setPacks(stats.packs);
      setStorageStats(stats);
    } catch {
      setPacks([]);
      setStorageStats(null);
    }
  }, []);

  useEffect(() => {
    void refreshPacks();
    return () => packAbortRef.current?.abort();
  }, [refreshPacks]);

  async function downloadPack(pack: OfflineRegionPack) {
    if (packBusy) return;
    if (!navigator.onLine) {
      showToast(t(lang, "needOnline"));
      return;
    }
    const ac = new AbortController();
    packAbortRef.current = ac;
    setPackBusy(pack.id);
    setPackProgress({
      completed: 0,
      total: estimatePackTileCount(pack),
      failed: 0,
      bytes: 0,
    });
    const res = await downloadOfflinePack(pack, setPackProgress, ac.signal);
    setPackBusy(null);
    setPackProgress(null);
    packAbortRef.current = null;
    if (!res.aborted) showToast(t(lang, res.ok ? "downloadDone" : "downloadFailed"));
    await refreshPacks();
  }

  async function removePack(id: string) {
    await deleteOfflinePack(id);
    await refreshPacks();
  }

  // --- Layered offline regions (vector PMTiles over the standard base) ----
  async function loadRegionEntries(): Promise<RegionMapLibreEntry[]> {
    const metas = await listRegions();
    const entries: RegionMapLibreEntry[] = [];
    for (const meta of metas) {
      if (!meta.visible) continue;
      const blob = await getRegionBlob(meta.id);
      if (blob) entries.push({ meta, pmtiles: getRegionPMTiles(meta, blob) });
    }
    return entries;
  }

  function syncRegionsToCurrentMap() {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (regionLangRef.current !== null && regionLangRef.current !== lang) {
      // Label language is baked into the generated style layers: rebuild.
      for (const layer of map.getStyle?.()?.layers ?? []) {
        const source = (layer as { source?: unknown }).source;
        if (typeof source === "string" && source.startsWith(REGION_SOURCE_PREFIX)) {
          try {
            map.removeLayer(layer.id);
          } catch {
            /* layer already gone */
          }
        }
      }
      for (const entry of regionEntriesRef.current) {
        try {
          map.removeSource(`region:${entry.meta.id}`);
        } catch {
          /* source already gone */
        }
      }
    }
    regionLangRef.current = lang;
    const entries = settings.baseLayer === "standard" ? regionEntriesRef.current : [];
    syncSatelliteToMapLibre(map, maplibregl, entries, { beforeId: "tunisia-line" });
    syncRegionsToMapLibre(map, maplibregl, entries, { lang, beforeId: "tunisia-line" });
    const visible = sortRegionsForStacking(entries.map((e) => e.meta));
    const center = map.getCenter();
    applyRegionSymbolVisibility(map, visible, { lat: center.lat, lng: center.lng }, map.getZoom());
  }

  async function refreshRegions() {
    regionEntriesRef.current = await loadRegionEntries();
    syncRegionsToCurrentMap();
  }

  useEffect(() => {
    void (async () => {
      regionEntriesRef.current = await loadRegionEntries();
      syncRegionsToCurrentMap();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (mapReady) syncRegionsToCurrentMap();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady, settings.baseLayer, lang]);

  function toggleTilt() {
    const map = mapRef.current;
    if (!map) return;
    const next = !tilted;
    setTilted(next);
    if (next) {
      // Relief is only perceptible when tilted AND zoomed in: raise the
      // zoom to at least 9 when needed, never lower an existing closer zoom.
      map.easeTo({
        pitch: 65,
        ...(map.getZoom() < 9 ? { zoom: 9 } : {}),
        duration: 700,
      });
    } else {
      map.easeTo({ pitch: 0, duration: 700 });
    }
  }

  // --- Feature sources ----------------------------------------------------
  const geo = useMemo(() => {
    let routes = data.routes;
    let polygons = data.polygons;
    let circles = data.circles;
    if (override) {
      if (override.kind === "route" && override.points)
        routes = routes.map((r) => (r.id === override.id ? { ...r, points: override.points! } : r));
      if (override.kind === "zone" && override.points)
        polygons = polygons.map((p) =>
          p.id === override.id ? { ...p, points: override.points! } : p,
        );
      if (override.kind === "circle")
        circles = circles.map((c) =>
          c.id === override.id
            ? { ...c, center: override.center ?? c.center, radius: override.radius ?? c.radius }
            : c,
        );
    }
    const gj = buildGeoJson({
      markers: data.bookmarks,
      routes: vis.routes ? routes : [],
      polygons: vis.polygons ? polygons : [],
      circles: vis.polygons ? circles : [],
      folders,
      selected,
    });
    return gj;
  }, [
    data.routes,
    data.polygons,
    data.circles,
    data.bookmarks,
    vis.routes,
    vis.polygons,
    folders,
    selected,
    override,
  ]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    (map.getSource("lines") as maplibregl.GeoJSONSource | undefined)?.setData(geo.lines as never);
    (map.getSource("zones") as maplibregl.GeoJSONSource | undefined)?.setData(geo.zones as never);
  }, [geo, mapReady]);

  // Draft layer (route / zone / measure / circle preview)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const features: unknown[] = [];
    const lngLat = (p: LatLng) => [p[1], p[0]];
    if (tool === "circle" && circleCenter) {
      features.push({
        type: "Feature",
        properties: {},
        geometry: { type: "Point", coordinates: lngLat(circleCenter) },
      });
      if (circleEdge) {
        const r = haversineDistance(circleCenter, circleEdge);
        if (r > 0)
          features.push({
            type: "Feature",
            properties: {},
            geometry: { type: "Polygon", coordinates: [circleRing(circleCenter, r).map(lngLat)] },
          });
      }
    } else if (draft.length) {
      for (const p of draft)
        features.push({
          type: "Feature",
          properties: {},
          geometry: { type: "Point", coordinates: lngLat(p) },
        });
      if (draft.length >= 2)
        features.push({
          type: "Feature",
          properties: {},
          geometry: { type: "LineString", coordinates: draft.map(lngLat) },
        });
      if (draft.length >= 3 && (tool === "zone" || tool === "measure"))
        features.push({
          type: "Feature",
          properties: {},
          geometry: { type: "Polygon", coordinates: [[...draft, draft[0]!].map(lngLat)] },
        });
    }
    (map.getSource("draft") as maplibregl.GeoJSONSource | undefined)?.setData({
      type: "FeatureCollection",
      features,
    } as never);
  }, [draft, circleCenter, circleEdge, tool, mapReady]);

  // --- Selection helpers --------------------------------------------------
  const selectFeature = useCallback((ref: FeatureRef | null) => {
    if (ref) setBoundaryInfo(null);
    setSelected(ref);
    setEditing(false);
    setProfilePts(null);
    setProfile(null);
    if (ref) setTab("item");
  }, []);

  function onMapClick(e: maplibregl.MapMouseEvent) {
    const map = mapRef.current;
    if (!map) return;
    const { tool: tl, circleCenter: cc } = live.current;
    const ll: LatLng = [e.lngLat.lat, e.lngLat.lng];
    if (tl === "marker") {
      void createMarker(ll);
      return;
    }
    if (tl === "route" || tl === "zone" || tl === "measure") {
      setDraft((d) => [...d, ll]);
      return;
    }
    if (tl === "circle") {
      if (!cc) {
        setCircleCenter(ll);
        setCircleEdge(null);
      } else {
        const r = haversineDistance(cc, ll);
        if (r >= 1) void createCircle(cc, r);
      }
      return;
    }
    const hits = map.queryRenderedFeatures(e.point, { layers: ["route-hit", "zone-fill"] });
    const h = hits[0];
    if (h && h.properties) {
      selectFeature({ kind: h.properties["kind"] as FeatureKind, id: String(h.properties["id"]) });
      return;
    }
    // No user feature hit: identify the administrative boundary under the
    // point, delegations (more specific) before governorates.
    const propsOf = (f: (typeof hits)[number]) =>
      Object.fromEntries(
        Object.entries(f.properties ?? {}).map(([k, v]) => [k, String(v ?? "")]),
      );
    const delHits = map.queryRenderedFeatures(e.point, { layers: ["del-line"] });
    if (delHits[0]) {
      setBoundaryInfo({ level: "delegations", props: propsOf(delHits[0]) });
      selectFeature(null);
      return;
    }
    const govHits = map.queryRenderedFeatures(e.point, { layers: ["gov-fill", "gov-line"] });
    if (govHits[0]) {
      setBoundaryInfo({ level: "governorates", props: propsOf(govHits[0]) });
      selectFeature(null);
      return;
    }
    setBoundaryInfo(null);
    selectFeature(null);
  }
  // Handlers are registered once (map creation effect), so dispatch every
  // click to the latest render's handler — this must run on every render,
  // exactly like `live.current` above. Without it clicks are no-ops.
  onMapClickRef.current = onMapClick;

  // --- CRUD ---------------------------------------------------------------
  const nextName = (key: TranslationKey, n: number) => `${t(lang, key)} ${n + 1}`;

  async function createMarker(ll: LatLng) {
    const map = mapRef.current;
    const def = CATEGORY_DEFAULTS.general;
    const b: MapBookmark = {
      id: uid("bm"),
      name: nextName("g3Marker", data.bookmarks.length),
      lat: ll[0],
      lng: ll[1],
      zoom: map ? Math.round(map.getZoom()) : 12,
      note: "",
      createdAt: Date.now(),
      updatedAt: Date.now(),
      category: "general",
      icon: def.icon,
      color: def.color,
    };
    await mutate((d) => ({ ...d, bookmarks: [...d.bookmarks, b] }));
    setTool("none");
    selectFeature({ kind: "marker", id: b.id });
  }

  async function createCircle(center: LatLng, radius: number) {
    const now = Date.now();
    const c: GeoCircle = {
      id: uid("ci"),
      name: nextName("g3Circle", data.circles.length),
      description: "",
      category: "general",
      color: "#f59e0b",
      center,
      radius,
      createdAt: now,
      updatedAt: now,
    };
    await mutate((d) => ({ ...d, circles: [...d.circles, c] }));
    setCircleCenter(null);
    setCircleEdge(null);
    setTool("none");
    selectFeature({ kind: "circle", id: c.id });
  }

  async function finishDraft() {
    const now = Date.now();
    // Drop consecutive duplicates (a finishing double-click lands twice on
    // nearly the same spot) so saved drawings never contain zero-length steps.
    const cleaned = draft.filter(
      (p, i) =>
        i === 0 ||
        Math.abs(p[0] - draft[i - 1]![0]) > 1e-9 ||
        Math.abs(p[1] - draft[i - 1]![1]) > 1e-9,
    );
    if (tool === "route" && cleaned.length >= 2) {
      const r: GeoRoute = {
        id: uid("rt"),
        name: nextName("g3Path", data.routes.length),
        description: "",
        category: "general",
        color: "#22d3ee",
        style: "solid",
        points: cleaned,
        createdAt: now,
        updatedAt: now,
      };
      await mutate((d) => ({ ...d, routes: [...d.routes, r] }));
      endDrawing();
      selectFeature({ kind: "route", id: r.id });
    } else if (tool === "zone" && cleaned.length >= 3) {
      const z: GeoPolygon = {
        id: uid("pg"),
        name: nextName("g3Zone", data.polygons.length),
        description: "",
        category: "general",
        color: "#3b82f6",
        points: cleaned,
        createdAt: now,
        updatedAt: now,
      };
      await mutate((d) => ({ ...d, polygons: [...d.polygons, z] }));
      endDrawing();
      selectFeature({ kind: "zone", id: z.id });
    } else if (tool === "measure" && cleaned.length >= 2) {
      const parts = [`${t(lang, "distance")}: ${formatDistance(routeDistance(cleaned), lang, distanceUnit)}`];
      if (cleaned.length >= 3)
        parts.push(`${t(lang, "area")}: ${formatArea(polygonAreaSqMeters(cleaned), lang, areaUnit)}`);
      showToast(parts.join(" · "));
      endDrawing();
    }
  }
  finishDraftRef.current = () => {
    void finishDraft();
  };

  function endDrawing() {
    setTool("none");
    setDraft([]);
    setCircleCenter(null);
    setCircleEdge(null);
  }

  function pickTool(next: Tool) {
    setBoundaryInfo(null);
    setDraft([]);
    setCircleCenter(null);
    setCircleEdge(null);
    setSelected(null);
    setEditing(false);
    setTool((cur) => (cur === next ? "none" : next));
  }

  function patchItem(ref: FeatureRef, patch: Record<string, unknown>) {
    const upd = <T extends { id: string }>(arr: T[]): T[] =>
      arr.map((x) => (x.id === ref.id ? { ...x, ...patch, updatedAt: Date.now() } : x));
    void mutate((d) => {
      if (ref.kind === "marker") return { ...d, bookmarks: upd(d.bookmarks) };
      if (ref.kind === "route") return { ...d, routes: upd(d.routes) };
      if (ref.kind === "zone") return { ...d, polygons: upd(d.polygons) };
      return { ...d, circles: upd(d.circles) };
    });
  }

  function removeItem(ref: FeatureRef) {
    const removedPhotoId =
      ref.kind === "marker"
        ? data.bookmarks.find((x) => x.id === ref.id)?.photoId
        : undefined;
    void mutate((d) => ({
      ...d,
      bookmarks: ref.kind === "marker" ? d.bookmarks.filter((x) => x.id !== ref.id) : d.bookmarks,
      routes: ref.kind === "route" ? d.routes.filter((x) => x.id !== ref.id) : d.routes,
      polygons: ref.kind === "zone" ? d.polygons.filter((x) => x.id !== ref.id) : d.polygons,
      circles: ref.kind === "circle" ? d.circles.filter((x) => x.id !== ref.id) : d.circles,
    }));
    if (selected?.id === ref.id) selectFeature(null);
    if (removedPhotoId) void cleanupUnusedPhoto(removedPhotoId, data.bookmarks, ref.id);
  }

  function setBaseLayer(b: MapBaseLayer) {
    void mutate((d) => ({ ...d, geoSettings: { ...d.geoSettings, baseLayer: b } }));
  }

  async function getReportScene(toggles: OverlayToggles): Promise<ReportScene> {
    const map = mapRef.current;
    const container = containerRef.current;
    if (!map || !container) throw new MapCaptureError("Map is not ready");

    const gj = buildGeoJson({
      markers: data.bookmarks,
      routes: toggles.routes ? data.routes : [],
      polygons: toggles.zones ? data.polygons : [],
      circles: toggles.zones ? data.circles : [],
      folders: data.geoFolders,
      selected: null,
    });
    const baseCanvas = await captureMapLibreCanvas(map, async () => {
      const linesSrc = map.getSource("lines") as maplibregl.GeoJSONSource | undefined;
      const zonesSrc = map.getSource("zones") as maplibregl.GeoJSONSource | undefined;
      const savedLines = linesSrc?.getData();
      const savedZones = zonesSrc?.getData();
      linesSrc?.setData(gj.lines as never);
      zonesSrc?.setData(gj.zones as never);
      const markerDisplays: Array<[HTMLElement, string]> = [];
      markersRef.current.forEach((m, id) => {
        const b = data.bookmarks.find((x) => x.id === id);
        const hide =
          !toggles.markers || (b !== undefined && !bookmarkInTimeline(b, settings.timeline));
        if (!hide) return;
        const el = m.getElement();
        markerDisplays.push([el, el.style.display]);
        el.style.display = "none";
      });
      return () => {
        if (savedLines) linesSrc?.setData(savedLines as never);
        if (savedZones) zonesSrc?.setData(savedZones as never);
        markerDisplays.forEach(([el, disp]) => {
          el.style.display = disp;
        });
      };
    });

    const w = container.clientWidth;
    const h = container.clientHeight;
    const points: ReportPoint[] = [];
    const project = (lat: number, lng: number) => {
      const p = map.project([lng, lat]);
      return { x: p.x, y: p.y };
    };
    const inView = (x: number, y: number) => x >= -60 && y >= -60 && x <= w + 60 && y <= h + 60;

    if (toggles.markers) {
      for (const b of data.bookmarks) {
        if (!isVisible(b, data.geoFolders) || !bookmarkInTimeline(b, settings.timeline)) continue;
        const p = project(b.lat, b.lng);
        if (!inView(p.x, p.y)) continue;
        const cat = b.category ?? "general";
        points.push({
          x: p.x,
          y: p.y,
          name: b.name,
          lat: b.lat,
          lng: b.lng,
          note: b.note || undefined,
          dateLabel: b.eventDate ? formatEventDateLabel(b.eventDate, lang) : undefined,
          kind: "marker",
          color: b.color ?? CATEGORY_DEFAULTS[cat].color,
        });
      }
    }
    if (toggles.routes) {
      for (const r of data.routes) {
        if (!isVisible(r, data.geoFolders) || r.points.length < 2) continue;
        const first = r.points[0]!;
        const p = project(first[0], first[1]);
        if (!inView(p.x, p.y)) continue;
        points.push({
          x: p.x,
          y: p.y,
          name: r.name,
          lat: first[0],
          lng: first[1],
          kind: "route",
          color: r.color,
          extraLabel: formatDistance(routeDistance(r.points), lang, settings.distanceUnit),
        });
      }
    }
    if (toggles.zones) {
      for (const p of data.polygons) {
        if (!isVisible(p, data.geoFolders) || p.points.length < 3) continue;
        const lat = p.points.reduce((s, q) => s + q[0], 0) / p.points.length;
        const lng = p.points.reduce((s, q) => s + q[1], 0) / p.points.length;
        const c = project(lat, lng);
        if (!inView(c.x, c.y)) continue;
        points.push({
          x: c.x,
          y: c.y,
          name: p.name,
          lat,
          lng,
          kind: "zone",
          color: p.color,
          extraLabel: formatArea(polygonAreaSqMeters(p.points), lang, settings.areaUnit),
        });
      }
      for (const c of data.circles) {
        if (!isVisible(c, data.geoFolders)) continue;
        const p = project(c.center[0], c.center[1]);
        if (!inView(p.x, p.y)) continue;
        points.push({
          x: p.x,
          y: p.y,
          name: c.name,
          lat: c.center[0],
          lng: c.center[1],
          kind: "zone",
          color: c.color,
          extraLabel: formatArea(circleArea(c.radius), lang, settings.areaUnit),
        });
      }
    }

    const legend: ReportLegendEntry[] = [];
    const seenLegend = new Set<string>();
    for (const p of points) {
      const key = `${p.kind}:${p.color ?? ""}`;
      if (seenLegend.has(key) || !p.color) continue;
      seenLegend.add(key);
      let label = p.name;
      if (p.kind === "marker") {
        const b = data.bookmarks.find((x) => x.lat === p.lat && x.lng === p.lng);
        label = b ? t(lang, catKey(b.category ?? "general")) : p.name;
      } else if (p.kind === "route") {
        label = t(lang, "routes");
      } else {
        label = t(lang, "zones");
      }
      legend.push({ label, color: p.color });
    }

    const center = map.getCenter();
    const p0 = map.project(center);
    const p1latLng = map.unproject([p0.x + 100, p0.y]);
    const mpp = haversineDistance([center.lat, center.lng], [p1latLng.lat, p1latLng.lng]) / 100;

    return {
      baseCanvas,
      width: w,
      height: h,
      points,
      legend,
      metersPerPixel: mpp,
      bearingDeg: map.getBearing(),
      attribution: [
        {
          standard: "© OpenStreetMap contributors",
          terrain: "© OpenTopoMap (CC-BY-SA)",
          aerial: "Tiles © Esri — Maxar, Earthstar Geographics",
        }[settings.baseLayer],
        ...(settings.baseLayer === "standard" &&
        regionEntriesRef.current.some((e) => isRasterRegion(e.meta) && e.meta.visible)
          ? [
              ...new Set(
                regionEntriesRef.current
                  .filter((e) => isRasterRegion(e.meta) && e.meta.visible)
                  .map((e) => satelliteAttributionForRegion(e.meta)),
              ),
              t(lang, "satelliteLicenseNc"),
            ]
          : []),
      ].join(" · "),
      scaleLabel: formatDistance(niceScaleBar(mpp).meters, lang, settings.distanceUnit),
    };
  }

  function setVis(key: keyof typeof vis, value: boolean) {
    void mutate((d) => ({
      ...d,
      geoSettings: { ...d.geoSettings, visibility: { ...d.geoSettings.visibility, [key]: value } },
    }));
  }

  // --- Current selection data --------------------------------------------
  const sel = useMemo(() => {
    if (!selected) return null;
    if (selected.kind === "marker") return data.bookmarks.find((x) => x.id === selected.id) ?? null;
    if (selected.kind === "route") return data.routes.find((x) => x.id === selected.id) ?? null;
    if (selected.kind === "zone") return data.polygons.find((x) => x.id === selected.id) ?? null;
    return data.circles.find((x) => x.id === selected.id) ?? null;
  }, [selected, data.bookmarks, data.routes, data.polygons, data.circles]);

  useEffect(() => {
    if (selected && !sel) setSelected(null);
  }, [selected, sel]);

  // Release cached photo object URLs when leaving the screen.
  useEffect(() => {
    return () => releaseAllMarkerPhotoUrls();
  }, []);

  // --- Markers (photo blobs resolve async; missing blob falls back to glyph) ---
  useEffect(() => {
    const map = mapRef.current;
    let cancelled = false;
    if (map && mapReady) {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current.clear();
      if (vis.markers) {
        const visibleBookmarks = data.bookmarks.filter(
          (b) => isVisible(b, folders) && bookmarkInTimeline(b, settings.timeline),
        );
        void (async () => {
          const urls = new Map<string, string | null>();
          await Promise.all(
            visibleBookmarks.map(async (b) => {
              if (b.photoId) urls.set(b.id, await resolveMarkerPhotoUrl(b.photoId));
            }),
          );
          if (cancelled || mapRef.current !== map) return;
          for (const b of visibleBookmarks) {
            const isSel = selected?.kind === "marker" && selected.id === b.id;
            const el = document.createElement("div");
            el.style.cursor = "pointer";
            const ms = effectiveMarkerStyle(b);
            const photoUrl = urls.get(b.id) ?? null;
            el.innerHTML = photoUrl
              ? markerPhotoHtml(photoUrl, ms.size, isSel, ms.color)
              : markerSvgHtml(ms.icon, ms.color, isSel, ms.size);
            el.title = b.name;
            el.addEventListener("click", (ev) => {
              ev.stopPropagation();
              if (live.current.tool === "none") {
                selectFeature({ kind: "marker", id: b.id });
                setDetailId(b.id);
              }
            });
            const marker = new maplibregl.Marker({ element: el, draggable: isSel })
              .setLngLat([b.lng, b.lat])
              .addTo(map);
            marker.on("dragend", () => {
              const p = marker.getLngLat();
              void mutate((d) => ({
                ...d,
                bookmarks: d.bookmarks.map((x) =>
                  x.id === b.id ? { ...x, lat: p.lat, lng: p.lng, updatedAt: Date.now() } : x,
                ),
              }));
            });
            markersRef.current.set(b.id, marker);
          }
        })();
      }
    }
    return () => {
      cancelled = true;
    };
  }, [data.bookmarks, folders, vis.markers, selected, mapReady, mutate, selectFeature, settings.timeline]);

  // --- Vertex / radius handles (editing) ----------------------------------
  useEffect(() => {
    const map = mapRef.current;
    handlesRef.current.forEach((m) => m.remove());
    handlesRef.current = [];
    if (!map || !mapReady || !editing || !selected || !sel) return;

    const handle = (lngLat: LatLng, kind: "vertex" | "mid" | "radius") => {
      const el = document.createElement("div");
      const size = kind === "mid" ? 10 : 16;
      el.style.cssText = `width:${size}px;height:${size}px;border-radius:50%;background:${kind === "mid" ? "rgba(255,255,255,.55)" : "#fff"};border:2px solid ${kind === "radius" ? "#f59e0b" : "#0b1220"};cursor:${kind === "mid" ? "copy" : "grab"};box-shadow:0 0 0 2px rgba(34,211,238,.6);touch-action:none;`;
      return new maplibregl.Marker({ element: el, draggable: kind !== "mid" })
        .setLngLat([lngLat[1], lngLat[0]])
        .addTo(map);
    };

    if (selected.kind === "route" || selected.kind === "zone") {
      const pts = (sel as GeoRoute | GeoPolygon).points;
      const closed = selected.kind === "zone";
      const minPts = closed ? 3 : 2;
      const persist = (next: LatLng[]) => {
        setOverride(null);
        patchItem(selected, { points: next });
      };
      pts.forEach((p, i) => {
        const m = handle(p, "vertex");
        m.on("drag", () => {
          const ll = m.getLngLat();
          const next = pts.map((q, j) => (j === i ? ([ll.lat, ll.lng] as LatLng) : q));
          setOverride({ kind: selected.kind, id: selected.id, points: next });
        });
        m.on("dragend", () => {
          const ll = m.getLngLat();
          persist(pts.map((q, j) => (j === i ? ([ll.lat, ll.lng] as LatLng) : q)));
        });
        m.getElement().addEventListener("dblclick", (ev) => {
          ev.stopPropagation();
          if (pts.length > minPts) persist(pts.filter((_, j) => j !== i));
        });
        handlesRef.current.push(m);
      });
      const segCount = closed ? pts.length : pts.length - 1;
      for (let i = 0; i < segCount; i++) {
        const a = pts[i]!;
        const b = pts[(i + 1) % pts.length]!;
        const mid: LatLng = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const m = handle(mid, "mid");
        m.getElement().addEventListener("click", (ev) => {
          ev.stopPropagation();
          persist([...pts.slice(0, i + 1), mid, ...pts.slice(i + 1)]);
        });
        handlesRef.current.push(m);
      }
    } else if (selected.kind === "circle") {
      const c = sel as GeoCircle;
      const centerM = handle(c.center, "vertex");
      centerM.on("drag", () => {
        const ll = centerM.getLngLat();
        setOverride({ kind: "circle", id: c.id, center: [ll.lat, ll.lng], radius: c.radius });
      });
      centerM.on("dragend", () => {
        const ll = centerM.getLngLat();
        setOverride(null);
        patchItem(selected, { center: [ll.lat, ll.lng] });
      });
      const edge = destinationPoint(c.center[0], c.center[1], 90, c.radius);
      const radM = handle(edge, "radius");
      radM.on("drag", () => {
        const ll = radM.getLngLat();
        setOverride({
          kind: "circle",
          id: c.id,
          center: c.center,
          radius: Math.max(1, haversineDistance(c.center, [ll.lat, ll.lng])),
        });
      });
      radM.on("dragend", () => {
        const ll = radM.getLngLat();
        setOverride(null);
        patchItem(selected, {
          radius: Math.max(1, Math.round(haversineDistance(c.center, [ll.lat, ll.lng]))),
        });
      });
      handlesRef.current.push(centerM, radM);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, selected, sel, mapReady]);

  // --- Elevation profile --------------------------------------------------
  useEffect(() => {
    if (!profilePts || profilePts.length < 2) {
      setProfile(null);
      return;
    }
    let cancelled = false;
    setProfile("loading");
    void elevationProfile(profilePts).then((s) => {
      if (!cancelled) setProfile(s);
    });
    return () => {
      cancelled = true;
    };
  }, [profilePts]);

  useEffect(() => {
    if (Array.isArray(profile))
      profileBoxRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [profile]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (!hoverSample) {
      hoverMarkerRef.current?.remove();
      hoverMarkerRef.current = null;
      return;
    }
    if (!hoverMarkerRef.current) {
      const el = document.createElement("div");
      el.style.cssText =
        "width:14px;height:14px;border-radius:50%;background:#f59e0b;border:2px solid #0b1220;box-shadow:0 0 10px #f59e0b;pointer-events:none;";
      hoverMarkerRef.current = new maplibregl.Marker({ element: el })
        .setLngLat([hoverSample.lng, hoverSample.lat])
        .addTo(map);
    } else {
      hoverMarkerRef.current.setLngLat([hoverSample.lng, hoverSample.lat]);
    }
  }, [hoverSample, mapReady]);

  // --- View helpers -------------------------------------------------------
  function fitTo(points: LatLng[]) {
    const b = bounds(points);
    if (b) mapRef.current?.fitBounds(b, { padding: 70, maxZoom: 16, duration: 900 });
  }

  function pointsOf(ref: FeatureRef): LatLng[] {
    if (ref.kind === "marker") {
      const b = data.bookmarks.find((x) => x.id === ref.id);
      return b ? [[b.lat, b.lng]] : [];
    }
    if (ref.kind === "route") return data.routes.find((x) => x.id === ref.id)?.points ?? [];
    if (ref.kind === "zone") return data.polygons.find((x) => x.id === ref.id)?.points ?? [];
    const c = data.circles.find((x) => x.id === ref.id);
    return c ? circleRing(c.center, c.radius) : [];
  }

  function zoomTo(ref: FeatureRef) {
    const pts = pointsOf(ref);
    if (pts.length === 1)
      mapRef.current?.flyTo({ center: [pts[0]![1], pts[0]![0]], zoom: 15, duration: 900 });
    else fitTo(pts);
  }

  function fitAll() {
    const all: LatLng[] = [
      ...data.bookmarks.map((b): LatLng => [b.lat, b.lng]),
      ...data.routes.flatMap((r) => r.points),
      ...data.polygons.flatMap((p) => p.points),
      ...data.circles.flatMap((c) => circleRing(c.center, c.radius)),
    ];
    fitTo(all);
  }

  // --- Search (same behavior as the 2D map: local places, coordinates, online fallback) ---
  function showSearchPin(lat: number, lng: number, label: string) {
    const map = mapRef.current;
    if (!map) return;
    searchMarkerRef.current?.remove();
    const el = document.createElement("div");
    el.style.cssText =
      "width:18px;height:18px;border-radius:50%;background:rgba(34,211,238,.25);border:3px solid #22d3ee;box-shadow:0 0 0 2px rgba(11,18,32,.8);cursor:pointer;";
    el.title = label;
    searchMarkerRef.current = new maplibregl.Marker({ element: el })
      .setLngLat([lng, lat])
      .addTo(map);
  }

  function pickSearchResult(lat: number, lng: number, label: string, zoom = 12) {
    mapRef.current?.flyTo({ center: [lng, lat], zoom, duration: 900 });
    showSearchPin(lat, lng, label);
    setPlaceResults([]);
    setOnlineResults([]);
    setSearchQuery("");
  }

  function onSearchQueryChange(v: string) {
    setSearchQuery(v);
    setOnlineResults([]);
    setPlaceResults(parseCoordinates(v).ok ? [] : searchTunisiaPlaces(v, 6));
  }

  async function searchLocation() {
    const q = searchQuery.trim();
    if (!q) return;
    const coords = parseCoordinates(q);
    if (coords.ok) {
      pickSearchResult(coords.lat, coords.lng, formatDD(coords.lat, coords.lng), 13);
      return;
    }
    if (coords.reason !== "not_coords") {
      showToast(
        t(lang, coords.reason === "out_of_range" ? "g3CoordsOutOfRange" : "g3CoordsInvalidDms"),
      );
      return;
    }
    setPlaceResults(searchTunisiaPlaces(q, 6));
    if (!navigator.onLine) return;
    setSearching(true);
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(q)}`,
        { headers: { Accept: "application/json" } },
      );
      const json: unknown = await res.json();
      setOnlineResults(
        Array.isArray(json)
          ? (json as Array<{ display_name: string; lat: string; lon: string }>)
          : [],
      );
    } catch {
      setOnlineResults([]);
      showToast(t(lang, "g3SearchUnavailable"));
    } finally {
      setSearching(false);
    }
  }

  function exportKml() {
    const asPolys: GeoPolygon[] = data.circles.map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description,
      category: c.category,
      color: c.color,
      points: circleRing(c.center, c.radius).slice(0, -1),
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
    }));
    const polygons = [...data.polygons, ...asPolys];
    if (!data.bookmarks.length && !data.routes.length && !polygons.length) {
      showToast(t(lang, "kmlEmptyExport"));
      return;
    }
    const kml = exportGeoToKml({ markers: data.bookmarks, routes: data.routes, polygons });
    const url = URL.createObjectURL(
      new Blob([kml], { type: "application/vnd.google-earth.kml+xml" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `TIU-geo-${new Date().toISOString().slice(0, 10)}.kml`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function proceedKmlImport(res: KmlImportResult, hash: string, fileName: string) {
    const photoByKey = new Map<string, string>();
    for (const img of res.images) {
      const stored = await storeMarkerPhoto(
        new globalThis.File([img.blob], img.name, { type: img.blob.type || "image/png" }),
      );
      if (stored.ok) photoByKey.set(img.key, stored.photoId);
    }
    const iconByMarker = new Map(res.markerIcons.map((e) => [e.markerId, e.imageKey]));
    const markers = res.markers.map((m) => {
      const key = iconByMarker.get(m.id);
      const photoId = key ? photoByKey.get(key) : undefined;
      if (photoId) return { ...m, photoId };
      const img = key ? res.images.find((i) => i.key === key) : undefined;
      return img ? { ...m, icon: kmlIconForImageName(img.name) } : m;
    });
    const photoIds = [...photoByKey.values()];
    const saved = await mutate((d) => ({
      ...d,
      bookmarks: [...d.bookmarks, ...markers],
      routes: [...d.routes, ...res.routes],
      polygons: [...d.polygons, ...res.polygons],
      geoFolders: [...d.geoFolders, ...res.folders],
      kmlImports: [
        ...(hash ? [{ hash, name: fileName, at: Date.now() }] : []),
        ...(d.kmlImports ?? []),
      ].slice(0, 50),
    }));
    if (!saved) {
      await cleanupUnusedOwnedFiles(photoIds, data.bookmarks);
      showToast(t(lang, "saveFailed"));
      return;
    }
    setKmlReport({
      summary: res.summary,
      skipped: res.skipped,
      undo: {
        markerIds: markers.map((m) => m.id),
        routeIds: res.routes.map((r) => r.id),
        polygonIds: res.polygons.map((p) => p.id),
        folderIds: res.folders.map((f) => f.id),
        photoIds,
      },
    });
    fitTo([
      ...markers.map((m): LatLng => [m.lat, m.lng]),
      ...res.routes.flatMap((r) => r.points),
      ...res.polygons.flatMap((p) => p.points),
    ]);
    showToast(
      `${t(lang, "kmlImported")}: ${markers.length + res.routes.length + res.polygons.length}`,
    );
  }

  async function undoKmlImport() {
    const report = kmlReport;
    if (!report) return;
    const u = report.undo;
    const saved = await mutate((d) => ({
      ...d,
      bookmarks: d.bookmarks.filter((b) => !u.markerIds.includes(b.id)),
      routes: d.routes.filter((r) => !u.routeIds.includes(r.id)),
      polygons: d.polygons.filter((p) => !u.polygonIds.includes(p.id)),
      geoFolders: d.geoFolders.filter((f) => !u.folderIds.includes(f.id)),
    }));
    if (!saved) return;
    const remaining = data.bookmarks.filter((b) => !u.markerIds.includes(b.id));
    await cleanupUnusedOwnedFiles(u.photoIds, remaining);
    setKmlReport(null);
    showToast(t(lang, "undoApplied"));
  }

  async function onKmlFile(file: globalThis.File | undefined) {
    if (!file) return;
    if (file.size > MAX_KML_FILE_BYTES) {
      showToast(t(lang, "kmlTooLarge"));
      return;
    }
    let hash = "";
    try {
      hash = await hashBlob(file);
    } catch {
      hash = "";
    }
    const res = await importKmlOrKmzFile(file);
    if ("error" in res) {
      showToast(
        t(
          lang,
          res.error === "no_features"
            ? "kmlNothing"
            : res.error === "too_large"
              ? "kmlTooLarge"
              : "kmlInvalid",
        ),
      );
      return;
    }
    if (hash && findDuplicateKmlImport(data.kmlImports, hash)) {
      setPendingKmlDuplicate({ res, hash, fileName: file.name });
      return;
    }
    await proceedKmlImport(res, hash, file.name);
  }

  async function onGeoJsonFile(file: globalThis.File | undefined) {
    if (!file) return;
    let parsed: ReturnType<typeof parseGeoJson> = null;
    try {
      parsed = parseGeoJson(JSON.parse(await file.text()));
    } catch {
      parsed = null;
    }
    const count = parsed
      ? parsed.markers.length + parsed.routes.length + parsed.polygons.length
      : 0;
    if (!parsed || count === 0) {
      showToast(t(lang, "g3GeoJsonInvalid"));
      return;
    }
    const saved = await mutate((d) => ({
      ...d,
      bookmarks: [...d.bookmarks, ...parsed.markers],
      routes: [...d.routes, ...parsed.routes],
      polygons: [...d.polygons, ...parsed.polygons],
    }));
    fitTo([
      ...parsed.markers.map((m): LatLng => [m.lat, m.lng]),
      ...parsed.routes.flatMap((r) => r.points),
      ...parsed.polygons.flatMap((p) => p.points),
    ]);
    if (saved) showToast(`${t(lang, "g3GeoJsonImported")}: ${count}`);
  }

  // Tile-archive (.pmtiles) import now lives in the Regions panel above:
  // valid vector archives become layered offline regions; invalid or
  // raster files are rejected there with a clear message.

  // --- HUD ----------------------------------------------------------------
  const draftHud = useMemo(() => {
    if (tool === "circle") {
      if (!circleCenter) return t(lang, "g3CircleHint");
      const r = circleEdge ? haversineDistance(circleCenter, circleEdge) : 0;
      return `${t(lang, "g3Radius")}: ${Math.round(r)} · ${t(lang, "area")}: ${formatArea(circleArea(r), lang, areaUnit)}`;
    }
    if (tool === "none" || tool === "marker") return null;
    if (draft.length === 0) return t(lang, "g3DrawHint");
    const parts = [`${t(lang, "distance")}: ${formatDistance(routeDistance(draft), lang, distanceUnit)}`];
    if (draft.length >= 3 && (tool === "zone" || tool === "measure")) {
      parts.push(`${t(lang, "area")}: ${formatArea(polygonAreaSqMeters(draft), lang, areaUnit)}`);
      parts.push(`${t(lang, "perimeter")}: ${formatDistance(polygonPerimeter(draft), lang, distanceUnit)}`);
    }
    return parts.join(" · ");
  }, [tool, draft, circleCenter, circleEdge, lang, distanceUnit, areaUnit]);

  const tools: Array<{ id: Tool; icon: React.ElementType; label: TranslationKey }> = [
    { id: "marker", icon: MapPin, label: "g3Marker" },
    { id: "route", icon: RouteIcon, label: "g3Path" },
    { id: "zone", icon: Pentagon, label: "g3Zone" },
    { id: "circle", icon: CircleIcon, label: "g3Circle" },
    { id: "measure", icon: Ruler, label: "g3Measure" },
  ];

  const nameOf = (ref: FeatureRef) => {
    const list: Array<{ id: string; name: string }> =
      ref.kind === "marker"
        ? data.bookmarks
        : ref.kind === "route"
          ? data.routes
          : ref.kind === "zone"
            ? data.polygons
            : data.circles;
    return list.find((x) => x.id === ref.id)?.name ?? "";
  };

  // --- Inspector ----------------------------------------------------------
  function renderInspector() {
    if (!selected || !sel) return <p className="text-xs text-surface-400">{t(lang, "g3Empty")}</p>;
    const it = sel as MapBookmark & GeoRoute & GeoPolygon & GeoCircle;
    const pts: LatLng[] = selected.kind === "route" || selected.kind === "zone" ? it.points : [];
    const profileSource: LatLng[] | null =
      selected.kind === "route"
        ? it.points
        : selected.kind === "zone"
          ? [...it.points, it.points[0]!]
          : null;
    const validCoord = (field: "lat" | "lng", v: number) =>
      Number.isFinite(v) && (field === "lat" ? v >= -90 && v <= 90 : v >= -180 && v <= 180);
    const commitMarkerCoord = (field: "lat" | "lng", raw: string) => {
      const v = Number(raw);
      if (validCoord(field, v)) patchItem(selected, { [field]: v });
    };
    const commitPointCoord = (field: "lat" | "lng", idx: number, raw: string) => {
      const v = Number(raw);
      if (!validCoord(field, v)) return;
      patchItem(selected, {
        points: pts.map((p, i) => (i === idx ? [field === "lat" ? v : p[0], field === "lng" ? v : p[1]] as LatLng : p)),
      });
    };
    return (
      <div className="space-y-3">
        <input
          className={fieldCls}
          value={it.name}
          onChange={(e) => patchItem(selected, { name: e.target.value })}
          aria-label={t(lang, "geoName")}
        />
        <textarea
          className={fieldCls}
          rows={2}
          value={selected.kind === "marker" ? it.note : it.description}
          onChange={(e) =>
            patchItem(
              selected,
              selected.kind === "marker"
                ? { note: e.target.value }
                : { description: e.target.value },
            )
          }
          placeholder={t(lang, "geoNote")}
        />
        {selected.kind === "marker" && (
          <MarkerPhotoPicker
            photoId={it.photoId}
            onChange={(pid) => {
              const old = it.photoId;
              patchItem(selected, { photoId: pid });
              if (old && old !== pid) void cleanupUnusedPhoto(old, data.bookmarks, selected.id);
            }}
          />
        )}
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs text-surface-400">
            {t(lang, "geoCategory")}
            <CustomSelect
              className={`${fieldCls} mt-1 flex items-center justify-between gap-2 cursor-pointer`}
              value={it.category ?? "general"}
              onChange={(v) => {
                const c = v as GeoCategory;
                patchItem(selected, { category: c });
              }}
              ariaLabel={t(lang, "geoCategory")}
              options={GEO_CATEGORIES.map((c) => ({ value: c, label: t(lang, catKey(c)) }))}
            />
          </label>
          <label className="text-xs text-surface-400">
            {t(lang, "g3Folder")}
            <CustomSelect
              className={`${fieldCls} mt-1 flex items-center justify-between gap-2 cursor-pointer`}
              value={it.folderId ?? ""}
              onChange={(v) => patchItem(selected, { folderId: v || undefined })}
              ariaLabel={t(lang, "g3Folder")}
              options={[
                { value: "", label: t(lang, "g3NoFolder") },
                ...folders.map((f) => ({ value: f.id, label: f.name })),
              ]}
            />
          </label>
        </div>
        <ColorRow
          lang={lang}
          value={it.color ?? "#22d3ee"}
          onChange={(c) => patchItem(selected, { color: c })}
        />
        {selected.kind === "marker" && (
          <div className="flex flex-wrap gap-2">
            {MARKER_ICONS.map((ic) => (
              <button
                key={ic}
                onClick={() => patchItem(selected, { icon: ic })}
                aria-pressed={it.icon === ic}
                aria-label={ic}
                className={`rounded-full ${it.icon === ic ? "ring-2 ring-accent-500" : "opacity-70"}`}
                dangerouslySetInnerHTML={{
                  __html: markerSvgHtml(
                    ic,
                    effectiveMarkerStyle(it).color,
                    false,
                    effectiveMarkerStyle(it).size,
                  ),
                }}
              />
            ))}
          </div>
        )}
        {selected.kind === "marker" && (
          <MarkerSizeControl
            key={`${it.id}-${effectiveMarkerStyle(it).size}`}
            label={t(lang, "markerSize")}
            value={effectiveMarkerStyle(it).size}
            onCommit={(size) => patchItem(selected, { iconSize: size })}
          />
        )}
        {selected.kind === "route" && (
          <div className="flex gap-2">
            {(["solid", "dashed", "dotted"] as RouteLineStyle[]).map((s) => (
              <button
                key={s}
                onClick={() => patchItem(selected, { style: s })}
                className={`${chipCls} flex-1 justify-center ${it.style === s ? activeChip : ""}`}
              >
                {t(lang, `style_${s}` as TranslationKey)}
              </button>
            ))}
          </div>
        )}
        {selected.kind === "circle" && (
          <label className="text-xs text-surface-400 block">
            {t(lang, "g3Radius")}
            <input
              type="number"
              min={1}
              className={`${fieldCls} mt-1`}
              value={Math.round(it.radius)}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (v >= 1) patchItem(selected, { radius: v });
              }}
            />
          </label>
        )}
        <div className="text-[11px] text-surface-400 space-y-0.5">
          {selected.kind === "marker" && (
            <p dir="ltr">
              {formatDD(it.lat, it.lng)} · {formatDMS(it.lat, it.lng)}
            </p>
          )}
          {selected.kind === "route" && (
            <p>
              {t(lang, "distance")}: {formatDistance(routeDistance(pts), lang, distanceUnit)}
            </p>
          )}
          {selected.kind === "zone" && (
            <p>
              {t(lang, "area")}: {formatArea(polygonAreaSqMeters(pts), lang, areaUnit)} ·{" "}
              {t(lang, "perimeter")}: {formatDistance(polygonPerimeter(pts), lang, distanceUnit)}
            </p>
          )}
          {selected.kind === "circle" && (
            <>
              <p>
                {t(lang, "area")}: {formatArea(circleArea(it.radius), lang, areaUnit)}
              </p>
              <p dir="ltr">{formatDD(it.center[0], it.center[1])}</p>
            </>
          )}
        </div>
        {selected.kind === "marker" && (
          <div className="grid grid-cols-2 gap-2" dir="ltr">
            <label className="text-xs text-surface-400">
              {t(lang, "latitude")}
              <input
                key={`${it.id}-lat-${it.lat}`}
                type="number"
                step="any"
                defaultValue={it.lat}
                aria-label={t(lang, "latitude")}
                onBlur={(e) => commitMarkerCoord("lat", e.currentTarget.value)}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                className={`${fieldCls} mt-1`}
              />
            </label>
            <label className="text-xs text-surface-400">
              {t(lang, "longitude")}
              <input
                key={`${it.id}-lng-${it.lng}`}
                type="number"
                step="any"
                defaultValue={it.lng}
                aria-label={t(lang, "longitude")}
                onBlur={(e) => commitMarkerCoord("lng", e.currentTarget.value)}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                className={`${fieldCls} mt-1`}
              />
            </label>
          </div>
        )}
        {(selected.kind === "route" || selected.kind === "zone") && (
          <div className="space-y-1">
            <p className="text-xs font-semibold text-surface-400">{t(lang, "g3EditPoints")}</p>
            {pts.map((p, i) => (
              <div key={`${i}-${p[0]}-${p[1]}`} className="flex items-center gap-1" dir="ltr">
                <span className="text-[11px] text-surface-400 w-5 shrink-0 text-center">
                  {i + 1}
                </span>
                <input
                  type="number"
                  step="any"
                  defaultValue={p[0]}
                  aria-label={`${t(lang, "latitude")} ${i + 1}`}
                  onBlur={(e) => commitPointCoord("lat", i, e.currentTarget.value)}
                  onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                  className="flex-1 min-w-0 glass rounded-lg px-2 py-1 text-xs outline-hidden"
                />
                <input
                  type="number"
                  step="any"
                  defaultValue={p[1]}
                  aria-label={`${t(lang, "longitude")} ${i + 1}`}
                  onBlur={(e) => commitPointCoord("lng", i, e.currentTarget.value)}
                  onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                  className="flex-1 min-w-0 glass rounded-lg px-2 py-1 text-xs outline-hidden"
                />
                <button
                  onClick={() =>
                    patchItem(selected, { points: pts.filter((_, j) => j !== i) })
                  }
                  disabled={pts.length <= (selected.kind === "zone" ? 3 : 2)}
                  className="p-1.5 text-surface-400 hover:text-red-500 disabled:opacity-30 shrink-0"
                  aria-label={`${t(lang, "delete")} ${i + 1}`}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          {selected.kind !== "marker" && (
            <button
              onClick={() => setEditing((v) => !v)}
              className={`${chipCls} ${editing ? activeChip : ""}`}
            >
              <Pencil size={14} />
              {t(lang, editing ? "doneEditing" : "editVertices")}
            </button>
          )}
          {profileSource && (
            <button onClick={() => setProfilePts(profileSource)} className={chipCls}>
              <Mountain size={14} />
              {t(lang, "g3Profile")}
            </button>
          )}
          <button onClick={() => zoomTo(selected)} className={chipCls}>
            <Crosshair size={14} />
            {t(lang, "g3Zoom")}
          </button>
          <button
            onClick={() => setConfirmDel({ ref: selected })}
            className={`${chipCls} text-red-500`}
          >
            <Trash2 size={14} />
            {t(lang, "delete")}
          </button>
        </div>
        {editing && selected.kind !== "marker" && (
          <p className="text-[11px] text-surface-400">{t(lang, "g3Dblclick")}</p>
        )}
        {profile === "loading" && (
          <p className="text-xs text-surface-400">{t(lang, "g3ProfileLoading")}</p>
        )}
        {Array.isArray(profile) && (
          <div ref={profileBoxRef}>
            <ElevationProfile lang={lang} samples={profile} onHover={setHoverSample} distanceUnit={distanceUnit} />
          </div>
        )}
      </div>
    );
  }

  const tabBtn = (id: Exclude<PanelTab, null>, label: string) => (
    <button
      key={id}
      onClick={() => setTab(id)}
      className={`flex-1 py-2 text-xs font-semibold border-b-2 ${tab === id ? "border-accent-500 text-accent-500" : "border-transparent text-surface-400"}`}
    >
      {label}
    </button>
  );


  // Terrain needs DEM tiles: online they stream via the tiu-tile protocol;
  // offline only downloaded packs / previously cached DEM tiles exist.
  const hasDemData =
    (storageStats?.layers?.dem?.tiles ?? 0) > 0 ||
    (storageStats?.packs.some((p) => p.layer === "dem") ?? false);
  const showDemOfflineHint = !online && storageStats !== null && !hasDemData;

  return (
    <div className="space-y-3 max-w-7xl mx-auto">
      {!online && (
        <div className="glass rounded-2xl p-3 flex items-center justify-between gap-2 text-xs text-amber-500">
          <span>{t(lang, "g3NeedOnline")}</span>
          <Link to={PAGE_PATHS.geo} className="underline whitespace-nowrap">
            {t(lang, "g3Open2d")}
          </Link>
        </div>
      )}
      {showDemOfflineHint && (
        <div
          data-testid="geo3d-dem-offline-hint"
          className="glass rounded-2xl p-3 flex items-center gap-2 text-xs text-amber-500"
        >
          <Mountain size={15} className="shrink-0" />
          <span>{t(lang, "g3DemOfflineHint")}</span>
        </div>
      )}
      {demLoadFailed && (
        <div
          data-testid="geo3d-dem-error-hint"
          className="glass rounded-2xl p-3 flex items-center gap-2 text-xs text-red-400"
        >
          <Mountain size={15} className="shrink-0" />
          <span>{t(lang, "g3DemLoadFailed")}</span>
        </div>
      )}
      {webglLost && (
        <div
          data-testid="geo3d-webgl-lost-hint"
          className="glass rounded-2xl p-3 flex items-center justify-between gap-2 text-xs text-red-400"
        >
          <span>{t(lang, "g3WebglLost")}</span>
          <button
            onClick={() => {
              setWebglLost(false);
              setMapRetry((v) => v + 1);
            }}
            className={`${chipCls} justify-center shrink-0`}
          >
            {t(lang, "retry")}
          </button>
        </div>
      )}

      <div className="glass rounded-2xl overflow-hidden relative isolate h-[calc(100dvh-8.5rem)] min-h-[480px]">
        {/* MapLibre forces position:relative on its container, so it gets its own sized wrapper. */}
        <div className="absolute inset-0">
          <div ref={containerRef} data-testid="geo3d-map" className="w-full h-full" />
        </div>

        {/* Map failed to initialize (e.g. WebGL unavailable): explain + retry instead of a blank screen. */}
        {mapError && (
          <div className="absolute inset-0 z-30 flex items-center justify-center p-4">
            <div className="glass rounded-2xl p-4 max-w-sm text-center space-y-3">
              <p className="text-sm text-surface-600 dark:text-surface-300">
                {t(lang, "g3MapLoadFailed")}
              </p>
              <button
                onClick={() => {
                  setMapError(false);
                  setMapRetry((v) => v + 1);
                }}
                className={`${chipCls} justify-center mx-auto text-accent-500`}
              >
                {t(lang, "retry")}
              </button>
            </div>
          </div>
        )}

        {/* Tool bar */}
        <div className="absolute top-3 left-3 right-14 z-10 pointer-events-none">
          <div
            className="flex gap-1.5 overflow-x-auto pb-1 pointer-events-auto"
            dir={lang === "ar" ? "rtl" : "ltr"}
          >
            {tools.map(({ id, icon: Icon, label }) => (
              <button
                key={id}
                onClick={() => pickTool(id)}
                aria-pressed={tool === id}
                className={`${chipCls} shrink-0 backdrop-blur ${tool === id ? activeChip : ""}`}
              >
                <Icon size={15} />
                {t(lang, label)}
              </button>
            ))}
            <button
              onClick={() => setTab((v) => (v === "view" ? null : "view"))}
              className={`${chipCls} shrink-0 backdrop-blur ${tab === "view" ? activeChip : ""}`}
            >
              <Globe2 size={15} />
              {t(lang, "layers")}
            </button>
            <button
              onClick={() => setTab((v) => (v === "layers" ? null : "layers"))}
              className={`${chipCls} shrink-0 backdrop-blur ${tab === "layers" ? activeChip : ""}`}
            >
              <Layers size={15} />
              {t(lang, "g3Places")}
            </button>
            <button
              onClick={() => setReportOpen(true)}
              className={`${chipCls} shrink-0 backdrop-blur`}
            >
              <FileText size={15} />
              {t(lang, "mapReport")}
            </button>
          </div>
          <div className="mt-1.5 max-w-sm pointer-events-none">
            <div className="flex gap-1.5 pointer-events-auto">
              <input
                value={searchQuery}
                onChange={(e) => onSearchQueryChange(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void searchLocation()}
                placeholder={t(lang, "searchLocation")}
                dir="auto"
                aria-label={t(lang, "search")}
                className={`${fieldCls} backdrop-blur`}
              />
              <button
                onClick={() => void searchLocation()}
                disabled={searching}
                className="px-3 py-2 rounded-xl bg-accent-600 hover:bg-accent-700 text-white disabled:opacity-50 transition-colors shrink-0 backdrop-blur"
                aria-label={t(lang, "search")}
              >
                {searching ? <Loader2 size={15} className="animate-spin" /> : <Search size={15} />}
              </button>
            </div>
            {(placeResults.length > 0 || onlineResults.length > 0) && (
              <div className="mt-1.5 glass backdrop-blur-xl rounded-xl p-1.5 space-y-0.5 max-h-56 overflow-y-auto pointer-events-auto">
                {placeResults.length > 0 && (
                  <>
                    <p className="text-[10px] font-semibold text-surface-400 px-1.5 pt-1">
                      {t(lang, "offlinePlaces")}
                    </p>
                    {placeResults.map((p) => (
                      <button
                        key={p.id}
                        onClick={() =>
                          pickSearchResult(p.lat, p.lng, lang === "ar" ? p.nameAr : p.nameFr, p.zoom)
                        }
                        className="w-full text-start text-xs px-2 py-1.5 rounded-lg hover:bg-surface-100 dark:hover:bg-surface-800/60 transition-colors"
                      >
                        <span className="font-medium">
                          {lang === "ar" ? p.nameAr : p.nameFr}
                        </span>
                        <span className="text-surface-400">
                          {" "}
                          — {lang === "ar" ? p.governorateAr : p.governorateFr}
                        </span>
                      </button>
                    ))}
                  </>
                )}
                {onlineResults.length > 0 && (
                  <>
                    <p className="text-[10px] font-semibold text-surface-400 px-1.5 pt-1">
                      {t(lang, "onlineResults")}
                    </p>
                    {onlineResults.map((r, i) => (
                      <button
                        key={i}
                        onClick={() => {
                          const lat = parseFloat(r.lat);
                          const lng = parseFloat(r.lon);
                          if (Number.isFinite(lat) && Number.isFinite(lng))
                            pickSearchResult(lat, lng, r.display_name.split(",")[0] ?? r.display_name);
                        }}
                        className="w-full text-start text-xs px-2 py-1.5 rounded-lg hover:bg-surface-100 dark:hover:bg-surface-800/60 transition-colors"
                      >
                        {r.display_name}
                      </button>
                    ))}
                  </>
                )}
              </div>
            )}
          </div>
          {draftHud && (
            <div className="mt-1.5 flex flex-wrap items-center gap-2 pointer-events-auto">
              <div
                data-testid="geo3d-hud"
                className="px-3 py-2 rounded-xl glass text-[11px] font-semibold text-accent-500 backdrop-blur"
              >
                {draftHud}
              </div>
              {(tool === "route" || tool === "zone" || tool === "measure") && (
                <>
                  <button
                    onClick={() => setDraft((d) => d.slice(0, -1))}
                    disabled={!draft.length}
                    className={`${chipCls} disabled:opacity-40`}
                    aria-label={t(lang, "undoPoint")}
                  >
                    <Undo2 size={14} />
                  </button>
                  {tool === "measure" && draft.length >= 2 && (
                    <button onClick={() => setProfilePts(draft)} className={chipCls}>
                      <Mountain size={14} />
                    </button>
                  )}
                  <button
                    onClick={() => void finishDraft()}
                    className={`${chipCls} text-emerald-500`}
                  >
                    <Check size={14} />
                    {t(lang, "g3Finish")}
                  </button>
                </>
              )}
              <button onClick={endDrawing} className={chipCls} aria-label={t(lang, "cancel")}>
                <X size={14} />
              </button>
            </div>
          )}
        </div>

        {/* Live coordinates */}
        <div
          dir="ltr"
          data-testid="geo3d-coords"
          className="absolute bottom-8 left-2 z-10 glass backdrop-blur rounded-lg px-2 py-1 text-[10px] font-mono text-surface-600 dark:text-surface-300 pointer-events-none"
        >
          {cursor
            ? `${formatDD(cursor.lat, cursor.lng, 5)}${cursor.ele !== null ? ` · ${Math.round(cursor.ele)} m` : ""}`
            : t(lang, "g3Coords")}
        </div>

        {/* Identified administrative boundary */}
        {boundaryInfo && (
          <div className="absolute bottom-16 left-2 z-20 glass backdrop-blur-xl rounded-xl p-3 pe-8 max-w-[250px] text-xs space-y-1">
            <button
              onClick={() => setBoundaryInfo(null)}
              className="absolute top-1.5 end-1.5 p-1 text-surface-400 hover:text-accent-500"
              aria-label={t(lang, "cancel")}
            >
              <X size={13} />
            </button>
            <p className="font-semibold text-sm">
              {lang === "ar"
                ? boundaryInfo.props["name_ar"] || boundaryInfo.props["name"]
                : boundaryInfo.props["name"]}
            </p>
            <p className="text-[10px] text-accent-500 font-semibold">
              {t(lang, boundaryInfo.level === "governorates" ? "layerGovernorates" : "layerDelegations")}
            </p>
            {boundaryInfo.props["pcode"] && (
              <p dir="ltr" className="text-start text-surface-400">
                {boundaryInfo.props["pcode"]}
              </p>
            )}
            {boundaryInfo.level === "governorates" && boundaryInfo.props["region"] && (
              <p className="text-surface-400">
                {lang === "ar"
                  ? boundaryInfo.props["region_ar"] || boundaryInfo.props["region"]
                  : boundaryInfo.props["region"]}
              </p>
            )}
            {boundaryInfo.level === "delegations" && boundaryInfo.props["governorate"] && (
              <p className="text-surface-400">
                {lang === "ar"
                  ? boundaryInfo.props["governorate_ar"] || boundaryInfo.props["governorate"]
                  : boundaryInfo.props["governorate"]}
              </p>
            )}
          </div>
        )}

        <MapReportPanel open={reportOpen} onClose={() => setReportOpen(false)} getScene={getReportScene} />

        {detailId && (
          <PointDetailSheet key={detailId} bookmarkId={detailId} onClose={() => setDetailId(null)} />
        )}

        {/* Side / bottom panel */}
        {tab && (
          <div className="absolute z-20 bottom-0 inset-x-0 max-h-[58%] lg:inset-y-0 lg:right-auto lg:left-0 lg:w-80 lg:max-h-none glass backdrop-blur-xl flex flex-col rounded-t-2xl lg:rounded-none">
            <div
              className="flex items-center border-b border-surface-200/40 dark:border-surface-700/40"
              dir={lang === "ar" ? "rtl" : "ltr"}
            >
              {tabBtn("view", t(lang, "layers"))}
              {tabBtn("layers", t(lang, "g3Places"))}
              {tabBtn("item", t(lang, "geoName"))}
              <button
                onClick={() => setTab(null)}
                className="p-2 text-surface-400"
                aria-label={t(lang, "cancel")}
              >
                <X size={16} />
              </button>
            </div>
            <div className="overflow-y-auto p-3 space-y-3" dir={lang === "ar" ? "rtl" : "ltr"}>
              {tab === "view" && (
                <>
                  <div className="grid grid-cols-3 gap-2">
                    {BASES.map((b) => (
                      <button
                        key={b}
                        onClick={() => setBaseLayer(b)}
                        className={`${chipCls} justify-center ${settings.baseLayer === b ? activeChip : ""}`}
                      >
                        {t(lang, b)}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={() => setGlobe((v) => !v)}
                      className={`${chipCls} justify-center ${globe ? activeChip : ""}`}
                    >
                      <Globe2 size={14} />
                      {t(lang, "g3Globe")}
                    </button>
                    <button
                      onClick={toggleTilt}
                      className={`${chipCls} justify-center ${tilted ? activeChip : ""}`}
                    >
                      <Box size={14} />
                      {t(lang, "g3Tilt")}
                    </button>
                  </div>
                  <label className="text-xs text-surface-400 block">
                    {t(lang, "g3Relief")} ×{exaggeration.toFixed(1)}
                    <input
                      type="range"
                      min={0}
                      max={3}
                      step={0.1}
                      value={exaggeration}
                      onChange={(e) => setExaggeration(Number(e.target.value))}
                      className="w-full accent-cyan-500"
                    />
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        ["markers", "layerMarkers"],
                        ["routes", "layerRoutes"],
                        ["polygons", "layerPolygons"],
                        ["tunisiaOverlay", "layerTunisia"],
                        ["governorates", "layerGovernorates"],
                        ["delegations", "layerDelegations"],
                        ["buildings", "layerBuildings3d"],
                        ["heatmap", "layerHeatmap"],
                      ] as Array<[keyof typeof vis, TranslationKey]>
                    ).map(([k, label]) => (
                      <button
                        key={k}
                        onClick={() => setVis(k, !vis[k])}
                        className={`${chipCls} ${vis[k] ? activeChip : "opacity-60"}`}
                      >
                        {vis[k] ? <Eye size={14} /> : <EyeOff size={14} />}
                        {t(lang, label)}
                      </button>
                    ))}
                  </div>
                  <MeasurementUnitSettings
                    lang={lang}
                    distanceUnit={distanceUnit}
                    areaUnit={areaUnit}
                    onDistanceChange={(v) =>
                      void mutate((d) => ({ ...d, geoSettings: { ...d.geoSettings, distanceUnit: v } }))
                    }
                    onAreaChange={(v) =>
                      void mutate((d) => ({ ...d, geoSettings: { ...d.geoSettings, areaUnit: v } }))
                    }
                  />
                  <p className="text-[10px] text-surface-400">{t(lang, "g3BoundariesSource")}</p>
                  <div className="space-y-2 border-t border-surface-200/40 dark:border-surface-700/40 pt-3">
                    <p className="text-xs font-semibold text-surface-400">{t(lang, "offlineMaps")}</p>
                    <p className="text-[11px] text-surface-400">{t(lang, "g3OfflineHint")}</p>
                    {storageStats && storageStats.totalTiles > 0 && (
                      <div className="text-[11px] text-surface-400 space-y-0.5">
                        {Object.entries(storageStats.layers).map(([layer, s]) =>
                          s ? (
                            <p key={layer} dir="ltr" className="text-start">
                              {layer}: {s.tiles} · {formatByteSize(s.bytes)}
                            </p>
                          ) : null,
                        )}
                        {storageStats.runtime.tiles > 0 && (
                          <p>
                            {t(lang, "g3RuntimeTiles")}:{" "}
                            <span dir="ltr">
                              {storageStats.runtime.tiles} · {formatByteSize(storageStats.runtime.bytes)}
                            </span>
                          </p>
                        )}
                      </div>
                    )}
                    {(
                      [
                        { title: t(lang, "offlineMaps"), list: OFFLINE_REGION_PACKS, dem: false },
                        { title: t(lang, "g3DemPacks"), list: DEM_REGION_PACKS, dem: true },
                      ] as Array<{ title: string; list: OfflineRegionPack[]; dem: boolean }>
                    ).map((section) => (
                      <div key={section.title} className="space-y-2">
                        {section.dem && (
                          <p className="text-xs font-semibold text-surface-400">{section.title}</p>
                        )}
                        {section.list.map((pack) => {
                          const meta = packs.find((x) => x.packId === pack.id);
                          const isBusy = packBusy === pack.id;
                          return (
                            <div key={pack.id} className="glass rounded-xl p-2.5">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="text-xs font-medium">
                                    {lang === "ar" ? pack.nameAr : pack.nameFr}
                                  </p>
                                  <p className="text-[11px] text-surface-400">
                                    {meta
                                      ? `${t(lang, meta.complete === false ? "downloadIncomplete" : "downloaded")} · ${meta.tileCount} ${t(lang, "tiles")} · ${formatByteSize(meta.sizeBytes)}`
                                      : section.dem
                                        ? `${t(lang, "approxTiles")} ${estimatePackTileCount(pack)} ${t(lang, "tiles")} · ~${formatByteSize(estimateDemPackBytes(pack))}`
                                        : `${t(lang, "approxTiles")} ${estimatePackTileCount(pack)} ${t(lang, "tiles")}`}
                                  </p>
                                </div>
                                <div className="flex gap-1 shrink-0">
                                  {isBusy ? (
                                    <button
                                      onClick={() => packAbortRef.current?.abort()}
                                      className="px-2.5 py-1.5 rounded-lg text-xs glass hover:text-red-500"
                                    >
                                      {t(lang, "cancel")}
                                    </button>
                                  ) : (
                                    <button
                                      onClick={() => void downloadPack(pack)}
                                      disabled={!!packBusy}
                                      className="px-2.5 py-1.5 rounded-lg text-xs bg-accent-600 hover:bg-accent-700 text-white disabled:opacity-50"
                                    >
                                      {t(lang, "download")}
                                    </button>
                                  )}
                                  {meta && !isBusy && (
                                    <button
                                      onClick={() => setPackToDelete(pack.id)}
                                      className="p-1.5 text-surface-400 hover:text-red-500"
                                      aria-label={t(lang, "delete")}
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  )}
                                </div>
                              </div>
                              {isBusy && packProgress && (
                                <div className="mt-2">
                                  <div className="h-1.5 rounded-full bg-surface-200 dark:bg-surface-800 overflow-hidden">
                                    <div
                                      className="h-full bg-accent-500 transition-all"
                                      style={{
                                        width: `${packProgress.total ? (packProgress.completed / packProgress.total) * 100 : 0}%`,
                                      }}
                                    />
                                  </div>
                                  <p className="text-[10px] text-surface-400 mt-1" dir="ltr">
                                    {packProgress.completed}/{packProgress.total} ·{" "}
                                    {formatByteSize(packProgress.bytes)}
                                  </p>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                  <OfflineRegionsPanel
                    lang={lang}
                    zoom={mapZoom}
                    onChanged={() => void refreshRegions()}
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={() =>
                        mapRef.current?.easeTo({ bearing: 0, pitch: 0, duration: 600 })
                      }
                      className={`${chipCls} justify-center`}
                    >
                      <Crosshair size={14} />N
                    </button>
                    <button onClick={fitAll} className={`${chipCls} justify-center`}>
                      <LocateFixed size={14} />
                      {t(lang, "g3Fit")}
                    </button>
                  </div>
                </>
              )}

              {tab === "layers" && (
                <>
                  <LayerManager
                    onSelect={(ref) => {
                      selectFeature(ref);
                      if (ref.kind === "marker") setDetailId(ref.id);
                    }}
                    onZoom={(ref) => zoomTo(ref)}
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={() => kmlInputRef.current?.click()}
                      className={`${chipCls} justify-center`}
                    >
                      <Upload size={14} />
                      {t(lang, "kmlImport")}
                    </button>
                    <button onClick={exportKml} className={`${chipCls} justify-center`}>
                      <Download size={14} />
                      {t(lang, "kmlExport")}
                    </button>
                    <button
                      onClick={() => geoJsonInputRef.current?.click()}
                      className={`${chipCls} justify-center col-span-2`}
                    >
                      <Upload size={14} />
                      {t(lang, "g3GeoJsonImport")}
                    </button>
                  </div>
                  <input
                    ref={geoJsonInputRef}
                    type="file"
                    accept=".geojson,application/geo+json,application/json"
                    className="hidden"
                    onChange={(e) => {
                      void onGeoJsonFile(e.target.files?.[0]);
                      e.target.value = "";
                    }}
                  />
                  <input
                    ref={kmlInputRef}
                    type="file"
                    accept=".kml,.kmz,application/vnd.google-earth.kml+xml,application/vnd.google-earth.kmz"
                    className="hidden"
                    onChange={(e) => {
                      void onKmlFile(e.target.files?.[0]);
                      e.target.value = "";
                    }}
                  />
                  {kmlReport && (
                    <div
                      className="mt-3 rounded-xl bg-accent-500/10 border border-accent-500/30 p-3 text-xs space-y-1.5"
                      role="status"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium">{t(lang, "kmlImportSummary")}</span>
                        <span className="flex items-center gap-1.5">
                          <button
                            onClick={() => void undoKmlImport()}
                            className="flex items-center gap-1 px-2 py-1 rounded-md bg-accent-600 text-white text-[11px] font-medium"
                          >
                            <Undo2 size={12} />
                            {t(lang, "kmlUndoImport")}
                          </button>
                          <button
                            onClick={() => setKmlReport(null)}
                            aria-label={t(lang, "close")}
                            className="p-1 rounded-md text-surface-400 hover:text-accent-500"
                          >
                            <X size={13} />
                          </button>
                        </span>
                      </div>
                      <p>
                        {t(lang, "kmlPoints")}: {kmlReport.summary.points} · {t(lang, "kmlLines")}:{" "}
                        {kmlReport.summary.lines} · {t(lang, "kmlZones")}: {kmlReport.summary.zones}{" "}
                        · {t(lang, "foldersLabel")}: {kmlReport.summary.folders}
                      </p>
                      {kmlReport.skipped.length > 0 && (
                        <div>
                          <p className="font-medium">
                            {t(lang, "kmlSkippedTitle")} ({kmlReport.skipped.length})
                          </p>
                          <ul className="max-h-28 overflow-y-auto">
                            {kmlReport.skipped.map((s, i) => (
                              <li key={i}>
                                {s.kind}: {s.name}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}

              {tab === "item" && renderInspector()}
              {tab !== "item" && profile && (
                <div>
                  <p className="text-xs font-semibold mb-1 flex items-center gap-1">
                    <Activity size={13} />
                    {t(lang, "g3Profile")}
                  </p>
                  {profile === "loading" ? (
                    <p className="text-xs text-surface-400">{t(lang, "g3ProfileLoading")}</p>
                  ) : (
                    <ElevationProfile lang={lang} samples={profile} onHover={setHoverSample} distanceUnit={distanceUnit} />
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={!!confirmDel}
        title={t(lang, "confirmDelete")}
        message={t(lang, "confirmDeleteItem")}
        onCancel={() => setConfirmDel(null)}
        onConfirm={() => {
          if (confirmDel) removeItem(confirmDel.ref);
          setConfirmDel(null);
        }}
      />
      <ConfirmDialog
        open={packToDelete !== null}
        title={t(lang, "confirmDelete")}
        message={t(lang, "confirmDeleteItem")}
        onCancel={() => setPackToDelete(null)}
        onConfirm={() => {
          if (packToDelete) void removePack(packToDelete);
          setPackToDelete(null);
        }}
      />
      <ConfirmDialog
        open={!!pendingKmlDuplicate}
        title={t(lang, "kmlDuplicateTitle")}
        message={t(lang, "kmlDuplicateMsg").replace(
          "{name}",
          pendingKmlDuplicate?.fileName ?? "",
        )}
        confirmLabel={t(lang, "kmlImportAsCopy")}
        danger={false}
        onConfirm={() => {
          const pending = pendingKmlDuplicate;
          setPendingKmlDuplicate(null);
          if (pending) void proceedKmlImport(pending.res, pending.hash, pending.fileName);
        }}
        onCancel={() => setPendingKmlDuplicate(null)}
      />
      <span className="sr-only">{selected ? nameOf(selected) : ""}</span>
    </div>
  );
}
