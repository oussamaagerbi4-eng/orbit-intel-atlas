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
  haversineDistance,
  markerSvgHtml,
  polygonAreaSqMeters,
  polygonPerimeter,
  routeDistance,
} from "@/lib/geo";
import { TUNISIA_BORDER_POLYGON } from "@/lib/tunisiaData";
import {
  circleArea,
  circleRing,
  buildGeoJson,
  destinationPoint,
  isVisible,
  type FeatureKind,
  type FeatureRef,
} from "@/lib/geo3d";
import { TERRARIUM_URL, elevationProfile, type ProfileSample } from "@/lib/elevation";
import { exportGeoToKml, importKmlOrKmzFile } from "@/lib/kml";
import {
  uid,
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
const BASES: MapBaseLayer[] = ["aerial", "standard", "terrain"];

const emptyFc = { type: "FeatureCollection" as const, features: [] as never[] };

function buildStyle(): maplibregl.StyleSpecification {
  return {
    version: 8,
    projection: { type: "globe" },
    sky: { "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 1, 5, 1, 7, 0] },
    sources: {
      standard: {
        type: "raster",
        tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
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
        tiles: [TERRARIUM_URL],
        encoding: "terrarium",
        tileSize: 256,
        maxzoom: 15,
        attribution: "Terrain: Mapzen / AWS Open Data",
      },
      lines: { type: "geojson", data: emptyFc },
      zones: { type: "geojson", data: emptyFc },
      draft: { type: "geojson", data: emptyFc },
      tunisia: {
        type: "geojson",
        data: {
          type: "Feature",
          properties: {},
          geometry: {
            type: "LineString",
            coordinates: [...TUNISIA_BORDER_POLYGON, TUNISIA_BORDER_POLYGON[0]!].map(([la, ln]) => [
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

function ColorRow({
  lang,
  value,
  onChange,
}: {
  lang: "ar" | "fr";
  value: string;
  onChange: (c: string) => void;
}) {
  return (
    <div>
      <p className="text-xs text-surface-400 mb-1">{t(lang, "geoColor")}</p>
      <div className="flex flex-wrap gap-2">
        {GEO_COLORS.map((c) => (
          <button
            key={c}
            onClick={() => onChange(c)}
            aria-label={c}
            aria-pressed={value === c}
            className={`w-7 h-7 rounded-full border-2 ${value === c ? "border-accent-500 ring-2 ring-accent-500/40" : "border-transparent"}`}
            style={{ background: c }}
          />
        ))}
      </div>
    </div>
  );
}

export function Geo3DPage() {
  const { data, mutate, showToast } = useApp();
  const lang = data.language;
  const settings = data.geoSettings;
  const vis = settings.visibility;
  const folders = data.geoFolders;

  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<Map<string, maplibregl.Marker>>(new Map());
  const handlesRef = useRef<maplibregl.Marker[]>([]);
  const hoverMarkerRef = useRef<maplibregl.Marker | null>(null);
  const kmlInputRef = useRef<HTMLInputElement>(null);
  const profileBoxRef = useRef<HTMLDivElement>(null);

  const [mapReady, setMapReady] = useState(false);
  const [tool, setTool] = useState<Tool>("none");
  const [draft, setDraft] = useState<LatLng[]>([]);
  const [circleCenter, setCircleCenter] = useState<LatLng | null>(null);
  const [circleEdge, setCircleEdge] = useState<LatLng | null>(null);
  const [selected, setSelected] = useState<FeatureRef | null>(null);
  const [editing, setEditing] = useState(false);
  const [tab, setTab] = useState<PanelTab>(null);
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
  const [newFolder, setNewFolder] = useState("");
  const [confirmDel, setConfirmDel] = useState<{ ref: FeatureRef } | { folderId: string } | null>(
    null,
  );
  const [override, setOverride] = useState<Override>(null);

  // Latest state for map event handlers (registered once).
  const live = useRef({ tool, draft, circleCenter, selected });
  live.current = { tool, draft, circleCenter, selected };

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
    if (!containerRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: buildStyle(),
      center: [TUNISIA_CENTER[1], TUNISIA_CENTER[0]],
      zoom: 4.6,
      maxPitch: 85,
      attributionControl: { compact: true },
    });
    mapRef.current = map;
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
    map.on("load", () => setMapReady(true));

    let raf = 0;
    map.on("mousemove", (e) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const ele = map.queryTerrainElevation(e.lngLat);
        setCursor({
          lat: e.lngLat.lat,
          lng: e.lngLat.lng,
          ele: typeof ele === "number" ? ele : null,
        });
        const s = live.current;
        if (s.tool === "circle" && s.circleCenter) setCircleEdge([e.lngLat.lat, e.lngLat.lng]);
      });
    });
    map.on("click", (e) => onMapClick(e));
    map.on("dblclick", (e) => {
      if (live.current.tool !== "none") e.preventDefault();
    });

    return () => {
      cancelAnimationFrame(raf);
      markerStore.forEach((m) => m.remove());
      markerStore.clear();
      handlesRef.current.forEach((m) => m.remove());
      handlesRef.current = [];
      hoverMarkerRef.current?.remove();
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  function toggleTilt() {
    const map = mapRef.current;
    if (!map) return;
    const next = !tilted;
    setTilted(next);
    map.easeTo({ pitch: next ? 65 : 0, duration: 700 });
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
    } else {
      selectFeature(null);
    }
  }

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
    if (tool === "route" && draft.length >= 2) {
      const r: GeoRoute = {
        id: uid("rt"),
        name: nextName("g3Path", data.routes.length),
        description: "",
        category: "general",
        color: "#22d3ee",
        style: "solid",
        points: draft,
        createdAt: now,
        updatedAt: now,
      };
      await mutate((d) => ({ ...d, routes: [...d.routes, r] }));
      endDrawing();
      selectFeature({ kind: "route", id: r.id });
    } else if (tool === "zone" && draft.length >= 3) {
      const z: GeoPolygon = {
        id: uid("pg"),
        name: nextName("g3Zone", data.polygons.length),
        description: "",
        category: "general",
        color: "#3b82f6",
        points: draft,
        createdAt: now,
        updatedAt: now,
      };
      await mutate((d) => ({ ...d, polygons: [...d.polygons, z] }));
      endDrawing();
      selectFeature({ kind: "zone", id: z.id });
    } else if (tool === "measure") {
      endDrawing();
    }
  }

  function endDrawing() {
    setTool("none");
    setDraft([]);
    setCircleCenter(null);
    setCircleEdge(null);
  }

  function pickTool(next: Tool) {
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
    void mutate((d) => ({
      ...d,
      bookmarks: ref.kind === "marker" ? d.bookmarks.filter((x) => x.id !== ref.id) : d.bookmarks,
      routes: ref.kind === "route" ? d.routes.filter((x) => x.id !== ref.id) : d.routes,
      polygons: ref.kind === "zone" ? d.polygons.filter((x) => x.id !== ref.id) : d.polygons,
      circles: ref.kind === "circle" ? d.circles.filter((x) => x.id !== ref.id) : d.circles,
    }));
    if (selected?.id === ref.id) selectFeature(null);
  }

  function addFolder() {
    const name = newFolder.trim();
    if (!name) return;
    void mutate((d) => ({
      ...d,
      geoFolders: [...d.geoFolders, { id: uid("gf"), name, createdAt: Date.now() }],
    }));
    setNewFolder("");
  }

  function removeFolder(folderId: string) {
    const clear = <T extends { folderId?: string }>(arr: T[]): T[] =>
      arr.map((x) => (x.folderId === folderId ? { ...x, folderId: undefined } : x));
    void mutate((d) => ({
      ...d,
      geoFolders: d.geoFolders.filter((f) => f.id !== folderId),
      bookmarks: clear(d.bookmarks),
      routes: clear(d.routes),
      polygons: clear(d.polygons),
      circles: clear(d.circles),
    }));
  }

  function setBaseLayer(b: MapBaseLayer) {
    void mutate((d) => ({ ...d, geoSettings: { ...d.geoSettings, baseLayer: b } }));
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

  // --- Markers ------------------------------------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    markersRef.current.forEach((m) => m.remove());
    markersRef.current.clear();
    if (!vis.markers) return;
    for (const b of data.bookmarks) {
      if (!isVisible(b, folders)) continue;
      const isSel = selected?.kind === "marker" && selected.id === b.id;
      const el = document.createElement("div");
      el.style.cursor = "pointer";
      el.innerHTML = markerSvgHtml((b.icon ?? "pin") as MarkerIconId, b.color ?? "#22d3ee", isSel);
      el.title = b.name;
      el.addEventListener("click", (ev) => {
        ev.stopPropagation();
        if (live.current.tool === "none") selectFeature({ kind: "marker", id: b.id });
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
  }, [data.bookmarks, folders, vis.markers, selected, mapReady, mutate, selectFeature]);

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

  async function onKmlFile(file: globalThis.File | undefined) {
    if (!file) return;
    const res = await importKmlOrKmzFile(file);
    if ("error" in res) {
      showToast(t(lang, res.error === "no_features" ? "kmlNothing" : "kmlInvalid"));
      return;
    }
    const saved = await mutate((d) => ({
      ...d,
      bookmarks: [...d.bookmarks, ...res.markers],
      routes: [...d.routes, ...res.routes],
      polygons: [...d.polygons, ...res.polygons],
    }));
    fitTo([
      ...res.markers.map((m): LatLng => [m.lat, m.lng]),
      ...res.routes.flatMap((r) => r.points),
      ...res.polygons.flatMap((p) => p.points),
    ]);
    if (saved) {
      showToast(
        `${t(lang, "kmlImported")}: ${res.markers.length + res.routes.length + res.polygons.length}`,
      );
    }
  }

  // --- HUD ----------------------------------------------------------------
  const draftHud = useMemo(() => {
    if (tool === "circle") {
      if (!circleCenter) return t(lang, "g3CircleHint");
      const r = circleEdge ? haversineDistance(circleCenter, circleEdge) : 0;
      return `${t(lang, "g3Radius")}: ${Math.round(r)} · ${t(lang, "area")}: ${formatArea(circleArea(r), lang)}`;
    }
    if (tool === "none" || tool === "marker") return null;
    if (draft.length === 0) return t(lang, "g3DrawHint");
    const parts = [`${t(lang, "distance")}: ${formatDistance(routeDistance(draft), lang)}`];
    if (draft.length >= 3 && (tool === "zone" || tool === "measure")) {
      parts.push(`${t(lang, "area")}: ${formatArea(polygonAreaSqMeters(draft), lang)}`);
      parts.push(`${t(lang, "perimeter")}: ${formatDistance(polygonPerimeter(draft), lang)}`);
    }
    return parts.join(" · ");
  }, [tool, draft, circleCenter, circleEdge, lang]);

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

  type Row = {
    ref: FeatureRef;
    name: string;
    color: string;
    hidden: boolean;
    folderId?: string | undefined;
  };
  const rows: Row[] = [
    ...data.bookmarks.map((b): Row => ({
      ref: { kind: "marker", id: b.id },
      name: b.name,
      color: b.color ?? "#22d3ee",
      hidden: !!b.hidden,
      folderId: b.folderId,
    })),
    ...data.routes.map((r): Row => ({
      ref: { kind: "route", id: r.id },
      name: r.name,
      color: r.color,
      hidden: !!r.hidden,
      folderId: r.folderId,
    })),
    ...data.polygons.map((p): Row => ({
      ref: { kind: "zone", id: p.id },
      name: p.name,
      color: p.color,
      hidden: !!p.hidden,
      folderId: p.folderId,
    })),
    ...data.circles.map((c): Row => ({
      ref: { kind: "circle", id: c.id },
      name: c.name,
      color: c.color,
      hidden: !!c.hidden,
      folderId: c.folderId,
    })),
  ];
  const kindIcon = (k: FeatureKind) =>
    k === "marker" ? MapPin : k === "route" ? RouteIcon : k === "zone" ? Pentagon : CircleIcon;

  function renderRow(r: Row) {
    const Icon = kindIcon(r.ref.kind);
    const isSel = selected?.kind === r.ref.kind && selected.id === r.ref.id;
    return (
      <div
        className={`flex items-center gap-1.5 rounded-lg px-1.5 py-1 ${isSel ? "bg-accent-500/15" : ""}`}
      >
        <button
          onClick={() => patchItem(r.ref, { hidden: !r.hidden })}
          className="p-1 text-surface-400 hover:text-accent-500"
          aria-label={t(lang, r.hidden ? "g3Show" : "g3Hide")}
        >
          {r.hidden ? <EyeOff size={14} /> : <Eye size={14} />}
        </button>
        <Icon size={13} style={{ color: r.color }} className="shrink-0" />
        <button
          onClick={() => {
            selectFeature(r.ref);
            zoomTo(r.ref);
          }}
          className={`flex-1 text-start text-xs truncate ${r.hidden ? "opacity-40" : ""}`}
        >
          {r.name}
        </button>
        <button
          onClick={() => setConfirmDel({ ref: r.ref })}
          className="p-1 text-surface-400 hover:text-red-500"
          aria-label={t(lang, "delete")}
        >
          <Trash2 size={13} />
        </button>
      </div>
    );
  }

  const rowsByFolder = (fid?: string) =>
    rows.filter(
      (r) =>
        (r.folderId && folders.some((f) => f.id === r.folderId) ? r.folderId : undefined) === fid,
    );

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
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs text-surface-400">
            {t(lang, "geoCategory")}
            <select
              className={`${fieldCls} mt-1`}
              value={it.category ?? "general"}
              onChange={(e) => {
                const c = e.target.value as GeoCategory;
                patchItem(
                  selected,
                  selected.kind === "marker"
                    ? {
                        category: c,
                        icon: CATEGORY_DEFAULTS[c].icon,
                        color: CATEGORY_DEFAULTS[c].color,
                      }
                    : { category: c },
                );
              }}
            >
              {GEO_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {t(lang, catKey(c))}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs text-surface-400">
            {t(lang, "g3Folder")}
            <select
              className={`${fieldCls} mt-1`}
              value={it.folderId ?? ""}
              onChange={(e) => patchItem(selected, { folderId: e.target.value || undefined })}
            >
              <option value="">{t(lang, "g3NoFolder")}</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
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
                dangerouslySetInnerHTML={{ __html: markerSvgHtml(ic, it.color ?? "#22d3ee") }}
              />
            ))}
          </div>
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
              {t(lang, "distance")}: {formatDistance(routeDistance(pts), lang)}
            </p>
          )}
          {selected.kind === "zone" && (
            <p>
              {t(lang, "area")}: {formatArea(polygonAreaSqMeters(pts), lang)} ·{" "}
              {t(lang, "perimeter")}: {formatDistance(polygonPerimeter(pts), lang)}
            </p>
          )}
          {selected.kind === "circle" && (
            <>
              <p>
                {t(lang, "area")}: {formatArea(circleArea(it.radius), lang)}
              </p>
              <p dir="ltr">{formatDD(it.center[0], it.center[1])}</p>
            </>
          )}
        </div>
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
            <ElevationProfile lang={lang} samples={profile} onHover={setHoverSample} />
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

  const confirmMessage =
    confirmDel && "ref" in confirmDel ? t(lang, "confirmDeleteItem") : t(lang, "confirmDeleteItem");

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

      <div className="glass rounded-2xl overflow-hidden relative isolate h-[calc(100dvh-8.5rem)] min-h-[480px]">
        {/* MapLibre forces position:relative on its container, so it gets its own sized wrapper. */}
        <div className="absolute inset-0">
          <div ref={containerRef} data-testid="geo3d-map" className="w-full h-full" />
        </div>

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
          </div>
          {draftHud && (
            <div className="mt-1.5 flex items-center gap-2 pointer-events-auto">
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
                  <div className="flex gap-2">
                    <input
                      className={fieldCls}
                      value={newFolder}
                      onChange={(e) => setNewFolder(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && addFolder()}
                      placeholder={t(lang, "folderName")}
                    />
                    <button
                      onClick={addFolder}
                      className={chipCls}
                      aria-label={t(lang, "newFolder")}
                    >
                      <FolderPlus size={15} />
                    </button>
                  </div>
                  {rows.length === 0 && folders.length === 0 && (
                    <p className="text-xs text-surface-400">{t(lang, "g3Empty")}</p>
                  )}
                  {folders.map((f) => (
                    <div key={f.id} className="glass rounded-xl p-2">
                      <div className="flex items-center gap-1.5 mb-1">
                        <button
                          onClick={() =>
                            void mutate((d) => ({
                              ...d,
                              geoFolders: d.geoFolders.map((x) =>
                                x.id === f.id ? { ...x, hidden: !x.hidden } : x,
                              ),
                            }))
                          }
                          className="p-1 text-surface-400 hover:text-accent-500"
                          aria-label={t(lang, f.hidden ? "g3Show" : "g3Hide")}
                        >
                          {f.hidden ? <EyeOff size={15} /> : <Eye size={15} />}
                        </button>
                        <input
                          className="flex-1 bg-transparent text-xs font-semibold outline-hidden"
                          value={f.name}
                          onChange={(e) =>
                            void mutate((d) => ({
                              ...d,
                              geoFolders: d.geoFolders.map((x) =>
                                x.id === f.id ? { ...x, name: e.target.value } : x,
                              ),
                            }))
                          }
                        />
                        <button
                          onClick={() => setConfirmDel({ folderId: f.id })}
                          className="p-1 text-surface-400 hover:text-red-500"
                          aria-label={t(lang, "delete")}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                      {rowsByFolder(f.id).map((r) => (
                        <React.Fragment key={`${r.ref.kind}${r.ref.id}`}>
                          {renderRow(r)}
                        </React.Fragment>
                      ))}
                    </div>
                  ))}
                  {rowsByFolder(undefined).length > 0 && (
                    <div className="glass rounded-xl p-2">
                      <p className="text-[11px] text-surface-400 mb-1 px-1">
                        {t(lang, "g3NoFolder")}
                      </p>
                      {rowsByFolder(undefined).map((r) => (
                        <React.Fragment key={`${r.ref.kind}${r.ref.id}`}>
                          {renderRow(r)}
                        </React.Fragment>
                      ))}
                    </div>
                  )}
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
                  </div>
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
                    <ElevationProfile lang={lang} samples={profile} onHover={setHoverSample} />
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
        message={confirmMessage}
        onCancel={() => setConfirmDel(null)}
        onConfirm={() => {
          if (confirmDel) {
            if ("ref" in confirmDel) removeItem(confirmDel.ref);
            else removeFolder(confirmDel.folderId);
          }
          setConfirmDel(null);
        }}
      />
      <span className="sr-only">{selected ? nameOf(selected) : ""}</span>
    </div>
  );
}
