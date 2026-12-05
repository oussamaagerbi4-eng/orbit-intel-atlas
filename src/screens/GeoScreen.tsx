import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Map as MapIcon,
  Search,
  Bookmark,
  Trash2,
  Layers,
  Route,
  Upload,
  Loader2,
  WifiOff,
  AlertCircle,
  RotateCw,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { t } from '@/lib/i18n';
import { uid, type MapBookmark } from '@/lib/dataStore';
import { importFile, retrieveFileBlob } from '@/lib/fileService';
import { Modal } from '@/components/Modal';
import { TUNISIA_BOUNDS, controlCorners } from '@/lib/geo';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';

interface CustomMap {
  id: string;
  fileId: string;
  name: string;
  bounds: [[number, number], [number, number]];
}

type LayerMode = 'standard' | 'terrain' | 'aerial';

const LAYER_URLS: Record<LayerMode, string> = {
  standard: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
  terrain: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
  aerial: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
};

const LAYER_ATTR: Record<LayerMode, string> = {
  standard: '© OpenStreetMap contributors',
  terrain: '© OpenTopoMap (CC-BY-SA)',
  aerial: 'Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics',
};

export function GeoPage() {
  const { data, mutate, showToast } = useApp();
  const lang = data.language;
  const mapRef = useRef<L.Map | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const markerLayerRef = useRef<L.LayerGroup | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const routePointsRef = useRef<Array<[number, number]>>([]);
  const baseLayerRef = useRef<L.TileLayer | null>(null);
  const zoomControlRef = useRef<L.Control.Zoom | null>(null);
  const imgOverlayRef = useRef<L.ImageOverlay | null>(null);
  const resizeObserverRef = useRef<ResizeObserver | null>(null);
  const tileErrorsRef = useRef(0);
  const tileLoadedRef = useRef(0);

  // Latest-value refs so the map click handler never reads stale state
  const routeModeRef = useRef(false);
  const bookmarkModalRef = useRef(false);
  const [routeMode, setRouteMode] = useState(false);
  const [bookmarkModal, setBookmarkModal] = useState<{ lat: number; lng: number; zoom: number } | null>(null);

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Array<{ display_name: string; lat: string; lon: string }>>([]);
  const [searching, setSearching] = useState(false);
  const [layer, setLayer] = useState<LayerMode>('standard');
  const [customMaps, setCustomMaps] = useState<CustomMap[]>([]);
  const [activeCustom, setActiveCustom] = useState<string | null>(null);
  const [bookmarkName, setBookmarkName] = useState('');
  const [mapImportOpen, setMapImportOpen] = useState(false);
  const [mapName, setMapName] = useState('');
  const [pendingMapFile, setPendingMapFile] = useState<globalThis.File | null>(null);

  // 'idle' = waiting for layout, 'loading' = tiles in flight, 'ready', 'error'
  const [tileState, setTileState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [online, setOnline] = useState(navigator.onLine);

  useEffect(() => {
    routeModeRef.current = routeMode;
  }, [routeMode]);
  useEffect(() => {
    bookmarkModalRef.current = !!bookmarkModal;
  }, [bookmarkModal]);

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
    tileErrorsRef.current = 0;
    tileLoadedRef.current = 0;
    tl.on('tileloadstart', () => {
      setTileState((s) => (s === 'ready' ? s : 'loading'));
    });
    tl.on('tileload', () => {
      tileLoadedRef.current += 1;
      setTileState('ready');
    });
    tl.on('tileerror', () => {
      tileErrorsRef.current += 1;
      // Only surface an error once tiles have actually had a chance to load
      if (tileLoadedRef.current === 0 && tileErrorsRef.current >= 3) {
        setTileState('error');
      }
    });
  }, []);

  const setBaseLayerInternal = useCallback(
    (mode: LayerMode, map: L.Map): L.TileLayer => {
      if (baseLayerRef.current) {
        map.removeLayer(baseLayerRef.current);
        baseLayerRef.current = null;
      }
      const tl = L.tileLayer(LAYER_URLS[mode], {
        attribution: LAYER_ATTR[mode],
        // small native retry: Leaflet re-requests an errored tile URL once
        errorTileUrl: undefined,
        keepBuffer: 2,
      }).addTo(map);
      attachTileHandlers(tl);
      baseLayerRef.current = tl;
      setTileState('loading');
      return tl;
    },
    [attachTileHandlers]
  );

  const retryTiles = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    setBaseLayerInternal(layer, map);
    map.eachLayer((l) => {
      if (l instanceof L.TileLayer) l.redraw();
    });
  }, [layer, setBaseLayerInternal]);

  const setLayerMode = useCallback(
    (mode: LayerMode) => {
      setLayer(mode);
      setActiveCustom(null);
      const map = mapRef.current;
      if (!map) return;
      setBaseLayerInternal(mode, map);
      if (imgOverlayRef.current) {
        map.removeLayer(imgOverlayRef.current);
        imgOverlayRef.current = null;
      }
    },
    [setBaseLayerInternal]
  );

  // Map lifecycle: init only after the container has a real size, track it with
  // ResizeObserver, and tear down cleanly on unmount.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let disposed = false;
    let map: L.Map | null = null;

    function initWhenVisible() {
      if (disposed || map || !el) return;
      // Wait until the container is actually laid out with a non-zero box;
      // initializing earlier is the root cause of the blank-map glitch.
      if (el.clientWidth < 10 || el.clientHeight < 10) return;

      map = L.map(el, {
        // added below at the corner that matches the reading direction
        zoomControl: false,
        // avoid double zoom on touch devices
        touchZoom: true,
      });
      // Open on Tunisia, fitted to whatever shape the map has (phone or desktop).
      map.fitBounds(TUNISIA_BOUNDS, { animate: false });
      const corners = controlCorners(document.documentElement.dir === 'rtl' ? 'rtl' : 'ltr');
      zoomControlRef.current = L.control.zoom({ position: corners.zoom }).addTo(map);
      map.attributionControl.setPosition(corners.attribution);
      mapRef.current = map;
      markerLayerRef.current = L.layerGroup().addTo(map);
      routeLayerRef.current = L.layerGroup().addTo(map);
      setBaseLayerInternal('standard', map);

      map.on('click', (e: L.LeafletMouseEvent) => {
        if (bookmarkModalRef.current) return;
        if (routeModeRef.current) {
          routePointsRef.current.push([e.latlng.lat, e.latlng.lng]);
          L.circleMarker([e.latlng.lat, e.latlng.lng], { radius: 4, color: '#22d3ee' }).addTo(routeLayerRef.current!);
          if (routePointsRef.current.length > 1) {
            L.polyline(routePointsRef.current, { color: '#22d3ee', weight: 3 }).addTo(routeLayerRef.current!);
          }
        } else {
          setBookmarkModal({ lat: e.latlng.lat, lng: e.latlng.lng, zoom: map!.getZoom() });
        }
      });

      // Re-measure whenever the container box changes (rotation, resize,
      // sidebar transitions, fonts loading late on Samsung browsers).
      const ro = new ResizeObserver(() => {
        mapRef.current?.invalidateSize({ animate: false });
      });
      ro.observe(el);
      resizeObserverRef.current = ro;

      // one deferred measurement right after init for late CSS/font layout
      requestAnimationFrame(() => {
        mapRef.current?.invalidateSize({ animate: false });
      });
    }

    initWhenVisible();
    // If the container was still zero-sized (e.g. mid navigation transition),
    // observe it and initialize as soon as it gains a real box.
    if (!map) {
      const bootRo = new ResizeObserver(() => initWhenVisible());
      bootRo.observe(el);
      resizeObserverRef.current = bootRo;
    }

    return () => {
      disposed = true;
      resizeObserverRef.current?.disconnect();
      resizeObserverRef.current = null;
      if (map) {
        map.remove();
        map = null;
      }
      mapRef.current = null;
      markerLayerRef.current = null;
      routeLayerRef.current = null;
      baseLayerRef.current = null;
      zoomControlRef.current = null;
      imgOverlayRef.current = null;
      setTileState('idle');
    };
  }, [setBaseLayerInternal]);

  // Keep Leaflet's own controls on the correct side when the language changes.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const corners = controlCorners(lang === 'ar' ? 'rtl' : 'ltr');
    zoomControlRef.current?.setPosition(corners.zoom);
    map.attributionControl.setPosition(corners.attribution);
  }, [lang]);

  // render markers from bookmarks + notes
  useEffect(() => {
    const layer = markerLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    for (const b of data.bookmarks) {
      L.marker([b.lat, b.lng], {
        icon: L.divIcon({
          className: '',
          html: `<div style="width:14px;height:14px;border-radius:50%;background:#22d3ee;border:3px solid rgba(34,211,238,0.35);box-shadow:0 0 8px rgba(34,211,238,0.6)"></div>`,
          iconSize: [14, 14],
          iconAnchor: [7, 7],
        }),
      })
        .bindPopup(`<b>${escapeHtml(b.name)}</b><br/>${escapeHtml(b.note)}`)
        .addTo(layer);
    }
  }, [data.bookmarks]);

  async function searchLocation() {
    if (!query.trim()) return;
    setSearching(true);
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(query.trim())}`,
        { headers: { Accept: 'application/json' } }
      );
      const json = await res.json();
      setResults(Array.isArray(json) ? json : []);
    } catch {
      setResults([]);
      showToast(lang === 'ar' ? 'تعذر الوصول لخدمة البحث — تحقق من الاتصال' : 'Service de recherche indisponible — vérifiez la connexion');
    } finally {
      setSearching(false);
    }
  }

  function flyTo(lat: number, lng: number, zoom = 12) {
    mapRef.current?.flyTo([lat, lng], zoom, { duration: 1 });
  }

  function setBaseLayer(mode: LayerMode) {
    setLayerMode(mode);
  }

  async function activateCustomMap(m: CustomMap) {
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
    const url = URL.createObjectURL(blob);
    imgOverlayRef.current = L.imageOverlay(url, m.bounds).addTo(map);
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
    const lat = center?.lat ?? 33.5;
    const lng = center?.lng ?? 36.2;
    const d = 0.08;
    const m: CustomMap = {
      id: uid('cmap'),
      fileId: res.file.id,
      name: mapName.trim(),
      bounds: [
        [lat - d, lng - d],
        [lat + d, lng + d],
      ],
    };
    setCustomMaps((prev) => [...prev, m]);
    setMapImportOpen(false);
    setMapName('');
    setPendingMapFile(null);
    await activateCustomMap(m);
  }

  async function addBookmark() {
    if (!bookmarkModal || !bookmarkName.trim()) return;
    const b: MapBookmark = {
      id: uid('bm'),
      name: bookmarkName.trim(),
      lat: bookmarkModal.lat,
      lng: bookmarkModal.lng,
      zoom: bookmarkModal.zoom,
      note: '',
      createdAt: Date.now(),
    };
    await mutate((d) => ({ ...d, bookmarks: [...d.bookmarks, b] }));
    showToast(t(lang, 'bookmarkAdded'));
    setBookmarkModal(null);
    setBookmarkName('');
  }

  return (
    <div className="space-y-5 max-w-7xl mx-auto">
      <div className="glass rounded-2xl p-4 flex items-start gap-2 text-xs text-surface-500 dark:text-surface-400">
        <MapIcon size={16} className="text-accent-500 shrink-0 mt-0.5" />
        {t(lang, 'geoOfflineHint')}
      </div>

      <div className="grid lg:grid-cols-[1fr_320px] gap-5">
        {/* Map */}
        <div className="glass rounded-2xl overflow-hidden relative min-h-[420px] lg:min-h-[560px]">
          <div ref={containerRef} className="absolute inset-0" />
          {/* Top row: Leaflet's zoom buttons occupy the start corner (space reserved by ps-11),
              then status messages, then the layer switcher at the end. One row, so nothing overlaps. */}
          <div data-testid="map-top-controls" className="absolute top-3 inset-x-3 z-[500] flex items-start gap-2 ps-11 pointer-events-none">
            <div data-testid="map-status" className="flex-1 min-w-0 flex flex-col items-start gap-1.5">
              {tileState === 'loading' && !activeCustom && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-xl glass text-[11px] font-medium text-surface-500 dark:text-surface-400 max-w-full">
                  <Loader2 size={13} className="animate-spin text-accent-500" />
                  {t(lang, 'mapLoading')}
                </div>
              )}
              {tileState === 'error' && !activeCustom && (
                <div className="flex flex-wrap items-center gap-2 px-3 py-2.5 rounded-xl glass text-[11px] font-medium text-amber-600 dark:text-amber-400 pointer-events-auto max-w-full">
                  <AlertCircle size={14} className="shrink-0" />
                  <span className="flex-1 min-w-24">{online ? t(lang, 'mapTilesError') : t(lang, 'mapOfflineNotice')}</span>
                  <button
                    onClick={retryTiles}
                    className="flex items-center gap-1 px-2 py-1 rounded-lg bg-accent-500/10 text-accent-500 hover:bg-accent-500/20 transition-colors shrink-0"
                  >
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
            {/* layer switcher */}
            <div data-testid="map-layers" className="shrink-0 flex flex-col gap-1.5 pointer-events-auto">
              {(['standard', 'terrain', 'aerial'] as LayerMode[]).map((m) => (
                <button
                  key={m}
                  onClick={() => setBaseLayer(m)}
                  className={`min-h-8 px-3 py-1.5 rounded-lg text-[11px] font-medium text-start whitespace-nowrap glass transition-colors ${
                    layer === m && !activeCustom ? 'text-accent-500 border-accent-500/40' : ''
                  }`}
                >
                  <Layers size={12} className="inline-block me-1" />
                  {t(lang, m === 'standard' ? 'standard' : m === 'terrain' ? 'terrain' : 'aerial')}
                </button>
              ))}
              <button
                onClick={() => setMapImportOpen(true)}
                className="min-h-8 px-3 py-1.5 rounded-lg text-[11px] font-medium text-start whitespace-nowrap glass hover:text-accent-500 transition-colors"
              >
                <Upload size={12} className="inline-block me-1" />
                {t(lang, 'importMap')}
              </button>
            </div>
          </div>
          {/* route controls */}
          {/* Sits above the attribution line so the two never collide on narrow maps. */}
          <div data-testid="map-route-controls" className="absolute bottom-8 start-3 end-3 z-[500] flex flex-wrap gap-2 pointer-events-none [&>button]:pointer-events-auto">
            <button
              onClick={() => {
                setRouteMode(!routeMode);
                if (routeMode) routePointsRef.current = [];
              }}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium glass transition-colors ${routeMode ? 'text-accent-500 border-accent-500/40' : ''}`}
            >
              <Route size={13} />
              {t(lang, 'drawRoute')}
            </button>
            <button
              onClick={() => {
                routePointsRef.current = [];
                routeLayerRef.current?.clearLayers();
              }}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium glass hover:text-red-500 transition-colors"
            >
              <Trash2 size={13} />
              {t(lang, 'clearRoutes')}
            </button>
          </div>
        </div>

        {/* Side panel */}
        <div className="space-y-4">
          {/* Search */}
          <section className="glass rounded-2xl p-4">
            <h3 className="text-sm font-semibold mb-3 flex items-center gap-2">
              <Search size={15} className="text-accent-500" />
              {t(lang, 'searchLocation')}
            </h3>
            <div className="flex gap-2">
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void searchLocation()}
                placeholder={t(lang, 'searchLocation')}
                className="flex-1 glass rounded-xl px-3 py-2 text-sm outline-hidden focus:ring-2 focus:ring-accent-500/40"
              />
              <button
                onClick={() => void searchLocation()}
                disabled={searching}
                className="px-3 py-2 rounded-xl bg-accent-600 hover:bg-accent-700 text-white disabled:opacity-50 transition-colors"
                aria-label={t(lang, 'search')}
              >
                <Search size={15} />
              </button>
            </div>
            {results.length > 0 && (
              <ul className="mt-3 space-y-1">
                {results.map((r, i) => (
                  <li key={i}>
                    <button
                      onClick={() => {
                        flyTo(parseFloat(r.lat), parseFloat(r.lon), 12);
                        setResults([]);
                        setQuery('');
                      }}
                      className="w-full text-start text-xs px-3 py-2 rounded-lg hover:bg-surface-100 dark:hover:bg-surface-800/60 transition-colors"
                    >
                      {r.display_name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Bookmarks */}
          <section className="glass rounded-2xl p-4">
            <h3 className="text-sm font-semibold mb-3 flex items-center gap-2">
              <Bookmark size={15} className="text-accent-500" />
              {t(lang, 'bookmarks')} ({data.bookmarks.length})
            </h3>
            {data.bookmarks.length === 0 ? (
              <p className="text-xs text-surface-400 py-3 text-center">{t(lang, 'emptyBookmarks')}</p>
            ) : (
              <ul className="space-y-1 max-h-56 overflow-y-auto scrollbar-thin">
                {data.bookmarks.map((b) => (
                  <li key={b.id} className="flex items-center gap-2 group">
                    <button
                      onClick={() => flyTo(b.lat, b.lng, b.zoom)}
                      className="flex-1 text-start text-xs px-3 py-2 rounded-lg hover:bg-surface-100 dark:hover:bg-surface-800/60 transition-colors truncate"
                    >
                      <span className="font-medium">{b.name}</span>
                      {b.note && <span className="block text-[10px] text-surface-400 truncate">{b.note}</span>}
                    </button>
                    <button
                      onClick={() => void mutate((d) => ({ ...d, bookmarks: d.bookmarks.filter((x) => x.id !== b.id) }))}
                      className="opacity-0 group-hover:opacity-100 text-surface-400 hover:text-red-500 transition-all p-1"
                      aria-label={t(lang, 'deleteBookmark')}
                    >
                      <Trash2 size={12} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Custom maps */}
          {customMaps.length > 0 && (
            <section className="glass rounded-2xl p-4">
              <h3 className="text-sm font-semibold mb-3 flex items-center gap-2">
                <MapIcon size={15} className="text-accent-500" />
                {t(lang, 'customMaps')}
              </h3>
              <ul className="space-y-1">
                {customMaps.map((m) => (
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

      {/* Bookmark modal */}
      <Modal open={!!bookmarkModal} onClose={() => setBookmarkModal(null)} title={t(lang, 'addBookmark')} width="max-w-sm">
        <input
          autoFocus
          value={bookmarkName}
          onChange={(e) => setBookmarkName(e.target.value)}
          placeholder={t(lang, 'mapName')}
          className="w-full glass rounded-xl px-4 py-2.5 text-sm outline-hidden focus:ring-2 focus:ring-accent-500/40"
          onKeyDown={(e) => e.key === 'Enter' && void addBookmark()}
        />
        {bookmarkModal && (
          <p className="text-[11px] text-surface-400 mt-2">
            {bookmarkModal.lat.toFixed(5)}, {bookmarkModal.lng.toFixed(5)}
          </p>
        )}
        <div className="flex justify-end gap-2 mt-4">
          <button onClick={() => setBookmarkModal(null)} className="px-4 py-2 text-sm rounded-lg border border-surface-300 dark:border-surface-700">
            {t(lang, 'cancel')}
          </button>
          <button onClick={() => void addBookmark()} className="px-4 py-2 text-sm rounded-lg bg-accent-600 hover:bg-accent-700 text-white">
            {t(lang, 'addBookmark')}
          </button>
        </div>
      </Modal>

      {/* Custom map import modal */}
      <Modal open={mapImportOpen} onClose={() => setMapImportOpen(false)} title={t(lang, 'geoImportMap')} width="max-w-sm">
        <p className="text-xs text-surface-400 mb-3">{t(lang, 'customMapHint')}</p>
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={(e) => setPendingMapFile(e.target.files?.[0] || null)}
          className="w-full text-xs mb-3"
        />
        <input
          value={mapName}
          onChange={(e) => setMapName(e.target.value)}
          placeholder={t(lang, 'mapName')}
          className="w-full glass rounded-xl px-4 py-2.5 text-sm outline-hidden focus:ring-2 focus:ring-accent-500/40"
        />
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
    </div>
  );
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
