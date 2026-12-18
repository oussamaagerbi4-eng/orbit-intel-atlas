import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Map as MapIcon,
  Search,
  Bookmark,
  Trash2,
  Layers,
  Route,
  Upload,
  Download,
  Loader2,
  WifiOff,
  AlertCircle,
  RotateCw,
  Ruler,
  Pentagon,
  Pencil,
  Undo2,
  Check,
  X,
  Eye,
  EyeOff,
  HardDriveDownload,
  FileUp,
  FileText,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { t, type TranslationKey } from '@/lib/i18n';
import {
  uid,
  type CustomMapRecord,
  type GeoCategory,
  type GeoLayerVisibility,
  type MapBaseLayer,
  type MapBookmark,
  type MarkerIconId,
  type RouteLineStyle,
} from '@/lib/dataStore';
import { hashBlob, importFile, retrieveFileBlob } from '@/lib/fileService';
import { Modal } from '@/components/Modal';
import { MapReportPanel } from '@/components/MapReportPanel';
import { LayerManager, type LayerItemRef } from '@/components/LayerManager';
import { ColorRow } from '@/components/ColorRow';
import { MarkerPhotoPicker } from '@/components/MarkerPhotoPicker';
import { DatePickerSheet } from '@/components/DatePickerSheet';
import { PointDetailSheet } from '@/components/PointDetailSheet';
import {
  cleanupUnusedOwnedFiles,
  cleanupUnusedPhoto,
  releaseAllMarkerPhotoUrls,
  resolveMarkerPhotoUrl,
  storeMarkerPhoto,
} from '@/lib/markerPhotos';
import { renderHeatToCanvas, sampleHeatPoints } from '@/lib/heat';
import {
  MapCaptureError,
  niceScaleBar,
  type ReportLegendEntry,
  type ReportScene,
} from '@/lib/mapReport';
import {
  captureLeafletBaseCanvas,
  drawLeafletOverlays,
  leafletMetersPerPixel,
  type OverlayToggles,
} from '@/lib/mapReportCapture';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { CustomSelect } from '@/components/CustomSelect';
import { MeasurementUnitSettings } from '@/components/MeasurementUnitSettings';
import {
  TUNISIA_BOUNDS,
  TUNISIA_CENTER,
  CATEGORY_DEFAULTS,
  GEO_CATEGORIES,
  GEO_COLORS,
  MARKER_ICONS,
  controlCorners,
  formatArea,
  formatDD,
  formatDMS,
  formatDistance,
  bookmarkInTimeline,
  effectiveMarkerStyle,
  markerPhotoHtml,
  markerSvgHtml,
  MARKER_DEFAULT_SIZE,
  MARKER_MAX_SIZE,
  MARKER_MIN_SIZE,
  parseCoordinates,
  polygonAreaSqMeters,
  polygonPerimeter,
  routeDashArray,
  routeDistance,
} from '@/lib/geo';
import { TUNISIA_BORDER_POLYGON, TUNISIA_CORRIDORS, TUNISIA_PLACES, searchTunisiaPlaces, type TunisiaPlace } from '@/lib/tunisiaData';
import {
  exportGeoToKml,
  findDuplicateKmlImport,
  importKmlOrKmzFile,
  kmlIconForImageName,
  MAX_KML_FILE_BYTES,
  type KmlImportResult,
  type KmlImportUndo,
  type KmlSkippedItem,
} from '@/lib/kml';
import { circleArea, circleRing, isVisible } from '@/lib/geo3d';
import {
  OFFLINE_REGION_PACKS,
  deleteOfflinePack,
  downloadOfflinePack,
  estimatePackTileCount,
  formatByteSize,
  getCachedTileBlob,
  getOfflineTileStats,
  type DownloadedPackMeta,
  type PackDownloadProgress,
} from '@/lib/offlineTiles';
import {
  REGION_ATTRIBUTION,
  getRegionBlob,
  getRegionPMTiles,
  isRasterRegion,
  listRegions,
  regionSymbolsVisible,
  satelliteAttributionForRegion,
  sortRegionsForStacking,
  type OfflineRegionMeta,
} from '@/lib/offlineRegions';
import {
  createRegionLeafletLayer,
  createSatelliteLeafletLayer,
  ensureRegionFonts,
  setRegionLeafletSymbolsVisible,
  type RegionLeafletLayerLike,
} from '@/lib/offlineRegionsLeaflet';
import { OfflineRegionsPanel } from '@/components/OfflineRegionsPanel';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';

type LatLng = [number, number];
type Tool = 'none' | 'route' | 'distance' | 'area';

const LAYER_URLS: Record<MapBaseLayer, string> = {
  standard: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  terrain: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
  aerial: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
};

const LAYER_ATTR: Record<MapBaseLayer, string> = {
  standard: '© OpenStreetMap contributors',
  terrain: '© OpenTopoMap (CC-BY-SA)',
  aerial: 'Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics',
};

/** Standard layer reads downloaded Tunisia tiles from IndexedDB first, then the network. */
const OfflineFirstTileLayer = L.TileLayer.extend({
  createTile(this: L.TileLayer, coords: L.Coords, done: L.DoneCallback) {
    const img = document.createElement('img');
    img.alt = '';
    img.crossOrigin = 'anonymous';
    img.setAttribute('role', 'presentation');
    const fromNetwork = () => {
      img.onload = () => done(undefined, img);
      img.onerror = () => done(new Error('tile'), img);
      img.src = this.getTileUrl(coords);
    };
    void getCachedTileBlob('standard', coords.z, coords.x, coords.y).then((blob) => {
      if (!blob) return fromNetwork();
      const url = URL.createObjectURL(blob);
      img.onload = () => {
        URL.revokeObjectURL(url);
        done(undefined, img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        fromNetwork();
      };
      img.src = url;
    });
    return img;
  },
}) as unknown as new (url: string, options: L.TileLayerOptions) => L.TileLayer;

interface MarkerForm {
  id: string | null;
  lat: number;
  lng: number;
  zoom: number;
  name: string;
  note: string;
  category: GeoCategory;
  icon: MarkerIconId;
  color: string;
  size: number;
  photoId?: string | undefined;
  eventDate: string;
}

interface ShapeForm {
  kind: 'route' | 'zone';
  name: string;
  category: GeoCategory;
  color: string;
  style: RouteLineStyle;
}

const catKey = (c: GeoCategory) => `cat_${c}` as TranslationKey;
const fieldCls = 'w-full glass rounded-xl px-3 py-2 text-sm outline-hidden focus:ring-2 focus:ring-accent-500/40';
const chipCls = 'flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium glass transition-colors';

export function GeoPage() {
  const { data, mutate, showToast } = useApp();
  const lang = data.language;
  const settings = data.geoSettings;
  const vis = settings.visibility;

  const mapRef = useRef<L.Map | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const layers = useRef<Record<'markers' | 'routes' | 'polygons' | 'circles' | 'tunisia' | 'draft' | 'edit' | 'search', L.LayerGroup> | null>(null);
  const baseLayerRef = useRef<L.TileLayer | null>(null);
  const zoomControlRef = useRef<L.Control.Zoom | null>(null);
  const imgOverlayRef = useRef<L.ImageOverlay | null>(null);
  const consecutiveTileErrorsRef = useRef(0);
  const initialBaseRef = useRef<MapBaseLayer>(settings.baseLayer);

  const [mapReady, setMapReady] = useState(false);
  const [tool, setTool] = useState<Tool>('none');
  const toolRef = useRef<Tool>('none');
  const [draft, setDraft] = useState<LatLng[]>([]);
  const [editingRouteId, setEditingRouteId] = useState<string | null>(null);
  const [markerForm, setMarkerForm] = useState<MarkerForm | null>(null);
  // Photo files picked during the current create-form session, so cancelling
  // (or replacing them before saving) can delete their marker-owned blobs
  // instead of leaving orphan workspace files behind.
  const pickedFormPhotosRef = useRef<string[]>([]);

  function cancelMarkerForm() {
    const picked = pickedFormPhotosRef.current;
    pickedFormPhotosRef.current = [];
    setMarkerForm(null);
    if (picked.length > 0) {
      void cleanupUnusedOwnedFiles(picked, data.bookmarks, markerForm?.id ?? undefined);
    }
  }

  function handleFormPhotoPick(pid: string | undefined) {
    if (!markerForm) return;
    if (pid && pid !== markerForm.photoId) pickedFormPhotosRef.current.push(pid);
    setMarkerForm({ ...markerForm, photoId: pid });
  }
  const [pendingDelete, setPendingDelete] = useState<{ kind: 'bookmarks' | 'routes' | 'polygons'; id: string } | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const modalOpenRef = useRef(false);
  const [shapeForm, setShapeForm] = useState<ShapeForm | null>(null);

  const [query, setQuery] = useState('');
  const [onlineResults, setOnlineResults] = useState<Array<{ display_name: string; lat: string; lon: string }>>([]);
  const [placeResults, setPlaceResults] = useState<TunisiaPlace[]>([]);
  const [searching, setSearching] = useState(false);
  const [layer, setLayer] = useState<MapBaseLayer>(settings.baseLayer);
  const [activeCustom, setActiveCustom] = useState<string | null>(null);
  const [mapImportOpen, setMapImportOpen] = useState(false);
  const [mapName, setMapName] = useState('');
  const [pendingMapFile, setPendingMapFile] = useState<globalThis.File | null>(null);
  const [offlineOpen, setOfflineOpen] = useState(false);
  const kmlInputRef = useRef<HTMLInputElement>(null);
  const [kmlReport, setKmlReport] = useState<{
    summary: KmlImportResult['summary'];
    skipped: KmlSkippedItem[];
    undo: KmlImportUndo;
  } | null>(null);
  const [pendingKmlDuplicate, setPendingKmlDuplicate] = useState<{
    res: KmlImportResult;
    hash: string;
    fileName: string;
  } | null>(null);

  // Layered offline regions (vector PMTiles) stacked over the standard base.
  const regionLayersRef = useRef<Array<L.Layer & { regionId?: string }>>([]);
  const regionsRef = useRef<OfflineRegionMeta[]>([]);
  const regionSymbolsRef = useRef<Map<string, boolean>>(new Map());
  const regionSyncTokenRef = useRef(0);
  const regionLangRef = useRef<string | null>(null);
  const [regionsActive, setRegionsActive] = useState(false);
  const satelliteLayersRef = useRef<Array<L.Layer & { regionId?: string }>>([]);
  const satelliteSigRef = useRef('');
  const [satelliteActive, setSatelliteActive] = useState(false);
  const [mapZoom, setMapZoom] = useState<number | null>(null);

  const [tileState, setTileState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [online, setOnline] = useState(navigator.onLine);

  useEffect(() => {
    toolRef.current = tool;
  }, [tool]);
  useEffect(() => {
    modalOpenRef.current = !!markerForm || !!shapeForm;
  }, [markerForm, shapeForm]);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  const attachTileHandlers = useCallback((tl: L.TileLayer) => {
    consecutiveTileErrorsRef.current = 0;
    tl.on('tileloadstart', () => setTileState((s) => (s === 'ready' ? s : 'loading')));
    tl.on('tileload', () => {
      // A successful tile breaks the failure streak and clears any error state.
      consecutiveTileErrorsRef.current = 0;
      setTileState('ready');
    });
    tl.on('tileerror', () => {
      consecutiveTileErrorsRef.current += 1;
      if (consecutiveTileErrorsRef.current >= 3) setTileState('error');
    });
  }, []);

  const setBaseLayerInternal = useCallback(
    (mode: MapBaseLayer, map: L.Map): L.TileLayer => {
      if (baseLayerRef.current) {
        map.removeLayer(baseLayerRef.current);
        baseLayerRef.current = null;
      }
      const opts: L.TileLayerOptions = { attribution: LAYER_ATTR[mode], keepBuffer: 2, maxZoom: 19, crossOrigin: true };
      const tl = (mode === 'standard' ? new OfflineFirstTileLayer(LAYER_URLS[mode], opts) : L.tileLayer(LAYER_URLS[mode], opts)).addTo(map);
      tl.bringToBack();
      attachTileHandlers(tl);
      baseLayerRef.current = tl;
      setTileState('loading');
      return tl;
    },
    [attachTileHandlers]
  );

  const retryTiles = useCallback(() => {
    const map = mapRef.current;
    if (map) setBaseLayerInternal(layer, map);
  }, [layer, setBaseLayerInternal]);

  const clearRegionLayers = useCallback(() => {
    const map = mapRef.current;
    for (const l of regionLayersRef.current) {
      try {
        map?.removeLayer(l);
      } catch {
        /* layer already gone */
      }
    }
    regionLayersRef.current = [];
    regionSymbolsRef.current = new Map();
    setRegionsActive(false);
    for (const l of satelliteLayersRef.current) {
      try {
        map?.removeLayer(l);
      } catch {
        /* layer already gone */
      }
    }
    satelliteLayersRef.current = [];
    satelliteSigRef.current = '';
    setSatelliteActive(false);
  }, []);

  /**
   * Reconciles the Leaflet region layers with the imported regions and the
   * current camera. Regions only render over the Standard base; layers are
   * rebuilt when the region set changes, and only their label visibility
   * toggles (in place) when the camera crosses into/out of a detail area.
   */
  const syncRegionLayers = useCallback(async () => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const visible = sortRegionsForStacking(regionsRef.current);
    const satelliteVisible = regionsRef.current.filter((r) => isRasterRegion(r) && r.visible);
    if (
      layer !== 'standard' ||
      activeCustom ||
      (visible.length === 0 && satelliteVisible.length === 0)
    ) {
      regionSyncTokenRef.current += 1;
      clearRegionLayers();
      return;
    }
    const satelliteSig = satelliteVisible.map((r) => `${r.id}:${r.opacity ?? 1}`).join('|');
    const center = map.getCenter();
    const zoom = map.getZoom();
    const flags = new Map(
      visible.map((r) => [r.id, regionSymbolsVisible(r, visible, center, zoom)]),
    );
    const currentIds = regionLayersRef.current.map((l) => l.regionId);
    const idsUnchanged =
      currentIds.length === visible.length &&
      currentIds.every((id, i) => id === visible[i]?.id);
    // Label language is baked into the generated rules: a language switch
    // takes the rebuild path even when the region set is unchanged.
    if (
      idsUnchanged &&
      satelliteSig === satelliteSigRef.current &&
      (regionLayersRef.current.length > 0 || satelliteLayersRef.current.length > 0) &&
      regionLangRef.current === lang
    ) {
      for (const l of regionLayersRef.current) {
        const want = flags.get(l.regionId ?? '');
        if (want !== undefined && regionSymbolsRef.current.get(l.regionId ?? '') !== want) {
          setRegionLeafletSymbolsVisible(l as unknown as RegionLeafletLayerLike, want);
          regionSymbolsRef.current.set(l.regionId ?? '', want);
        }
      }
      setRegionsActive(regionLayersRef.current.length > 0);
      setSatelliteActive(satelliteLayersRef.current.length > 0);
      return;
    }
    const token = ++regionSyncTokenRef.current;
    regionLangRef.current = lang;
    await ensureRegionFonts();
    if (regionSyncTokenRef.current !== token || mapRef.current !== map) return;
    clearRegionLayers();
    const added: Array<L.Layer & { regionId?: string }> = [];
    const shown = new Map<string, boolean>();
    for (const [index, meta] of visible.entries()) {
      if (regionSyncTokenRef.current !== token) break;
      const blob = await getRegionBlob(meta.id);
      if (!blob) continue;
      const showSymbols = flags.get(meta.id) ?? true;
      const regionLayer = createRegionLeafletLayer(meta, getRegionPMTiles(meta, blob), {
        lang,
        showSymbols,
        isBottom: index === 0,
      }) as L.Layer & { regionId?: string };
      regionLayer.addTo(map);
      added.push(regionLayer);
      shown.set(meta.id, showSymbols);
    }
    // Satellite raster layers stack above the vector regions (opacity is
    // user-controlled), so both stay usable together.
    const satAdded: Array<L.Layer & { regionId?: string }> = [];
    for (const meta of satelliteVisible) {
      if (regionSyncTokenRef.current !== token) break;
      const blob = await getRegionBlob(meta.id);
      if (!blob) continue;
      const satLayer = createSatelliteLeafletLayer(meta, getRegionPMTiles(meta, blob), {
        opacity: meta.opacity ?? 1,
      }) as L.Layer & { regionId?: string };
      satLayer.addTo(map);
      satAdded.push(satLayer);
    }
    if (regionSyncTokenRef.current !== token) {
      for (const l of [...added, ...satAdded]) {
        try {
          map.removeLayer(l);
        } catch {
          /* already removed */
        }
      }
      return;
    }
    regionLayersRef.current = added;
    regionSymbolsRef.current = shown;
    satelliteLayersRef.current = satAdded;
    satelliteSigRef.current = satelliteSig;
    setRegionsActive(added.length > 0);
    setSatelliteActive(satAdded.length > 0);
  }, [mapReady, layer, activeCustom, lang, clearRegionLayers]);

  const syncRegionLayersRef = useRef(syncRegionLayers);
  syncRegionLayersRef.current = syncRegionLayers;

  const reloadRegions = useCallback(async () => {
    regionsRef.current = await listRegions();
    await syncRegionLayersRef.current();
  }, []);

  useEffect(() => {
    void reloadRegions();
  }, [reloadRegions]);

  useEffect(() => {
    if (mapReady) void syncRegionLayers();
  }, [mapReady, syncRegionLayers]);

  function setBaseLayer(mode: MapBaseLayer) {
    setLayer(mode);
    setActiveCustom(null);
    void mutate((d) => ({ ...d, geoSettings: { ...d.geoSettings, baseLayer: mode } }));
    const map = mapRef.current;
    if (!map) return;
    setBaseLayerInternal(mode, map);
    if (imgOverlayRef.current) {
      map.removeLayer(imgOverlayRef.current);
      imgOverlayRef.current = null;
    }
  }

  function setVisibility(key: keyof GeoLayerVisibility, value: boolean) {
    void mutate((d) => ({
      ...d,
      geoSettings: { ...d.geoSettings, visibility: { ...d.geoSettings.visibility, [key]: value } },
    }));
  }

  // Map lifecycle: create once the container has a real size; every observer is disconnected on unmount.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let disposed = false;
    let map: L.Map | null = null;
    let sizeRo: ResizeObserver | null = null;

    const init = () => {
      if (disposed || map || el.clientWidth < 10 || el.clientHeight < 10) return;
      bootRo.disconnect();
      map = L.map(el, { zoomControl: false, touchZoom: true });
      map.fitBounds(TUNISIA_BOUNDS, { animate: false });
      const corners = controlCorners(document.documentElement.dir === 'rtl' ? 'rtl' : 'ltr');
      zoomControlRef.current = L.control.zoom({ position: corners.zoom }).addTo(map);
      map.attributionControl.setPosition(corners.attribution);
      L.control.scale({ position: corners.attribution, imperial: false }).addTo(map);
      mapRef.current = map;
      layers.current = {
        tunisia: L.layerGroup().addTo(map),
        polygons: L.layerGroup().addTo(map),
        circles: L.layerGroup().addTo(map),
        routes: L.layerGroup().addTo(map),
        markers: L.layerGroup().addTo(map),
        draft: L.layerGroup().addTo(map),
        edit: L.layerGroup().addTo(map),
        search: L.layerGroup().addTo(map),
      };
      setBaseLayerInternal(initialBaseRef.current, map);

      // Region labels step aside/return as the camera crosses detail areas.
      map.on('moveend zoomend', () => {
        setMapZoom(map!.getZoom());
        void syncRegionLayersRef.current();
      });

      map.on('click', (e: L.LeafletMouseEvent) => {
        if (modalOpenRef.current) return;
        const p: LatLng = [e.latlng.lat, e.latlng.lng];
        if (toolRef.current !== 'none') {
          setDraft((prev) => [...prev, p]);
          return;
        }
        const def = CATEGORY_DEFAULTS.general;
        setMarkerForm({ id: null, lat: p[0], lng: p[1], zoom: map!.getZoom(), name: '', note: '', category: 'general', icon: def.icon, color: def.color, size: MARKER_DEFAULT_SIZE, eventDate: '' });
      });

      sizeRo = new ResizeObserver(() => mapRef.current?.invalidateSize({ animate: false }));
      sizeRo.observe(el);
      requestAnimationFrame(() => mapRef.current?.invalidateSize({ animate: false }));
      setMapReady(true);
    };

    const bootRo = new ResizeObserver(() => init());
    bootRo.observe(el);
    init();

    return () => {
      disposed = true;
      bootRo.disconnect();
      sizeRo?.disconnect();
      regionSyncTokenRef.current += 1;
      for (const l of regionLayersRef.current) {
        try {
          map?.removeLayer(l);
        } catch {
          /* layer already gone */
        }
      }
      regionLayersRef.current = [];
      map?.remove();
      map = null;
      mapRef.current = null;
      layers.current = null;
      baseLayerRef.current = null;
      zoomControlRef.current = null;
      imgOverlayRef.current = null;
      setMapReady(false);
      setTileState('idle');
    };
  }, [setBaseLayerInternal]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const corners = controlCorners(lang === 'ar' ? 'rtl' : 'ltr');
    zoomControlRef.current?.setPosition(corners.zoom);
    map.attributionControl.setPosition(corners.attribution);
  }, [lang, mapReady]);

  // Release cached photo object URLs when leaving the screen.
  useEffect(() => {
    return () => releaseAllMarkerPhotoUrls();
  }, []);

  // Markers (photo blobs resolve async; a missing blob falls back to the glyph)
  useEffect(() => {
    const g = layers.current?.markers;
    let cancelled = false;
    if (g) {
      g.clearLayers();
      if (vis.markers) {
        const visibleBookmarks = data.bookmarks.filter(
          (b) => isVisible(b, data.geoFolders) && bookmarkInTimeline(b, settings.timeline),
        );
        void (async () => {
          const urls = new Map<string, string | null>();
          await Promise.all(
            visibleBookmarks.map(async (b) => {
              if (b.photoId) urls.set(b.id, await resolveMarkerPhotoUrl(b.photoId));
            }),
          );
          if (cancelled || !layers.current?.markers) return;
          const group = layers.current.markers;
          for (const b of visibleBookmarks) {
            const cat = b.category ?? 'general';
            const style = effectiveMarkerStyle(b);
            const photoUrl = urls.get(b.id) ?? null;
            const m = L.marker([b.lat, b.lng], {
              draggable: tool === 'none',
              icon: L.divIcon({
                className: '',
                html: photoUrl
                  ? markerPhotoHtml(photoUrl, style.size, false, style.color)
                  : markerSvgHtml(style.icon, style.color, false, style.size),
                iconSize: [style.size, style.size],
                iconAnchor: [style.size / 2, style.size / 2],
              }),
            })
              .bindTooltip(escapeHtml(b.name), { direction: 'top', offset: [0, -style.size / 2] })
              .addTo(group);
            m.on('click', () => {
              if (toolRef.current !== 'none') return;
              setDetailId(b.id);
            });
            m.on('dragend', () => {
              const ll = m.getLatLng();
              void mutate((d) => ({
                ...d,
                bookmarks: d.bookmarks.map((x) => (x.id === b.id ? { ...x, lat: ll.lat, lng: ll.lng, updatedAt: Date.now() } : x)),
              }));
            });
          }
        })();
      }
    }
    return () => {
      cancelled = true;
    };
  }, [data.bookmarks, data.geoFolders, vis.markers, tool, mapReady, mutate, settings.timeline]);

  // Heatmap overlay: a half-resolution canvas (pointer-events none, below
  // the marker pane) redrawn on pan/zoom end. Points are the same visible
  // bookmarks as the markers (folders + timeline respected); nothing stored.
  useEffect(() => {
    const container = containerRef.current;
    const map = mapRef.current;
    if (!container || !map || vis.heatmap !== true) return;
    if (typeof map.latLngToContainerPoint !== 'function') return;
    const canvas = document.createElement('canvas');
    canvas.setAttribute('data-heat', 'true');
    canvas.style.cssText =
      'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:450;';
    container.appendChild(canvas);
    let raf = 0;
    const draw = () => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (!w || !h) return;
      const scale = 0.5;
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const visible = sampleHeatPoints(
        data.bookmarks.filter(
          (b) => isVisible(b, data.geoFolders) && bookmarkInTimeline(b, settings.timeline),
        ),
      );
      const pts = visible.map((b) => {
        const p = map.latLngToContainerPoint([b.lat, b.lng]);
        return { x: p.x * scale, y: p.y * scale };
      });
      renderHeatToCanvas(ctx, pts, canvas.width, canvas.height, 42 * scale);
    };
    const schedule = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(draw);
    };
    draw();
    map.on('moveend zoomend resize', schedule);
    return () => {
      cancelAnimationFrame(raf);
      if (typeof map.off === 'function') map.off('moveend zoomend resize', schedule);
      canvas.remove();
    };
  }, [vis.heatmap, data.bookmarks, data.geoFolders, settings.timeline, mapReady]);

  // Saved routes
  useEffect(() => {
    const g = layers.current?.routes;
    if (!g) return;
    g.clearLayers();
    if (!vis.routes) return;
    for (const r of data.routes) {
      if (!isVisible(r, data.geoFolders)) continue;
      const dash = routeDashArray(r.style);
      L.polyline(r.points, {
        color: r.color,
        weight: editingRouteId === r.id ? 5 : 4,
        bubblingMouseEvents: false,
        ...(dash ? { dashArray: dash } : {}),
      })
        .bindTooltip(`${escapeHtml(r.name)} — ${formatDistance(routeDistance(r.points), lang, settings.distanceUnit)}`, { sticky: true })
        .on('click', () => {
          if (toolRef.current === 'none') setEditingRouteId(r.id);
        })
        .addTo(g);
    }
  }, [data.routes, data.geoFolders, vis.routes, editingRouteId, lang, mapReady, settings.distanceUnit]);

  // Vertex editing for the selected route
  useEffect(() => {
    const g = layers.current?.edit;
    if (!g) return;
    g.clearLayers();
    const r = data.routes.find((x) => x.id === editingRouteId);
    if (!r || !vis.routes || !isVisible(r, data.geoFolders)) return;
    const pts: LatLng[] = r.points.map((p) => [p[0], p[1]]);
    const line = L.polyline(pts, { color: '#ffffff', weight: 1, dashArray: '4 4', interactive: false }).addTo(g);
    pts.forEach((p, i) => {
      const v = L.marker(p, {
        draggable: true,
        icon: L.divIcon({
          className: '',
          html: `<div style="width:16px;height:16px;border-radius:50%;background:#fff;border:3px solid ${r.color}"></div>`,
          iconSize: [16, 16],
          iconAnchor: [8, 8],
        }),
      }).addTo(g);
      v.on('drag', () => {
        const ll = v.getLatLng();
        pts[i] = [ll.lat, ll.lng];
        line.setLatLngs(pts);
      });
      v.on('dragend', () => {
        const next = pts.map((q) => [q[0], q[1]] as LatLng);
        void mutate((d) => ({
          ...d,
          routes: d.routes.map((x) => (x.id === r.id ? { ...x, points: next, updatedAt: Date.now() } : x)),
        }));
      });
    });
  }, [editingRouteId, data.routes, data.geoFolders, vis.routes, mapReady, mutate]);

  // Zones (polygons)
  useEffect(() => {
    const g = layers.current?.polygons;
    if (!g) return;
    g.clearLayers();
    if (!vis.polygons) return;
    for (const p of data.polygons) {
      if (!isVisible(p, data.geoFolders)) continue;
      L.polygon(p.holes?.length ? [p.points, ...p.holes] : p.points, { color: p.color, weight: 2, fillOpacity: 0.15, bubblingMouseEvents: false })
        .bindTooltip(`${escapeHtml(p.name)} — ${formatArea(polygonAreaSqMeters(p.points), lang, settings.areaUnit)}`, { sticky: true })
        .addTo(g);
    }
  }, [data.polygons, data.geoFolders, vis.polygons, lang, mapReady, settings.areaUnit]);

  // Saved circles (created in Geo3D; shown under the same Polygons visibility
  // toggle Geo3D uses for its zones/circles source)
  useEffect(() => {
    const g = layers.current?.circles;
    if (!g) return;
    g.clearLayers();
    if (!vis.polygons) return;
    for (const c of data.circles) {
      if (!isVisible(c, data.geoFolders)) continue;
      L.circle([c.center[0], c.center[1]], {
        color: c.color,
        weight: 2,
        fillOpacity: 0.15,
        radius: c.radius,
        bubblingMouseEvents: false,
      })
        .bindTooltip(`${escapeHtml(c.name)} — ${formatArea(circleArea(c.radius), lang, settings.areaUnit)}`, { sticky: true })
        .addTo(g);
    }
  }, [data.circles, data.geoFolders, vis.polygons, lang, mapReady, settings.areaUnit]);

  // Offline Tunisia overlay: border, main corridors, governorate seats
  useEffect(() => {
    const g = layers.current?.tunisia;
    if (!g) return;
    g.clearLayers();
    if (!vis.tunisiaOverlay) return;
    L.polygon(TUNISIA_BORDER_POLYGON, { color: '#22d3ee', weight: 2, dashArray: '6 4', fill: false, interactive: false }).addTo(g);
    for (const c of TUNISIA_CORRIDORS) {
      L.polyline(c.points, { color: '#f59e0b', weight: 1.5, opacity: 0.6, interactive: false }).addTo(g);
    }
    for (const p of TUNISIA_PLACES) {
      if (p.kind === 'country') continue;
      L.circleMarker([p.lat, p.lng], {
        radius: p.kind === 'governorate' ? 4 : 2.5,
        color: '#0b1220',
        weight: 1,
        fillColor: p.kind === 'governorate' ? '#22d3ee' : '#94a3b8',
        fillOpacity: 0.9,
        bubblingMouseEvents: false,
      })
        .bindTooltip(lang === 'ar' ? p.nameAr : p.nameFr, { direction: 'top' })
        .addTo(g);
    }
  }, [vis.tunisiaOverlay, lang, mapReady]);

  // Draft drawing (route / distance / area)
  useEffect(() => {
    const g = layers.current?.draft;
    if (!g) return;
    g.clearLayers();
    if (tool === 'none') return;
    const color = tool === 'route' ? '#22d3ee' : '#f59e0b';
    for (const p of draft) L.circleMarker(p, { radius: 4, color, interactive: false }).addTo(g);
    if (tool === 'area' && draft.length > 2) {
      L.polygon(draft, { color, weight: 2, fillOpacity: 0.15, interactive: false }).addTo(g);
    } else if (draft.length > 1) {
      L.polyline(draft, { color, weight: 3, dashArray: tool === 'route' ? undefined : '6 4', interactive: false }).addTo(g);
    }
  }, [draft, tool, mapReady]);

  function startTool(next: Tool) {
    setEditingRouteId(null);
    setDraft([]);
    setTool((cur) => (cur === next ? 'none' : next));
  }

  // --- Search ---
  function showSearchPin(lat: number, lng: number, label: string) {
    const g = layers.current?.search;
    if (!g) return;
    g.clearLayers();
    L.circleMarker([lat, lng], { radius: 9, color: '#22d3ee', weight: 3, fillOpacity: 0.2 })
      .bindTooltip(escapeHtml(label), { permanent: true, direction: 'top' })
      .addTo(g);
  }

  function flyTo(lat: number, lng: number, zoom = 12) {
    mapRef.current?.flyTo([lat, lng], zoom, { duration: 1 });
  }

  // Layer manager adapters (shared with Geo3D): select edits like the
  // existing side-list pencils; zoom mirrors the list click behavior.
  function selectLayerItem(ref: LayerItemRef) {
    if (ref.kind === 'marker') {
      setDetailId(ref.id);
    } else if (ref.kind === 'route') {
      setTool('none');
      setEditingRouteId(ref.id);
    } else {
      zoomLayerItem(ref);
    }
  }

  function zoomLayerItem(ref: LayerItemRef) {
    const map = mapRef.current;
    if (!map) return;
    if (ref.kind === 'marker') {
      const b = data.bookmarks.find((x) => x.id === ref.id);
      if (b) flyTo(b.lat, b.lng, b.zoom);
    } else if (ref.kind === 'route') {
      const r = data.routes.find((x) => x.id === ref.id);
      if (r?.points.length) map.fitBounds(L.latLngBounds(r.points), { padding: [30, 30] });
    } else if (ref.kind === 'zone') {
      const p = data.polygons.find((x) => x.id === ref.id);
      if (p?.points.length) map.fitBounds(L.latLngBounds(p.points), { padding: [30, 30] });
    } else {
      const c = data.circles.find((x) => x.id === ref.id);
      if (c) map.fitBounds(L.circle(c.center, { radius: c.radius }).getBounds(), { padding: [30, 30] });
    }
  }

  function onQueryChange(v: string) {
    setQuery(v);
    setOnlineResults([]);
    setPlaceResults(parseCoordinates(v).ok ? [] : searchTunisiaPlaces(v, 6));
  }

  async function searchLocation() {
    const q = query.trim();
    if (!q) return;
    const coords = parseCoordinates(q);
    if (coords.ok) {
      flyTo(coords.lat, coords.lng, 13);
      showSearchPin(coords.lat, coords.lng, formatDD(coords.lat, coords.lng));
      setPlaceResults([]);
      return;
    }
    if (coords.reason !== 'not_coords') {
      showToast(t(lang, 'coordsInvalid'));
      return;
    }
    setPlaceResults(searchTunisiaPlaces(q, 6));
    if (!navigator.onLine) return;
    setSearching(true);
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(q)}`, {
        headers: { Accept: 'application/json' },
      });
      const json: unknown = await res.json();
      setOnlineResults(Array.isArray(json) ? json : []);
    } catch {
      setOnlineResults([]);
      showToast(lang === 'ar' ? 'تعذر الوصول لخدمة البحث — تحقق من الاتصال' : 'Service de recherche indisponible — vérifiez la connexion');
    } finally {
      setSearching(false);
    }
  }

  function pickResult(lat: number, lng: number, label: string, zoom = 12) {
    flyTo(lat, lng, zoom);
    showSearchPin(lat, lng, label);
    setOnlineResults([]);
    setPlaceResults([]);
    setQuery('');
  }

  // --- Markers ---
  async function saveMarker() {
    const f = markerForm;
    if (!f || !f.name.trim()) return;
    const now = Date.now();
    if (f.id) {
      const previousPhotoId = data.bookmarks.find((x) => x.id === f.id)?.photoId;
      const saved = await mutate((d) => ({
        ...d,
        bookmarks: d.bookmarks.map((x) =>
          x.id === f.id ? { ...x, name: f.name.trim(), note: f.note, category: f.category, icon: f.icon, color: f.color, iconSize: f.size, photoId: f.photoId, eventDate: f.eventDate || undefined, updatedAt: now } : x
        ),
      }));
      if (!saved) return;
      if (previousPhotoId && previousPhotoId !== f.photoId) {
        void cleanupUnusedPhoto(previousPhotoId, data.bookmarks, f.id);
      }
    } else {
      const b: MapBookmark = {
        id: uid('bm'),
        name: f.name.trim(),
        lat: f.lat,
        lng: f.lng,
        zoom: f.zoom,
        note: f.note,
        createdAt: now,
        category: f.category,
        icon: f.icon,
        color: f.color,
        iconSize: f.size,
        photoId: f.photoId,
        eventDate: f.eventDate || undefined,
        updatedAt: now,
      };
      const saved = await mutate((d) => ({ ...d, bookmarks: [...d.bookmarks, b] }));
      if (!saved) return;
      showToast(t(lang, 'bookmarkAdded'));
    }
    // Picks replaced before saving are no longer referenced anywhere.
    const leftoverPicks = pickedFormPhotosRef.current.filter((id) => id !== f.photoId);
    pickedFormPhotosRef.current = [];
    if (leftoverPicks.length > 0) {
      void cleanupUnusedOwnedFiles(leftoverPicks, data.bookmarks, f.id ?? undefined);
    }
    setMarkerForm(null);
  }

  function removeItem(kind: 'bookmarks' | 'routes' | 'polygons', id: string) {
    setPendingDelete({ kind, id });
  }

  async function getReportScene(toggles: OverlayToggles): Promise<ReportScene> {
    const map = mapRef.current;
    const container = containerRef.current;
    if (!map || !container) throw new MapCaptureError('Map is not ready');
    const baseCanvas = captureLeafletBaseCanvas(map, container);
    const ctx = baseCanvas.getContext('2d');
    if (!ctx) throw new MapCaptureError('Canvas 2D context unavailable');
    const photoImages = new Map<string, HTMLImageElement>();
    await Promise.all(
      data.bookmarks
        .filter((b) => b.photoId)
        .map(async (b) => {
          const url = await resolveMarkerPhotoUrl(b.photoId!);
          if (!url) return;
          const img = new Image();
          img.src = url;
          try {
            await img.decode();
          } catch {
            return;
          }
          if (img.naturalWidth > 0) photoImages.set(b.id, img);
        }),
    );
    if (settings.visibility.heatmap === true) {
      const heatPts = sampleHeatPoints(
        data.bookmarks.filter(
          (b) => isVisible(b, data.geoFolders) && bookmarkInTimeline(b, settings.timeline),
        ),
      ).map((b) => {
        const p = map.latLngToContainerPoint([b.lat, b.lng]);
        return { x: p.x, y: p.y };
      });
      renderHeatToCanvas(ctx, heatPts, container.clientWidth, container.clientHeight, 42);
    }
    const points = drawLeafletOverlays(
      ctx,
      map,
      {
        bookmarks: data.bookmarks.filter((b) => bookmarkInTimeline(b, settings.timeline)),
        routes: data.routes,
        polygons: data.polygons,
        circles: data.circles,
        folders: data.geoFolders,
      },
      toggles,
      lang,
      settings.distanceUnit,
      settings.areaUnit,
      photoImages,
    );
    const legend: ReportLegendEntry[] = [];
    const seenLegend = new Set<string>();
    for (const p of points) {
      const key = `${p.kind}:${p.color ?? ''}`;
      if (seenLegend.has(key) || !p.color) continue;
      seenLegend.add(key);
      let label: string = p.name;
      if (p.kind === 'marker') {
        const b = data.bookmarks.find((x) => x.lat === p.lat && x.lng === p.lng);
        label = b ? t(lang, catKey(b.category ?? 'general')) : p.name;
      } else if (p.kind === 'route') {
        label = t(lang, 'routes');
      } else {
        label = t(lang, 'zones');
      }
      legend.push({ label, color: p.color });
    }
    const mpp = leafletMetersPerPixel(map);
    return {
      baseCanvas,
      width: container.clientWidth,
      height: container.clientHeight,
      points,
      legend,
      metersPerPixel: mpp,
      bearingDeg: 0,
      attribution: satelliteActive
        ? [
            layer === 'standard' && !activeCustom && regionsActive
              ? REGION_ATTRIBUTION
              : LAYER_ATTR[settings.baseLayer],
            ...[
              ...new Set(
                regionsRef.current
                  .filter((r) => isRasterRegion(r) && r.visible)
                  .map((r) => satelliteAttributionForRegion(r)),
              ),
            ],
            t(lang, 'satelliteLicenseNc'),
          ].join(' · ')
        : layer === 'standard' && !activeCustom && regionsActive
          ? REGION_ATTRIBUTION
          : LAYER_ATTR[settings.baseLayer],
      scaleLabel: formatDistance(niceScaleBar(mpp).meters, lang, settings.distanceUnit),
    };
  }

  async function confirmRemoveItem() {
    const pending = pendingDelete;
    if (!pending) return;
    setPendingDelete(null);
    const { kind, id } = pending;
    const removedPhotoId =
      kind === 'bookmarks' ? data.bookmarks.find((x) => x.id === id)?.photoId : undefined;
    if (kind === 'routes' && editingRouteId === id) setEditingRouteId(null);
    await mutate((d) => {
      if (kind === 'bookmarks') return { ...d, bookmarks: d.bookmarks.filter((x) => x.id !== id) };
      if (kind === 'routes') return { ...d, routes: d.routes.filter((x) => x.id !== id) };
      return { ...d, polygons: d.polygons.filter((x) => x.id !== id) };
    });
    if (removedPhotoId) {
      await cleanupUnusedPhoto(
        removedPhotoId,
        data.bookmarks.filter((x) => x.id !== id),
      );
    }
  }

  // --- Routes / zones ---
  async function saveShape() {
    const f = shapeForm;
    if (!f || !f.name.trim()) return;
    const now = Date.now();
    const points = draft.map((p) => [p[0], p[1]] as LatLng);
    if (f.kind === 'route') {
      await mutate((d) => ({
        ...d,
        routes: [
          ...d.routes,
          { id: uid('rt'), name: f.name.trim(), description: '', category: f.category, color: f.color, style: f.style, points, createdAt: now, updatedAt: now },
        ],
      }));
    } else {
      await mutate((d) => ({
        ...d,
        polygons: [...d.polygons, { id: uid('pg'), name: f.name.trim(), description: '', category: f.category, color: f.color, points, createdAt: now, updatedAt: now }],
      }));
    }
    setShapeForm(null);
    setDraft([]);
    setTool('none');
  }

  // --- KML ---
  function exportKml() {
    // Circles export as polygon approximations, exactly as Geo3D does.
    const asPolys = data.circles.map((c) => ({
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
      showToast(t(lang, 'kmlEmptyExport'));
      return;
    }
    const kml = exportGeoToKml({ markers: data.bookmarks, routes: data.routes, polygons });
    const url = URL.createObjectURL(new Blob([kml], { type: 'application/vnd.google-earth.kml+xml' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `TIU-geo-${new Date().toISOString().slice(0, 10)}.kml`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function proceedKmlImport(res: KmlImportResult, hash: string, fileName: string) {
    // Store each KMZ icon image once as its own marker-owned file (never
    // deduped onto a user file); markers fall back to the closest built-in
    // icon when storage fails.
    const photoByKey = new Map<string, string>();
    for (const img of res.images) {
      const stored = await storeMarkerPhoto(
        new globalThis.File([img.blob], img.name, { type: img.blob.type || 'image/png' }),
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
      showToast(t(lang, 'saveFailed'));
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
    const all: LatLng[] = [
      ...markers.map((m) => [m.lat, m.lng] as LatLng),
      ...res.routes.flatMap((r) => r.points),
      ...res.polygons.flatMap((p) => p.points),
    ];
    if (all.length) mapRef.current?.fitBounds(L.latLngBounds(all), { padding: [30, 30], maxZoom: 14 });
    showToast(`${t(lang, 'kmlImported')}: ${markers.length + res.routes.length + res.polygons.length}`);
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
    showToast(t(lang, 'undoApplied'));
  }

  async function onKmlFile(file: globalThis.File | undefined) {
    if (!file) return;
    if (file.size > MAX_KML_FILE_BYTES) {
      showToast(t(lang, 'kmlTooLarge'));
      return;
    }
    let hash = '';
    try {
      hash = await hashBlob(file);
    } catch {
      hash = '';
    }
    const res = await importKmlOrKmzFile(file);
    if (!res.ok) {
      showToast(
        t(lang, res.error === 'no_features' ? 'kmlNothing' : res.error === 'too_large' ? 'kmlTooLarge' : 'kmlInvalid'),
      );
      return;
    }
    if (hash && findDuplicateKmlImport(data.kmlImports, hash)) {
      setPendingKmlDuplicate({ res, hash, fileName: file.name });
      return;
    }
    await proceedKmlImport(res, hash, file.name);
  }

  // --- Custom image maps (now kept on the device) ---
  async function activateCustomMap(m: CustomMapRecord) {
    const map = mapRef.current;
    if (!map) return;
    if (baseLayerRef.current) {
      map.removeLayer(baseLayerRef.current);
      baseLayerRef.current = null;
    }
    if (imgOverlayRef.current) {
      map.removeLayer(imgOverlayRef.current);
      imgOverlayRef.current = null;
    }
    const blob = await retrieveFileBlob(m.fileId);
    if (!blob) return;
    imgOverlayRef.current = L.imageOverlay(URL.createObjectURL(blob), m.bounds).addTo(map);
    map.fitBounds(m.bounds);
    setActiveCustom(m.id);
  }

  async function importCustomMap() {
    if (!pendingMapFile || !mapName.trim()) return;
    const res = await importFile(pendingMapFile, 'workspace', null);
    if (!res.ok || !res.file) {
      showToast(t(lang, 'importFail'));
      return;
    }
    const center = mapRef.current?.getCenter();
    const lat = center?.lat ?? TUNISIA_CENTER[0];
    const lng = center?.lng ?? TUNISIA_CENTER[1];
    const dd = 0.08;
    const m: CustomMapRecord = {
      id: uid('cmap'),
      fileId: res.file.id,
      name: mapName.trim(),
      bounds: [
        [lat - dd, lng - dd],
        [lat + dd, lng + dd],
      ],
      createdAt: Date.now(),
    };
    const saved = await mutate((d) => ({ ...d, customMaps: [...d.customMaps, m] }));
    if (!saved) return;
    setMapImportOpen(false);
    setMapName('');
    setPendingMapFile(null);
    await activateCustomMap(m);
  }

  const draftLen = routeDistance(draft);
  const hud =
    tool === 'area'
      ? `${t(lang, 'area')}: ${formatArea(draft.length > 2 ? polygonAreaSqMeters(draft) : 0, lang, settings.areaUnit)} · ${t(lang, 'perimeter')}: ${formatDistance(draft.length > 2 ? polygonPerimeter(draft) : draftLen, lang, settings.distanceUnit)}`
      : `${t(lang, 'distance')}: ${formatDistance(draftLen, lang, settings.distanceUnit)}`;
  const lastPoint = draft[draft.length - 1];

  const visRows: Array<[keyof GeoLayerVisibility, TranslationKey]> = [
    ['markers', 'layerMarkers'],
    ['routes', 'layerRoutes'],
    ['polygons', 'layerPolygons'],
    ['tunisiaOverlay', 'layerTunisia'],
    ['heatmap', 'layerHeatmap'],
  ];

  return (
    <div className="space-y-5 max-w-7xl mx-auto">
      <div className="glass rounded-2xl p-4 flex items-start gap-2 text-xs text-surface-500 dark:text-surface-400">
        <MapIcon size={16} className="text-accent-500 shrink-0 mt-0.5" />
        {t(lang, 'geoOfflineHint')}
      </div>

      <div className="grid lg:grid-cols-[1fr_320px] gap-5">
        {/* Map */}
        <div className="glass rounded-2xl overflow-hidden relative min-h-[460px] lg:min-h-[600px] isolate">
          <div ref={containerRef} data-testid="geo-map" className="absolute inset-0" />
          <div data-testid="map-top-controls" className="absolute top-3 inset-x-3 z-[500] flex items-start gap-2 ps-11 pointer-events-none">
            <div data-testid="map-status" className="flex-1 min-w-0 flex flex-col items-start gap-1.5">
              {tool !== 'none' && (
                <div data-testid="measure-hud" className="px-3 py-2 rounded-xl glass text-[11px] font-semibold text-accent-500 max-w-full pointer-events-auto">
                  <div>{hud}</div>
                  <div className="font-normal text-surface-500 dark:text-surface-400 mt-0.5">
                    {lastPoint ? formatDMS(lastPoint[0], lastPoint[1]) : tool === 'route' ? t(lang, 'routeHint') : t(lang, 'measureHint')}
                  </div>
                </div>
              )}
              {tileState === 'loading' && !activeCustom && !regionsActive && tool === 'none' && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-xl glass text-[11px] font-medium text-surface-500 dark:text-surface-400 max-w-full">
                  <Loader2 size={13} className="animate-spin text-accent-500" />
                  {t(lang, 'mapLoading')}
                </div>
              )}
              {tileState === 'error' && !activeCustom && !regionsActive && (
                <div className="flex flex-wrap items-center gap-2 px-3 py-2.5 rounded-xl glass text-[11px] font-medium text-amber-600 dark:text-amber-400 pointer-events-auto max-w-full">
                  <AlertCircle size={14} className="shrink-0" />
                  <span className="flex-1 min-w-24">{online ? t(lang, 'mapTilesError') : t(lang, 'mapOfflineNotice')}</span>
                  <button onClick={retryTiles} className="flex items-center gap-1 px-2 py-1 rounded-lg bg-accent-500/10 text-accent-500 hover:bg-accent-500/20 transition-colors shrink-0">
                    <RotateCw size={12} />
                    {t(lang, 'retry')}
                  </button>
                </div>
              )}
              {!online && tileState !== 'error' && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-xl glass text-[11px] font-medium text-surface-500 dark:text-surface-400 max-w-full">
                  <WifiOff size={13} className="text-amber-500" />
                  {t(lang, 'offline')}
                </div>
              )}
            </div>
            <div data-testid="map-layers" className="shrink-0 flex flex-col gap-1.5 pointer-events-auto">
              {(['standard', 'terrain', 'aerial'] as MapBaseLayer[]).map((m) => (
                <button
                  key={m}
                  onClick={() => setBaseLayer(m)}
                  aria-pressed={layer === m && !activeCustom}
                  className={`min-h-8 px-3 py-1.5 rounded-lg text-[11px] font-medium text-start whitespace-nowrap glass transition-colors ${
                    layer === m && !activeCustom ? 'text-accent-500 border-accent-500/40' : ''
                  }`}
                >
                  <Layers size={12} className="inline-block me-1" />
                  {t(lang, m)}
                </button>
              ))}
            </div>
          </div>

          {/* Tools: above the attribution so they never collide */}
          <div data-testid="map-route-controls" className="absolute bottom-10 start-3 end-3 z-[500] flex flex-wrap gap-2 pointer-events-none [&>button]:pointer-events-auto">
            <button onClick={() => startTool('route')} aria-pressed={tool === 'route'} className={`${chipCls} ${tool === 'route' ? 'text-accent-500 border-accent-500/40' : ''}`}>
              <Route size={13} />
              {t(lang, 'drawRoute')}
            </button>
            <button onClick={() => startTool('distance')} aria-pressed={tool === 'distance'} className={`${chipCls} ${tool === 'distance' ? 'text-accent-500 border-accent-500/40' : ''}`}>
              <Ruler size={13} />
              {t(lang, 'measureDistance')}
            </button>
            <button onClick={() => startTool('area')} aria-pressed={tool === 'area'} className={`${chipCls} ${tool === 'area' ? 'text-accent-500 border-accent-500/40' : ''}`}>
              <Pentagon size={13} />
              {t(lang, 'measureArea')}
            </button>
            <button onClick={() => setReportOpen(true)} className={chipCls}>
              <FileText size={13} />
              {t(lang, 'mapReport')}
            </button>
            {tool !== 'none' && draft.length > 0 && (
              <button onClick={() => setDraft((p) => p.slice(0, -1))} className={chipCls}>
                <Undo2 size={13} />
                {t(lang, 'undoPoint')}
              </button>
            )}
            {tool === 'route' && draft.length > 1 && (
              <button
                onClick={() => setShapeForm({ kind: 'route', name: '', category: 'general', color: '#22d3ee', style: 'solid' })}
                className={`${chipCls} text-accent-500`}
              >
                <Check size={13} />
                {t(lang, 'saveRoute')}
              </button>
            )}
            {tool === 'area' && draft.length > 2 && (
              <button
                onClick={() => setShapeForm({ kind: 'zone', name: '', category: 'general', color: '#f59e0b', style: 'solid' })}
                className={`${chipCls} text-accent-500`}
              >
                <Check size={13} />
                {t(lang, 'saveAsZone')}
              </button>
            )}
            {tool !== 'none' && (
              <button onClick={() => startTool(tool)} className={`${chipCls} hover:text-red-500`}>
                <X size={13} />
                {t(lang, 'stop')}
              </button>
            )}
            {editingRouteId && tool === 'none' && (
              <button onClick={() => setEditingRouteId(null)} className={`${chipCls} text-accent-500`}>
                <Check size={13} />
                {t(lang, 'doneEditing')}
              </button>
            )}
          </div>
        </div>

        {/* Side panel */}
        <div className="space-y-4">
          <section className="glass rounded-2xl p-4">
            <h3 className="text-sm font-semibold mb-3 flex items-center gap-2">
              <Search size={15} className="text-accent-500" />
              {t(lang, 'searchLocation')}
            </h3>
            <div className="flex gap-2">
              <input
                value={query}
                onChange={(e) => onQueryChange(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void searchLocation()}
                placeholder={t(lang, 'searchLocation')}
                dir="auto"
                className={`flex-1 min-w-0 ${fieldCls}`}
              />
              <button
                onClick={() => void searchLocation()}
                disabled={searching}
                className="px-3 py-2 rounded-xl bg-accent-600 hover:bg-accent-700 text-white disabled:opacity-50 transition-colors shrink-0"
                aria-label={t(lang, 'search')}
              >
                {searching ? <Loader2 size={15} className="animate-spin" /> : <Search size={15} />}
              </button>
            </div>
            <p className="text-[10px] text-surface-400 mt-2">{t(lang, 'searchHintGeo')}</p>
            {placeResults.length > 0 && (
              <>
                <p className="text-[10px] font-semibold text-surface-400 mt-3 mb-1">{t(lang, 'offlinePlaces')}</p>
                <ul data-testid="place-results" className="space-y-1">
                  {placeResults.map((p) => (
                    <li key={p.id}>
                      <button
                        onClick={() => pickResult(p.lat, p.lng, lang === 'ar' ? p.nameAr : p.nameFr, p.zoom)}
                        className="w-full text-start text-xs px-3 py-2 rounded-lg hover:bg-surface-100 dark:hover:bg-surface-800/60 transition-colors"
                      >
                        <span className="font-medium">{lang === 'ar' ? p.nameAr : p.nameFr}</span>
                        <span className="text-surface-400"> — {lang === 'ar' ? p.governorateAr : p.governorateFr}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {onlineResults.length > 0 && (
              <>
                <p className="text-[10px] font-semibold text-surface-400 mt-3 mb-1">{t(lang, 'onlineResults')}</p>
                <ul className="space-y-1">
                  {onlineResults.map((r, i) => (
                    <li key={i}>
                      <button
                        onClick={() => pickResult(parseFloat(r.lat), parseFloat(r.lon), r.display_name.split(',')[0] ?? r.display_name)}
                        className="w-full text-start text-xs px-3 py-2 rounded-lg hover:bg-surface-100 dark:hover:bg-surface-800/60 transition-colors"
                      >
                        {r.display_name}
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>

          <section className="glass rounded-2xl p-4">
            <h3 className="text-sm font-semibold mb-3 flex items-center gap-2">
              <Eye size={15} className="text-accent-500" />
              {t(lang, 'layersVisibility')}
            </h3>
            <ul className="space-y-1">
              {visRows.map(([k, label]) => (
                <li key={k}>
                  <button
                    onClick={() => setVisibility(k, !vis[k])}
                    aria-pressed={vis[k]}
                    className="w-full flex items-center gap-2 text-xs px-3 py-2 rounded-lg hover:bg-surface-100 dark:hover:bg-surface-800/60 transition-colors"
                  >
                    {vis[k] ? <Eye size={13} className="text-accent-500" /> : <EyeOff size={13} className="text-surface-400" />}
                    <span className={vis[k] ? '' : 'text-surface-400'}>{t(lang, label)}</span>
                  </button>
                </li>
              ))}
            </ul>
            <MeasurementUnitSettings
              lang={lang}
              distanceUnit={settings.distanceUnit ?? 'auto'}
              areaUnit={settings.areaUnit ?? 'auto'}
              onDistanceChange={(v) =>
                void mutate((d) => ({ ...d, geoSettings: { ...d.geoSettings, distanceUnit: v } }))
              }
              onAreaChange={(v) =>
                void mutate((d) => ({ ...d, geoSettings: { ...d.geoSettings, areaUnit: v } }))
              }
            />
            <div className="grid grid-cols-2 gap-2 mt-3">
              <button onClick={() => kmlInputRef.current?.click()} className={`${chipCls} justify-center`}>
                <FileUp size={13} />
                {t(lang, 'kmlImport')}
              </button>
              <button onClick={exportKml} className={`${chipCls} justify-center`}>
                <Download size={13} />
                {t(lang, 'kmlExport')}
              </button>
              <button onClick={() => setOfflineOpen(true)} className={`${chipCls} justify-center`}>
                <HardDriveDownload size={13} />
                {t(lang, 'offlineMaps')}
              </button>
              <button onClick={() => setMapImportOpen(true)} className={`${chipCls} justify-center`}>
                <Upload size={13} />
                {t(lang, 'importMap')}
              </button>
            </div>
            <input
              ref={kmlInputRef}
              type="file"
              accept=".kml,.kmz,application/vnd.google-earth.kml+xml,application/vnd.google-earth.kmz"
              className="hidden"
              data-testid="kml-input"
              onChange={(e) => {
                void onKmlFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            {kmlReport && (
              <div className="mt-3 rounded-xl bg-accent-500/10 border border-accent-500/30 p-3 text-xs space-y-1.5" role="status">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">{t(lang, 'kmlImportSummary')}</span>
                  <span className="flex items-center gap-1.5">
                    <button
                      onClick={() => void undoKmlImport()}
                      className="flex items-center gap-1 px-2 py-1 rounded-md bg-accent-600 text-white text-[11px] font-medium"
                    >
                      <Undo2 size={12} />
                      {t(lang, 'kmlUndoImport')}
                    </button>
                    <button
                      onClick={() => setKmlReport(null)}
                      aria-label={t(lang, 'close')}
                      className="p-1 rounded-md text-surface-400 hover:text-accent-500"
                    >
                      <X size={13} />
                    </button>
                  </span>
                </div>
                <p>
                  {t(lang, 'kmlPoints')}: {kmlReport.summary.points} · {t(lang, 'kmlLines')}:{' '}
                  {kmlReport.summary.lines} · {t(lang, 'kmlZones')}: {kmlReport.summary.zones} ·{' '}
                  {t(lang, 'foldersLabel')}: {kmlReport.summary.folders}
                </p>
                {kmlReport.skipped.length > 0 && (
                  <div>
                    <p className="font-medium">
                      {t(lang, 'kmlSkippedTitle')} ({kmlReport.skipped.length})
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
          </section>

          <OfflineRegionsPanel lang={lang} zoom={mapZoom} onChanged={() => void reloadRegions()} />

          <LayerManager onSelect={selectLayerItem} onZoom={zoomLayerItem} />

          <section className="glass rounded-2xl p-4">
            <h3 className="text-sm font-semibold mb-3 flex items-center gap-2">
              <Bookmark size={15} className="text-accent-500" />
              {t(lang, 'bookmarks')} ({data.bookmarks.length})
            </h3>
            {data.bookmarks.length === 0 ? (
              <p className="text-xs text-surface-400 py-3 text-center">{t(lang, 'emptyBookmarks')}</p>
            ) : (
              <ul className="space-y-1 max-h-56 overflow-y-auto scrollbar-thin">
                {data.bookmarks.map((b) => {
                  const cat = b.category ?? 'general';
                  return (
                    <li key={b.id} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-1">
                      <button
                        onClick={() => flyTo(b.lat, b.lng, b.zoom)}
                        className="min-w-0 text-start text-xs px-3 py-2 rounded-lg hover:bg-surface-100 dark:hover:bg-surface-800/60 transition-colors"
                      >
                        <span className="flex items-center gap-1.5 font-medium truncate">
                          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: b.color ?? CATEGORY_DEFAULTS[cat].color }} />
                          <span className="truncate">{b.name}</span>
                        </span>
                        <span className="block text-[10px] text-surface-400 truncate">
                          {t(lang, catKey(cat))} · {formatDD(b.lat, b.lng, 4)}
                        </span>
                      </button>
                      <button
                        onClick={() =>
                          setDetailId(b.id)
                        }
                        className="p-1.5 text-surface-400 hover:text-accent-500"
                        aria-label={t(lang, 'edit')}
                      >
                        <Pencil size={12} />
                      </button>
                      <button onClick={() => removeItem('bookmarks', b.id)} className="p-1.5 text-surface-400 hover:text-red-500" aria-label={t(lang, 'deleteBookmark')}>
                        <Trash2 size={12} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="glass rounded-2xl p-4">
            <h3 className="text-sm font-semibold mb-3 flex items-center gap-2">
              <Route size={15} className="text-accent-500" />
              {t(lang, 'routes')} ({data.routes.length})
            </h3>
            {data.routes.length === 0 ? (
              <p className="text-xs text-surface-400 py-3 text-center">{t(lang, 'emptyRoutes')}</p>
            ) : (
              <ul data-testid="route-list" className="space-y-1 max-h-56 overflow-y-auto scrollbar-thin">
                {data.routes.map((r) => (
                  <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-1">
                    <button
                      onClick={() => r.points.length && mapRef.current?.fitBounds(L.latLngBounds(r.points), { padding: [30, 30] })}
                      className="min-w-0 text-start text-xs px-3 py-2 rounded-lg hover:bg-surface-100 dark:hover:bg-surface-800/60 transition-colors"
                    >
                      <span className="flex items-center gap-1.5 font-medium">
                        <span className="w-3 h-1 rounded-full shrink-0" style={{ background: r.color }} />
                        <span className="truncate">{r.name}</span>
                      </span>
                      <span className="block text-[10px] text-surface-400 truncate">
                        {t(lang, catKey(r.category))} · {formatDistance(routeDistance(r.points), lang, settings.distanceUnit)}
                      </span>
                    </button>
                    <button
                      onClick={() => {
                        setTool('none');
                        setEditingRouteId(editingRouteId === r.id ? null : r.id);
                      }}
                      className={`p-1.5 hover:text-accent-500 ${editingRouteId === r.id ? 'text-accent-500' : 'text-surface-400'}`}
                      aria-label={t(lang, 'editVertices')}
                      title={t(lang, 'editVertices')}
                    >
                      <Pencil size={12} />
                    </button>
                    <button onClick={() => removeItem('routes', r.id)} className="p-1.5 text-surface-400 hover:text-red-500" aria-label={t(lang, 'delete')}>
                      <Trash2 size={12} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {data.polygons.length > 0 && (
            <section className="glass rounded-2xl p-4">
              <h3 className="text-sm font-semibold mb-3 flex items-center gap-2">
                <Pentagon size={15} className="text-accent-500" />
                {t(lang, 'zones')} ({data.polygons.length})
              </h3>
              <ul className="space-y-1 max-h-56 overflow-y-auto scrollbar-thin">
                {data.polygons.map((p) => (
                  <li key={p.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-1">
                    <button
                      onClick={() => p.points.length && mapRef.current?.fitBounds(L.latLngBounds(p.points), { padding: [30, 30] })}
                      className="min-w-0 text-start text-xs px-3 py-2 rounded-lg hover:bg-surface-100 dark:hover:bg-surface-800/60 transition-colors"
                    >
                      <span className="block font-medium truncate">{p.name}</span>
                      <span className="block text-[10px] text-surface-400 truncate">
                        {t(lang, catKey(p.category))} · {formatArea(polygonAreaSqMeters(p.points), lang, settings.areaUnit)}
                      </span>
                    </button>
                    <button onClick={() => removeItem('polygons', p.id)} className="p-1.5 text-surface-400 hover:text-red-500" aria-label={t(lang, 'delete')}>
                      <Trash2 size={12} />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {data.customMaps.length > 0 && (
            <section className="glass rounded-2xl p-4">
              <h3 className="text-sm font-semibold mb-3 flex items-center gap-2">
                <MapIcon size={15} className="text-accent-500" />
                {t(lang, 'customMaps')}
              </h3>
              <ul className="space-y-1">
                {data.customMaps.map((m) => (
                  <li key={m.id}>
                    <button
                      onClick={() => void activateCustomMap(m)}
                      className={`w-full text-start text-xs px-3 py-2 rounded-lg transition-colors ${
                        activeCustom === m.id ? 'bg-accent-500/10 text-accent-500' : 'hover:bg-surface-100 dark:hover:bg-surface-800/60'
                      }`}
                    >
                      {m.name}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>

      {/* Marker modal (new or edit) */}
      <Modal open={!!markerForm} onClose={cancelMarkerForm} title={t(lang, markerForm?.id ? 'editMarker' : 'addBookmark')} width="max-w-md">
        {markerForm && (
          <div className="space-y-3">
            <input
              autoFocus
              value={markerForm.name}
              onChange={(e) => setMarkerForm({ ...markerForm, name: e.target.value })}
              placeholder={t(lang, 'geoName')}
              className={fieldCls}
              onKeyDown={(e) => e.key === 'Enter' && void saveMarker()}
            />
            <textarea
              value={markerForm.note}
              onChange={(e) => setMarkerForm({ ...markerForm, note: e.target.value })}
              placeholder={t(lang, 'geoNote')}
              rows={2}
              className={fieldCls}
            />
            <MarkerPhotoPicker photoId={markerForm.photoId} onChange={handleFormPhotoPick} />
            <label className="block text-xs text-surface-400">
              {t(lang, 'geoCategory')}
              <CustomSelect
                value={markerForm.category}
                onChange={(v) => {
                  const c = v as GeoCategory;
                  setMarkerForm({ ...markerForm, category: c });
                }}
                ariaLabel={t(lang, 'geoCategory')}
                options={GEO_CATEGORIES.map((c) => ({ value: c, label: t(lang, catKey(c)) }))}
                className={`${fieldCls} mt-1 text-surface-900 dark:text-surface-100 flex items-center justify-between gap-2 cursor-pointer`}
              />
            </label>
            <label className="block text-xs text-surface-400">
              {t(lang, 'eventDate')}
              <DatePickerSheet
                value={markerForm.eventDate}
                onChange={(v) => setMarkerForm({ ...markerForm, eventDate: v })}
                ariaLabel={t(lang, 'eventDate')}
                className={`${fieldCls} mt-1 flex items-center justify-between gap-2 cursor-pointer`}
              />
            </label>
            <div>
              <p className="text-xs text-surface-400 mb-1">{t(lang, 'geoIcon')}</p>
              <div className="flex flex-wrap gap-1.5">
                {MARKER_ICONS.map((ic) => (
                  <button
                    key={ic}
                    onClick={() => setMarkerForm({ ...markerForm, icon: ic })}
                    aria-label={ic}
                    aria-pressed={markerForm.icon === ic}
                    className={`p-1 rounded-full ${markerForm.icon === ic ? 'ring-2 ring-accent-500' : ''}`}
                    dangerouslySetInnerHTML={{ __html: markerSvgHtml(ic, markerForm.color, false, markerForm.size) }}
                  />
                ))}
              </div>
            </div>
            <ColorRow lang={lang} value={markerForm.color} onChange={(c) => setMarkerForm({ ...markerForm, color: c })} />
            <div>
              <p className="text-xs text-surface-400 mb-1">{t(lang, 'markerSize')}</p>
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={MARKER_MIN_SIZE}
                  max={MARKER_MAX_SIZE}
                  step={1}
                  value={markerForm.size}
                  aria-label={t(lang, 'markerSize')}
                  onChange={(e) => setMarkerForm({ ...markerForm, size: Number(e.target.value) })}
                  className="flex-1 accent-accent-500"
                />
                <span className="text-xs text-surface-400 w-10 shrink-0" dir="ltr">
                  {markerForm.size}px
                </span>
              </div>
            </div>
            <p className="text-[11px] text-surface-400" dir="ltr">
              {formatDD(markerForm.lat, markerForm.lng)} · {formatDMS(markerForm.lat, markerForm.lng)}
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button onClick={cancelMarkerForm} className="px-4 py-2 text-sm rounded-lg border border-surface-300 dark:border-surface-700">
                {t(lang, 'cancel')}
              </button>
              <button
                onClick={() => void saveMarker()}
                disabled={!markerForm.name.trim()}
                className="px-4 py-2 text-sm rounded-lg bg-accent-600 hover:bg-accent-700 text-white disabled:opacity-50"
              >
                {t(lang, 'save')}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Route / zone save modal */}
      <Modal open={!!shapeForm} onClose={() => setShapeForm(null)} title={t(lang, shapeForm?.kind === 'zone' ? 'saveAsZone' : 'saveRoute')} width="max-w-md">
        {shapeForm && (
          <div className="space-y-3">
            <input
              autoFocus
              value={shapeForm.name}
              onChange={(e) => setShapeForm({ ...shapeForm, name: e.target.value })}
              placeholder={t(lang, 'geoName')}
              className={fieldCls}
              onKeyDown={(e) => e.key === 'Enter' && void saveShape()}
            />
            <label className="block text-xs text-surface-400">
              {t(lang, 'geoCategory')}
              <CustomSelect
                value={shapeForm.category}
                onChange={(v) => setShapeForm({ ...shapeForm, category: v as GeoCategory })}
                ariaLabel={t(lang, 'geoCategory')}
                options={GEO_CATEGORIES.map((c) => ({ value: c, label: t(lang, catKey(c)) }))}
                className={`${fieldCls} mt-1 text-surface-900 dark:text-surface-100 flex items-center justify-between gap-2 cursor-pointer`}
              />
            </label>
            {shapeForm.kind === 'route' && (
              <div>
                <p className="text-xs text-surface-400 mb-1">{t(lang, 'routeStyle')}</p>
                <div className="flex gap-1.5">
                  {(['solid', 'dashed', 'dotted'] as RouteLineStyle[]).map((s) => (
                    <button
                      key={s}
                      onClick={() => setShapeForm({ ...shapeForm, style: s })}
                      aria-pressed={shapeForm.style === s}
                      className={`px-3 py-1.5 rounded-lg text-xs glass ${shapeForm.style === s ? 'text-accent-500 border-accent-500/40' : ''}`}
                    >
                      {t(lang, `style_${s}` as TranslationKey)}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <ColorRow lang={lang} value={shapeForm.color} onChange={(c) => setShapeForm({ ...shapeForm, color: c })} />
            <p className="text-[11px] text-surface-400">{hud}</p>
            <div className="flex justify-end gap-2 pt-1">
              <button onClick={() => setShapeForm(null)} className="px-4 py-2 text-sm rounded-lg border border-surface-300 dark:border-surface-700">
                {t(lang, 'cancel')}
              </button>
              <button
                onClick={() => void saveShape()}
                disabled={!shapeForm.name.trim()}
                className="px-4 py-2 text-sm rounded-lg bg-accent-600 hover:bg-accent-700 text-white disabled:opacity-50"
              >
                {t(lang, 'save')}
              </button>
            </div>
          </div>
        )}
      </Modal>

      <OfflineMapsModal open={offlineOpen} onClose={() => setOfflineOpen(false)} onChanged={retryTiles} />

      {/* Custom map import modal */}
      <Modal open={mapImportOpen} onClose={() => setMapImportOpen(false)} title={t(lang, 'geoImportMap')} width="max-w-sm">
        <p className="text-xs text-surface-400 mb-3">{t(lang, 'customMapHint')}</p>
        <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setPendingMapFile(e.target.files?.[0] || null)} className="w-full text-xs mb-3" />
        <input value={mapName} onChange={(e) => setMapName(e.target.value)} placeholder={t(lang, 'mapName')} className={fieldCls} />
        <div className="flex justify-end gap-2 mt-4">
          <button onClick={() => setMapImportOpen(false)} className="px-4 py-2 text-sm rounded-lg border border-surface-300 dark:border-surface-700">
            {t(lang, 'cancel')}
          </button>
          <button
            onClick={() => void importCustomMap()}
            disabled={!pendingMapFile || !mapName.trim()}
            className="px-4 py-2 text-sm rounded-lg bg-accent-600 hover:bg-accent-700 text-white disabled:opacity-50"
          >
            {t(lang, 'importMap')}
          </button>
        </div>
      </Modal>

      <MapReportPanel open={reportOpen} onClose={() => setReportOpen(false)} getScene={getReportScene} />

      {detailId && (
        <PointDetailSheet key={detailId} bookmarkId={detailId} onClose={() => setDetailId(null)} />
      )}

      <ConfirmDialog
        open={!!pendingDelete}
        title={t(lang, 'confirmDelete')}
        message={t(lang, 'confirmDeleteItem')}
        onConfirm={confirmRemoveItem}
        onCancel={() => setPendingDelete(null)}
      />

      <ConfirmDialog
        open={!!pendingKmlDuplicate}
        title={t(lang, 'kmlDuplicateTitle')}
        message={t(lang, 'kmlDuplicateMsg').replace('{name}', pendingKmlDuplicate?.fileName ?? '')}
        confirmLabel={t(lang, 'kmlImportAsCopy')}
        danger={false}
        onConfirm={() => {
          const pending = pendingKmlDuplicate;
          setPendingKmlDuplicate(null);
          if (pending) void proceedKmlImport(pending.res, pending.hash, pending.fileName);
        }}
        onCancel={() => setPendingKmlDuplicate(null)}
      />
    </div>
  );
}

function OfflineMapsModal({ open, onClose, onChanged }: { open: boolean; onClose: () => void; onChanged: () => void }) {
  const { data, showToast } = useApp();
  const lang = data.language;
  const [packs, setPacks] = useState<DownloadedPackMeta[]>([]);
  const [pendingRemoveId, setPendingRemoveId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState<PackDownloadProgress | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const estimates = useMemo(() => Object.fromEntries(OFFLINE_REGION_PACKS.map((p) => [p.id, estimatePackTileCount(p)])), []);

  const refresh = useCallback(async () => {
    setPacks((await getOfflineTileStats()).packs);
  }, []);

  useEffect(() => {
    if (open) void refresh();
  }, [open, refresh]);

  useEffect(() => () => abortRef.current?.abort(), []);

  async function download(id: string) {
    const pack = OFFLINE_REGION_PACKS.find((p) => p.id === id);
    if (!pack) return;
    if (!navigator.onLine) {
      showToast(t(lang, 'needOnline'));
      return;
    }
    const ac = new AbortController();
    abortRef.current = ac;
    setBusy(id);
    setProgress({ completed: 0, total: estimates[id] ?? 0, failed: 0, bytes: 0 });
    const res = await downloadOfflinePack(pack, setProgress, ac.signal);
    setBusy(null);
    setProgress(null);
    abortRef.current = null;
    if (!res.aborted) showToast(t(lang, res.ok ? 'downloadDone' : 'downloadFailed'));
    await refresh();
    onChanged();
  }

  async function remove(id: string) {
    setPendingRemoveId(id);
  }

  async function confirmRemove() {
    const id = pendingRemoveId;
    if (!id) return;
    setPendingRemoveId(null);
    await deleteOfflinePack(id);
    await refresh();
    onChanged();
  }

  const totalBytes = packs.reduce((s, p) => s + p.sizeBytes, 0);
  const totalTiles = packs.reduce((s, p) => s + p.tileCount, 0);

  return (
    <Modal open={open} onClose={onClose} title={t(lang, 'offlineMaps')} width="max-w-lg">
      <p className="text-xs text-surface-400 mb-2">{t(lang, 'offlineMapsHint')}</p>
      <p data-testid="offline-usage" className="text-xs font-medium mb-4">
        {t(lang, 'storageUsed')}: {formatByteSize(totalBytes)} · {totalTiles} {t(lang, 'tiles')}
      </p>
      <ul className="space-y-2">
        {OFFLINE_REGION_PACKS.map((p) => {
          const meta = packs.find((x) => x.packId === p.id);
          const isBusy = busy === p.id;
          return (
            <li key={p.id} className="glass rounded-xl p-3">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 items-start">
                <div className="min-w-0">
                  <p className="text-sm font-medium">{lang === 'ar' ? p.nameAr : p.nameFr}</p>
                  <p className="text-[11px] text-surface-400">{lang === 'ar' ? p.descAr : p.descFr}</p>
                  <p className="text-[11px] text-surface-400 mt-0.5">
                    {meta
                      ? `${t(lang, meta.complete === false ? 'downloadIncomplete' : 'downloaded')} · ${meta.tileCount} ${t(lang, 'tiles')} · ${formatByteSize(meta.sizeBytes)}`
                      : `${t(lang, 'approxTiles')} ${estimates[p.id] ?? 0} ${t(lang, 'tiles')}`}
                  </p>
                </div>
                <div className="flex gap-1 shrink-0">
                  {isBusy ? (
                    <button onClick={() => abortRef.current?.abort()} className="px-3 py-1.5 rounded-lg text-xs glass hover:text-red-500">
                      {t(lang, 'cancel')}
                    </button>
                  ) : (
                    <button
                      onClick={() => void download(p.id)}
                      disabled={!!busy}
                      className="px-3 py-1.5 rounded-lg text-xs bg-accent-600 hover:bg-accent-700 text-white disabled:opacity-50"
                    >
                      {t(lang, 'download')}
                    </button>
                  )}
                  {meta && !isBusy && (
                    <button onClick={() => void remove(p.id)} className="p-1.5 text-surface-400 hover:text-red-500" aria-label={t(lang, 'delete')}>
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </div>
              {isBusy && progress && (
                <div className="mt-2">
                  <div className="h-1.5 rounded-full bg-surface-200 dark:bg-surface-800 overflow-hidden">
                    <div className="h-full bg-accent-500 transition-all" style={{ width: `${progress.total ? (progress.completed / progress.total) * 100 : 0}%` }} />
                  </div>
                  <p className="text-[10px] text-surface-400 mt-1" dir="ltr">
                    {progress.completed}/{progress.total} · {formatByteSize(progress.bytes)}
                  </p>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <ConfirmDialog
        open={pendingRemoveId !== null}
        title={t(lang, 'confirmDelete')}
        message={t(lang, 'confirmDeleteItem')}
        onConfirm={() => void confirmRemove()}
        onCancel={() => setPendingRemoveId(null)}
      />
    </Modal>
  );
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
