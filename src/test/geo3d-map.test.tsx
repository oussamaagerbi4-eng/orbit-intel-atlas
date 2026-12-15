import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppProvider, useApp } from "@/context/AppContext";
import { DEFAULT_GEO_SETTINGS, type AppData } from "@/lib/dataStore";
import { t } from "@/lib/i18n";
import { TUNISIA_BORDER_POLYGON, searchTunisiaPlaces } from "@/lib/tunisiaData";
import { Geo3DPage } from "@/screens/Geo3DScreen";

interface FakeMapInstance {
  handlers: Record<string, (e: never) => void>;
  flyToCalls: Array<{ center: [number, number]; zoom?: number }>;
  easeToCalls: unknown[];
  queryImpl: ((layers: string[]) => unknown[]) | null;
  removed: boolean;
  sources: Record<string, unknown>;
  docReady: boolean;
  tilesSettled: boolean;
  doubleClickZoom: {
    enabled: boolean;
    enableCalls: number;
    disableCalls: number;
    isEnabled(): boolean;
    enable(): void;
    disable(): void;
  };
  setDataCounts: Record<string, number>;
  offCalls: Array<[string, unknown]>;
  isStyleLoaded(): boolean;
  loaded(): boolean;
  getCanvasContainer(): HTMLDivElement;
  opts: {
    center?: [number, number];
    zoom?: number;
    pitch?: number;
    bearing?: number;
    maxZoom?: number;
  };
  center: [number, number];
  zoomVal: number;
  pitchVal: number;
  bearingVal: number;
}

const mocks = vi.hoisted(() => {
  interface Handlers {
    [ev: string]: (e: never) => void;
  }
  class FakeMarker {
    element: unknown;
    lngLat: [number, number] | null = null;
    removed = false;
    constructor(opts?: { element?: unknown }) {
      this.element = opts?.element;
      state.markers.push(this);
    }
    setLngLat(ll: [number, number]) {
      this.lngLat = ll;
      return this;
    }
    addTo() {
      return this;
    }
    on() {
      return this;
    }
    remove() {
      this.removed = true;
    }
    getElement() {
      return this.element;
    }
    getLngLat() {
      return this.lngLat ? { lat: this.lngLat[1], lng: this.lngLat[0] } : { lat: 0, lng: 0 };
    }
  }
  class FakeMap {
    handlers: Handlers = {};
    flyToCalls: Array<{ center: [number, number]; zoom?: number }> = [];
    removed = false;
    sources: Record<string, unknown> = {};
    opts: {
      center?: [number, number];
      zoom?: number;
      pitch?: number;
      bearing?: number;
      maxZoom?: number;
    } = {};
    center: [number, number] = [10, 36];
    zoomVal = 10;
    pitchVal = 0;
    bearingVal = 0;
    constructor(opts?: {
      center?: [number, number];
      zoom?: number;
      pitch?: number;
      bearing?: number;
      maxZoom?: number;
    }) {
      this.opts = opts ?? {};
      if (opts?.center) this.center = opts.center;
      if (opts?.zoom !== undefined) this.zoomVal = opts.zoom;
      if (state.failNextConstruction) {
        state.failNextConstruction = false;
        throw new Error("WebGL unavailable");
      }
      state.instances.push(this);
    }
    // Two distinct readiness axes, mirroring real MapLibre: the style
    // document/sources (docReady, gates getSource) vs raster/DEM tile
    // settlement (tilesSettled, drives isStyleLoaded()/loaded()).
    docReady = true;
    tilesSettled = true;
    doubleClickZoom = {
      enabled: true,
      enableCalls: 0,
      disableCalls: 0,
      isEnabled() {
        return this.enabled;
      },
      enable() {
        this.enableCalls++;
        this.enabled = true;
      },
      disable() {
        this.disableCalls++;
        this.enabled = false;
      },
    };
    setDataCounts: Record<string, number> = {};
    offCalls: Array<[string, unknown]> = [];
    isStyleLoaded() {
      return this.tilesSettled;
    }
    loaded() {
      return this.tilesSettled;
    }
    on(ev: string, cb: (e: never) => void) {
      this.handlers[ev] = cb;
      return this;
    }
    off(ev: string, cb?: unknown) {
      this.offCalls.push([ev, cb]);
      if (cb && this.handlers[ev] === cb) delete this.handlers[ev];
      return this;
    }
    addControl() {}
    queryTerrainElevation() {
      return 120;
    }
    queryImpl: ((layers: string[]) => unknown[]) | null = null;
    queryRenderedFeatures(_point: unknown, opts?: { layers?: string[] }) {
      return this.queryImpl ? this.queryImpl(opts?.layers ?? []) : [];
    }
    canvasEl: HTMLDivElement = (() => {
      const d = document.createElement("div");
      d.appendChild(document.createElement("canvas"));
      return d;
    })();
    getCanvasContainer() {
      return this.canvasEl;
    }
    getSource(id: string) {
      if (!this.docReady) return undefined;
      return {
        setData: (d: unknown) => {
          this.setDataCounts[id] = (this.setDataCounts[id] ?? 0) + 1;
          this.sources[id] = d;
        },
      };
    }
    getZoom() {
      return this.zoomVal;
    }
    getCenter() {
      return { lng: this.center[0], lat: this.center[1] };
    }
    getPitch() {
      return this.pitchVal;
    }
    getBearing() {
      return this.bearingVal;
    }
    setLayoutProperty(...args: unknown[]) {
      state.layoutCalls.push(args);
    }
    setTerrain() {}
    setProjection() {}
    easeToCalls: unknown[] = [];
    easeTo(x?: unknown) {
      this.easeToCalls.push(x);
    }
    fitBounds() {}
    flyTo(x: { center: [number, number]; zoom?: number }) {
      this.flyToCalls.push(x);
      if (x.center) this.center = x.center;
      if (x.zoom !== undefined) this.zoomVal = x.zoom;
    }
    remove() {
      this.removed = true;
    }
  }
  class FakeBounds {
    constructor(
      public a: unknown,
      public b: unknown,
    ) {}
    extend() {}
  }
  class Dummy {
    constructor(..._args: unknown[]) {}
  }
  const state = {
    instances: [] as FakeMap[],
    markers: [] as FakeMarker[],
    layoutCalls: [] as unknown[][],
    failNextConstruction: false,
    protocols: {} as Record<string, unknown>,
  };
  return {
    state,
    maplibre: {
      Map: FakeMap,
      Marker: FakeMarker,
      NavigationControl: Dummy,
      GeolocateControl: Dummy,
      FullscreenControl: Dummy,
      ScaleControl: Dummy,
      LngLatBounds: FakeBounds,
      addProtocol(name: string, fn: unknown) {
        state.protocols[name] = fn;
      },
      setRTLTextPlugin() {
        return Promise.resolve();
      },
      getRTLTextPluginStatus() {
        return "deferred";
      },
    },
  };
});

vi.mock("maplibre-gl", () => ({ default: mocks.maplibre }));

// The offline banner's <Link> needs a router context; stub it as a plain
// anchor so offline-state rendering can be tested in isolation.
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    Link: ({ to, children, ...props }: { to?: unknown; children?: React.ReactNode }) => (
      <a href={String(to)} {...props}>
        {children}
      </a>
    ),
  };
});

const storeMocks = vi.hoisted(() => ({
  loadAppData: vi.fn(),
  saveAppData: vi.fn(),
  listStoredFiles: vi.fn(),
  saveStoredFiles: vi.fn(),
  retrieveFileBlob: vi.fn(),
  downloadOfflinePack: vi.fn(),
  getOfflineTileStats: vi.fn(),
  getOfflineStorageStats: vi.fn(),
}));

vi.mock("@/lib/dataStore", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/dataStore")>();
  const { DEFAULT_GEO_SETTINGS: def } = actual;
  void def;
  return { ...actual, loadAppData: storeMocks.loadAppData, saveAppData: storeMocks.saveAppData };
});

vi.mock("@/lib/offlineTiles", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/offlineTiles")>();
  return {
    ...actual,
    downloadOfflinePack: storeMocks.downloadOfflinePack,
    getOfflineTileStats: storeMocks.getOfflineTileStats,
    getOfflineStorageStats: storeMocks.getOfflineStorageStats,
  };
});

vi.mock("@/lib/fileService", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/fileService")>();
  return {
    ...actual,
    listStoredFiles: storeMocks.listStoredFiles,
    saveStoredFiles: storeMocks.saveStoredFiles,
    retrieveFileBlob: storeMocks.retrieveFileBlob,
  };
});

function makeData(): AppData {
  return {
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
    language: "ar",
    theme: "dark",
  };
}

let ctx!: ReturnType<typeof useApp>;
function Probe() {
  ctx = useApp();
  return (
    <>
      <span data-testid="ready">{String(ctx.ready)}</span>
      <span data-testid="toast">{ctx.toast ?? ""}</span>
    </>
  );
}

let lastUnmount: (() => void) | null = null;
let lastRerender: ((ui: React.ReactNode) => void) | null = null;
async function renderReady(opts?: { fireLoad?: boolean; docReady?: boolean; tilesSettled?: boolean }) {
  const utils = render(
    <AppProvider>
      <Probe />
      <Geo3DPage />
    </AppProvider>,
  );
  await waitFor(() => expect(screen.getByTestId("ready")).toHaveTextContent("true"));
  lastUnmount = utils.unmount;
  lastRerender = utils.rerender;
  await waitFor(() => expect(mocks.state.instances.length).toBeGreaterThan(0));
  const map = mocks.state.instances[mocks.state.instances.length - 1] as FakeMapInstance;
  if (opts?.docReady !== undefined) map.docReady = opts.docReady;
  if (opts?.tilesSettled !== undefined) map.tilesSettled = opts.tilesSettled;
  if (opts?.fireLoad !== false) {
    await act(async () => {
      map.handlers["load"]?.({} as never);
    });
  }
  return map;
}

type SrcFeature = {
  properties: Record<string, unknown>;
  geometry: { type: string; coordinates: unknown };
};

function srcFeatures(map: FakeMapInstance, sourceId: string): SrcFeature[] {
  return (map.sources[sourceId] as { features?: SrcFeature[] } | undefined)?.features ?? [];
}

function liveMarkers() {
  return mocks.state.markers.filter((m) => !m.removed);
}

function clickAt(map: FakeMapInstance, lat: number, lng: number) {
  const handler = map.handlers["click"];
  if (!handler) throw new Error("click handler was not registered");
  act(() => {
    handler({ lngLat: { lat, lng }, point: { x: 1, y: 1 } } as never);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.state.instances.length = 0;
  mocks.state.markers.length = 0;
  mocks.state.layoutCalls.length = 0;
  mocks.state.failNextConstruction = false;
  storeMocks.loadAppData.mockResolvedValue(makeData());
  storeMocks.saveAppData.mockResolvedValue(undefined);
  storeMocks.listStoredFiles.mockResolvedValue([]);
  storeMocks.saveStoredFiles.mockResolvedValue(undefined);
  storeMocks.retrieveFileBlob.mockResolvedValue(new Blob(["fake-jpeg"], { type: "image/jpeg" }));
  storeMocks.downloadOfflinePack.mockResolvedValue({
    ok: true,
    saved: 1,
    failed: 0,
    bytes: 42,
    aborted: false,
  });
  storeMocks.getOfflineTileStats.mockResolvedValue({ totalTiles: 0, totalBytes: 0, packs: [] });
  storeMocks.getOfflineStorageStats.mockResolvedValue({
    totalTiles: 0,
    totalBytes: 0,
    runtime: { tiles: 0, bytes: 0 },
    layers: {},
    packs: [],
  });
});

describe("Geo3D map stability", () => {
  it("map clicks reach the latest render: markers are created with current names", async () => {
    const map = await renderReady();

    fireEvent.click(screen.getByText(t("ar", "g3Marker")));
    clickAt(map, 36.8, 10.18);
    await waitFor(() => expect(ctx.data.bookmarks).toHaveLength(1));
    expect(ctx.data.bookmarks[0]?.name).toBe(`${t("ar", "g3Marker")} 1`);

    fireEvent.click(screen.getByText(t("ar", "g3Marker")));
    clickAt(map, 36.9, 10.2);
    await waitFor(() => expect(ctx.data.bookmarks).toHaveLength(2));
    // Second creation must use the LATEST data (length 1), not the first render's.
    expect(ctx.data.bookmarks[1]?.name).toBe(`${t("ar", "g3Marker")} 2`);
    expect(ctx.data.bookmarks[1]?.lat).toBeCloseTo(36.9);
  });

  it("route tool accumulates draft points from clicks", async () => {
    const map = await renderReady();
    fireEvent.click(screen.getByText(t("ar", "g3Path")));
    clickAt(map, 36.8, 10.18);
    clickAt(map, 36.9, 10.28);
    await waitFor(() =>
      expect(screen.getByTestId("geo3d-hud").textContent).toContain(t("ar", "distance")),
    );
  });

  it("shows a fallback with retry when map construction fails, and recovers on retry", async () => {
    mocks.state.failNextConstruction = true;
    render(
      <AppProvider>
        <Probe />
        <Geo3DPage />
      </AppProvider>,
    );
    await waitFor(() => expect(screen.getByTestId("ready")).toHaveTextContent("true"));
    expect(await screen.findByText(t("ar", "g3MapLoadFailed"))).toBeTruthy();

    fireEvent.click(screen.getByText(t("ar", "retry")));
    await waitFor(() => expect(mocks.state.instances.length).toBe(1));
    await waitFor(() => expect(screen.queryByText(t("ar", "g3MapLoadFailed"))).toBeNull());
  });

  it("search by coordinates flies the map and drops a pin", async () => {
    const map = await renderReady();
    const input = screen.getByPlaceholderText(t("ar", "searchLocation"));
    fireEvent.change(input, { target: { value: "36.8065, 10.1815" } });
    fireEvent.click(screen.getByRole("button", { name: t("ar", "search") }));

    await waitFor(() => expect(map.flyToCalls.length).toBeGreaterThan(0));
    expect(map.flyToCalls[0]?.center).toEqual([10.1815, 36.8065]);
    expect(map.flyToCalls[0]?.zoom).toBe(13);
  });

  it("search by place name lists offline Tunisia places and flies there", async () => {
    const map = await renderReady();
    const place = searchTunisiaPlaces("Sousse", 1)[0];
    expect(place).toBeTruthy();

    const input = screen.getByPlaceholderText(t("ar", "searchLocation"));
    fireEvent.change(input, { target: { value: "Sousse" } });

    const results = await screen.findAllByText(place!.nameAr, { exact: false });
    fireEvent.click(results[0]!);

    await waitFor(() => expect(map.flyToCalls.length).toBeGreaterThan(0));
    expect(map.flyToCalls[0]?.center).toEqual([place!.lng, place!.lat]);
  });
});

describe("Geo3D Round 2: camera, coordinates, points", () => {
  it("restores the saved camera position on map creation", async () => {
    storeMocks.loadAppData.mockResolvedValue({
      ...makeData(),
      geoSettings: {
        ...DEFAULT_GEO_SETTINGS,
        camera: { center: [10.5, 36.8], zoom: 9.25, pitch: 40, bearing: 15 },
      },
    });
    const map = await renderReady();
    expect(map.opts.center).toEqual([10.5, 36.8]);
    expect(map.opts.zoom).toBe(9.25);
    expect(map.opts.pitch).toBe(40);
    expect(map.opts.bearing).toBe(15);
  });

  it("sets the Geo3D map maxZoom ceiling to 19 (the Standard/Satellite source ceiling)", async () => {
    const map = await renderReady();
    expect(map.opts.maxZoom).toBe(19);
  });

  it("clamps a restored camera zoom above the ceiling to 19, preserving the rest of the camera", async () => {
    storeMocks.loadAppData.mockResolvedValue({
      ...makeData(),
      geoSettings: {
        ...DEFAULT_GEO_SETTINGS,
        // Pre-ceiling saved records may hold zoom up to 22.
        camera: { center: [10.5, 36.8], zoom: 21.5, pitch: 40, bearing: 15 },
      },
    });
    const map = await renderReady();
    expect(map.opts.maxZoom).toBe(19);
    expect(map.opts.zoom).toBe(19);
    expect(map.zoomVal).toBe(19);
    expect(map.opts.center).toEqual([10.5, 36.8]);
    expect(map.opts.pitch).toBe(40);
    expect(map.opts.bearing).toBe(15);
  });

  it("restores a camera saved exactly at the ceiling unchanged", async () => {
    storeMocks.loadAppData.mockResolvedValue({
      ...makeData(),
      geoSettings: {
        ...DEFAULT_GEO_SETTINGS,
        camera: { center: [10.5, 36.8], zoom: 19, pitch: 0, bearing: 0 },
      },
    });
    const map = await renderReady();
    expect(map.opts.maxZoom).toBe(19);
    expect(map.opts.zoom).toBe(19);
  });

  it("measurement unit selectors persist distance and area preferences independently", async () => {
    await renderReady();
    fireEvent.click(screen.getAllByText(t("ar", "layers"))[0]!);

    const distanceSelect = await screen.findByLabelText(t("ar", "distanceUnit"));
    const areaSelect = await screen.findByLabelText(t("ar", "areaUnit"));
    expect(distanceSelect).toHaveTextContent(t("ar", "unitAuto"));
    expect(areaSelect).toHaveTextContent(t("ar", "unitAuto"));

    fireEvent.click(distanceSelect);
    fireEvent.click(await screen.findByRole("option", { name: t("ar", "unitKilometres") }));
    await waitFor(() => expect(ctx.data.geoSettings.distanceUnit).toBe("km"));
    expect(ctx.data.geoSettings.areaUnit).toBe("auto");

    fireEvent.click(areaSelect);
    fireEvent.click(await screen.findByRole("option", { name: t("ar", "unitHectares") }));
    await waitFor(() => expect(ctx.data.geoSettings.areaUnit).toBe("ha"));
    expect(ctx.data.geoSettings.distanceUnit).toBe("km");
  });

  it("persists camera position/zoom on moveend", async () => {
    const map = await renderReady();
    map.center = [11.1234567, 37.7654321];
    map.zoomVal = 8.5;
    map.pitchVal = 30;
    map.bearingVal = -20;
    await act(async () => {
      map.handlers["moveend"]?.({} as never);
    });
    await waitFor(
      () =>
        expect(ctx.data.geoSettings.camera).toEqual({
          center: [11.123457, 37.765432],
          zoom: 8.5,
          pitch: 30,
          bearing: -20,
        }),
      { timeout: 3000 },
    );
  });

  it("marker coordinates can be edited (and invalid values rejected)", async () => {
    const map = await renderReady();
    fireEvent.click(screen.getByText(t("ar", "g3Marker")));
    clickAt(map, 36.8, 10.18);
    await waitFor(() => expect(ctx.data.bookmarks).toHaveLength(1));

    const latInput = await screen.findByLabelText(t("ar", "latitude"));
    fireEvent.change(latInput, { target: { value: "37.5" } });
    fireEvent.blur(latInput);
    await waitFor(() => expect(ctx.data.bookmarks[0]?.lat).toBe(37.5));

    fireEvent.change(latInput, { target: { value: "999" } });
    fireEvent.blur(latInput);
    await act(async () => {
      await Promise.resolve();
    });
    expect(ctx.data.bookmarks[0]?.lat).toBe(37.5);
  });

  it("double-click finishes a route; points can then be edited and deleted", async () => {
    const map = await renderReady();
    fireEvent.click(screen.getByText(t("ar", "g3Path")));
    clickAt(map, 36.8, 10.18);
    clickAt(map, 36.9, 10.28);
    clickAt(map, 37.0, 10.38);

    await act(async () => {
      map.handlers["dblclick"]?.({ preventDefault: () => undefined } as never);
    });
    await waitFor(() => expect(ctx.data.routes).toHaveLength(1));
    expect(ctx.data.routes[0]?.points).toHaveLength(3);

    // Edit first point latitude via the inspector point editor.
    const lat1 = await screen.findByLabelText(`${t("ar", "latitude")} 1`);
    fireEvent.change(lat1, { target: { value: "36.7" } });
    fireEvent.blur(lat1);
    await waitFor(() => expect(ctx.data.routes[0]?.points[0]?.[0]).toBe(36.7));

    // Delete the third point.
    fireEvent.click(screen.getByLabelText(`${t("ar", "delete")} 3`));
    await waitFor(() => expect(ctx.data.routes[0]?.points).toHaveLength(2));
    expect(ctx.data.routes[0]?.points[1]?.[0]).toBeCloseTo(36.9);
  });

  it("finishing a measurement reports distance/area in a toast", async () => {
    const map = await renderReady();
    fireEvent.click(screen.getByText(t("ar", "g3Measure")));
    clickAt(map, 36.8, 10.18);
    clickAt(map, 36.9, 10.28);
    clickAt(map, 36.95, 10.38);
    fireEvent.click(screen.getByText(t("ar", "g3Finish")));

    await waitFor(() =>
      expect(screen.getByTestId("toast").textContent).toContain(t("ar", "distance")),
    );
    expect(screen.getByTestId("toast").textContent).toContain(t("ar", "area"));
  });

  it("coordinate search rejects out-of-range values with a specific message", async () => {
    const map = await renderReady();
    const input = screen.getByPlaceholderText(t("ar", "searchLocation"));
    fireEvent.change(input, { target: { value: "999, 999" } });
    fireEvent.click(screen.getByRole("button", { name: t("ar", "search") }));

    await waitFor(() =>
      expect(screen.getByTestId("toast").textContent).toContain(t("ar", "g3CoordsOutOfRange")),
    );
    expect(map.flyToCalls).toHaveLength(0);
  });
});

describe("Geo3D camera save debouncing", () => {
  it("coalesces rapid moveend events into one save with the final camera", async () => {
    const map = await renderReady();
    vi.useFakeTimers();
    try {
      const fire = () => map.handlers["moveend"]?.({} as never);
      map.center = [10, 36];
      fire();
      map.center = [10.5, 36.5];
      fire();
      map.center = [11, 37];
      map.zoomVal = 9;
      fire();
      // Nothing written yet (debounce window still open).
      expect(ctx.data.geoSettings.camera).toBeUndefined();
      act(() => {
        vi.advanceTimersByTime(800);
      });
      expect(ctx.data.geoSettings.camera?.center).toEqual([11, 37]);
      expect(ctx.data.geoSettings.camera?.zoom).toBe(9);
      expect(storeMocks.saveAppData.mock.calls.length).toBeLessThanOrEqual(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it("flushes the pending camera on unmount without waiting for the debounce", async () => {
    const map = await renderReady();
    vi.useFakeTimers();
    map.center = [10.25, 36.25];
    map.zoomVal = 7;
    map.handlers["moveend"]?.({} as never);
    expect(ctx.data.geoSettings.camera).toBeUndefined();
    vi.useRealTimers();
    // Simulate in-app navigation away: only the Geo3D page unmounts,
    // the AppProvider (like in production) stays mounted.
    act(() =>
      lastRerender?.(
        <AppProvider>
          <Probe />
        </AppProvider>,
      ),
    );
    await waitFor(() => expect(ctx.data.geoSettings.camera?.center).toEqual([10.25, 36.25]));
  });
});

describe("Geo3D offline layers", () => {
  it("registers the tiu-tile protocol before creating the map", async () => {
    await renderReady();
    expect(mocks.state.protocols["tiu-tile"]).toBeTypeOf("function");
  });

  it("loads governorate boundaries and sets them on the govbound source", async () => {
    const fc = {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: { pcode: "TUN.001.001", name: "Tunis", name_ar: "تونس" },
          geometry: {
            type: "Polygon",
            coordinates: [
              [
                [10, 36],
                [10.3, 36],
                [10.3, 36.3],
                [10, 36.3],
                [10, 36],
              ],
            ],
          },
        },
      ],
    };
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => fc,
    }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const map = await renderReady();
      await waitFor(() => expect(map.sources["govbound"]).toEqual(fc));
      const urls = (fetchMock.mock.calls as unknown[][]).map((c) => String(c[0]));
      expect(urls.some((u) => u.includes("tunisia-governorates"))).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("offline packs section downloads a Tunisia pack", async () => {
    await renderReady();
    fireEvent.click(screen.getAllByText(t("ar", "layers"))[0]!);
    expect(await screen.findByText(t("ar", "offlineMaps"))).toBeTruthy();
    const downloadBtns = await screen.findAllByText(t("ar", "download"));
    fireEvent.click(downloadBtns[0]!);
    await waitFor(() => expect(storeMocks.downloadOfflinePack).toHaveBeenCalledTimes(1));
    expect(storeMocks.downloadOfflinePack).toHaveBeenCalledWith(
      expect.objectContaining({ id: "tn-overview" }),
      expect.anything(),
      expect.anything(),
    );
  });
});

describe("Geo3D boundaries, DEM packs and tile archives", () => {
  it("clicking a governorate identifies it with name, code and region", async () => {
    const map = await renderReady();
    map.queryImpl = (layers) =>
      layers.includes("gov-fill")
        ? [
            {
              properties: {
                pcode: "TUN.001.001",
                name: "Tunis",
                name_ar: "تونس",
                region: "North East",
                region_ar: "الشمال الشرقي",
              },
            },
          ]
        : [];
    clickAt(map, 36.8, 10.18);
    expect(await screen.findByText("تونس")).toBeTruthy();
    expect(screen.getByText("TUN.001.001", { exact: false })).toBeTruthy();
    expect(screen.getByText(t("ar", "layerGovernorates"))).toBeTruthy();
  });

  it("DEM pack section downloads the national DEM pack", async () => {
    await renderReady();
    fireEvent.click(screen.getAllByText(t("ar", "layers"))[0]!);
    expect(await screen.findByText(t("ar", "g3DemPacks"))).toBeTruthy();
    const downloadBtns = await screen.findAllByText(t("ar", "download"));
    // 5 standard packs first, then DEM packs — first DEM is index 5.
    fireEvent.click(downloadBtns[5]!);
    await waitFor(() => expect(storeMocks.downloadOfflinePack).toHaveBeenCalled());
    expect(storeMocks.downloadOfflinePack).toHaveBeenCalledWith(
      expect.objectContaining({ id: "dem-tn-overview", layer: "dem" }),
      expect.anything(),
      expect.anything(),
    );
  });

  it("tile archive picker validates files and explains support honestly", async () => {
    await renderReady();
    fireEvent.click(screen.getAllByText(t("ar", "g3Places"))[0]!);
    const inputs = Array.from(document.querySelectorAll<HTMLInputElement>('input[type="file"]'));
    const tileInput = inputs.find((i) => (i.getAttribute("accept") ?? "").includes("pmtiles"));
    expect(tileInput).toBeTruthy();

    const bad = new File(["hello"], "archive.pmtiles", { type: "application/octet-stream" });
    fireEvent.change(tileInput!, { target: { files: [bad] } });
    await waitFor(() =>
      expect(screen.getByTestId("toast").textContent).toContain(t("ar", "g3TileArchiveInvalid")),
    );

    const good = new File(["PMTiles\x00\x00\x00"], "tn.pmtiles", {
      type: "application/octet-stream",
    });
    fireEvent.change(tileInput!, { target: { files: [good] } });
    await waitFor(() =>
      expect(screen.getByTestId("toast").textContent).toContain(
        t("ar", "g3TileArchiveUnsupported"),
      ),
    );
  });
});

describe("Geo3D rendered-source synchronization", () => {
  const shapeBase = {
    description: "",
    category: "general" as const,
    color: "#22d3ee",
    createdAt: 0,
    updatedAt: 0,
  };

  function preloadedData(): AppData {
    return {
      ...makeData(),
      geoFolders: [{ id: "gf-hidden", name: "Secret", hidden: true, createdAt: 0 }],
      bookmarks: [
        {
          id: "bm-visible",
          name: "Visible",
          lat: 36.8,
          lng: 10.18,
          zoom: 12,
          note: "",
          createdAt: 0,
        },
        {
          id: "bm-hidden",
          name: "Hidden",
          lat: 36.9,
          lng: 10.28,
          zoom: 12,
          note: "",
          createdAt: 0,
          hidden: true,
        },
        {
          id: "bm-folder-hidden",
          name: "In hidden folder",
          lat: 37.0,
          lng: 10.38,
          zoom: 12,
          note: "",
          createdAt: 0,
          folderId: "gf-hidden",
        },
      ],
      routes: [
        {
          ...shapeBase,
          id: "rt-solid",
          name: "Solid route",
          style: "solid" as const,
          points: [
            [36.8, 10.18],
            [36.9, 10.28],
          ] as Array<[number, number]>,
        },
        {
          ...shapeBase,
          id: "rt-bogus-style",
          name: "Bogus style route",
          style: "wavy" as never,
          points: [
            [36.7, 10.1],
            [36.75, 10.15],
          ] as Array<[number, number]>,
        },
        {
          ...shapeBase,
          id: "rt-hidden",
          name: "Hidden route",
          style: "dashed" as const,
          hidden: true,
          points: [
            [36.6, 10.0],
            [36.65, 10.05],
          ] as Array<[number, number]>,
        },
      ],
      polygons: [
        {
          ...shapeBase,
          id: "pg-visible",
          name: "Visible zone",
          points: [
            [36.8, 10.18],
            [36.8, 10.28],
            [36.9, 10.28],
          ] as Array<[number, number]>,
        },
      ],
      circles: [
        {
          ...shapeBase,
          id: "ci-visible",
          name: "Visible circle",
          center: [36.8, 10.18] as [number, number],
          radius: 1000,
        },
      ],
    };
  }

  it("renders preloaded bookmarks, routes, polygons and circles with [lng, lat] coordinates", async () => {
    storeMocks.loadAppData.mockResolvedValue(preloadedData());
    const map = await renderReady();

    await waitFor(() => expect(srcFeatures(map, "lines")).toHaveLength(2));
    const lines = srcFeatures(map, "lines");
    expect(lines.map((f) => f.properties["id"])).toEqual(["rt-solid", "rt-bogus-style"]);
    expect(lines[0]!.geometry.coordinates).toEqual([
      [10.18, 36.8],
      [10.28, 36.9],
    ]);
    expect(lines[0]!.properties["style"]).toBe("solid");
    // Unsupported stored style renders as solid; the stored record is untouched.
    expect(lines[1]!.properties["style"]).toBe("solid");
    expect(ctx.data.routes.find((r) => r.id === "rt-bogus-style")?.style).toBe("wavy");

    await waitFor(() => expect(srcFeatures(map, "zones")).toHaveLength(2));
    const zones = srcFeatures(map, "zones");
    expect(zones.map((f) => f.properties["kind"])).toEqual(["zone", "circle"]);
    expect(zones[0]!.geometry.coordinates).toEqual([
      [
        [10.18, 36.8],
        [10.28, 36.8],
        [10.28, 36.9],
        [10.18, 36.8],
      ],
    ]);

    // Only the visible bookmark gets a live DOM marker, at [lng, lat].
    await waitFor(() => expect(liveMarkers()).toHaveLength(1));
    expect(liveMarkers()[0]!.lngLat).toEqual([10.18, 36.8]);
  });

  it("keeps everything off the map when type visibility is disabled", async () => {
    storeMocks.loadAppData.mockResolvedValue({
      ...preloadedData(),
      geoSettings: {
        ...DEFAULT_GEO_SETTINGS,
        visibility: { ...DEFAULT_GEO_SETTINGS.visibility, markers: false, routes: false, polygons: false },
      },
    });
    const map = await renderReady();

    await waitFor(() => expect(map.sources["lines"]).toBeDefined());
    expect(srcFeatures(map, "lines")).toHaveLength(0);
    expect(srcFeatures(map, "zones")).toHaveLength(0);
    expect(liveMarkers()).toHaveLength(0);
  });

  it("creating each object type updates the rendered sources/markers without a remount", async () => {
    const map = await renderReady();

    // Marker
    fireEvent.click(screen.getByText(t("ar", "g3Marker")));
    clickAt(map, 36.8, 10.18);
    await waitFor(() => expect(liveMarkers()).toHaveLength(1));
    expect(liveMarkers()[0]!.lngLat).toEqual([10.18, 36.8]);

    // Route
    fireEvent.click(screen.getByText(t("ar", "g3Path")));
    clickAt(map, 36.8, 10.18);
    clickAt(map, 36.9, 10.28);
    await act(async () => {
      map.handlers["dblclick"]?.({ preventDefault: () => undefined } as never);
    });
    await waitFor(() => expect(srcFeatures(map, "lines")).toHaveLength(1));
    expect(srcFeatures(map, "lines")[0]!.geometry.coordinates).toEqual([
      [10.18, 36.8],
      [10.28, 36.9],
    ]);
    expect(srcFeatures(map, "lines")[0]!.properties["style"]).toBe("solid");

    // Zone (polygon)
    fireEvent.click(screen.getByText(t("ar", "g3Zone")));
    clickAt(map, 36.8, 10.18);
    clickAt(map, 36.8, 10.28);
    clickAt(map, 36.9, 10.28);
    await act(async () => {
      map.handlers["dblclick"]?.({ preventDefault: () => undefined } as never);
    });
    await waitFor(() =>
      expect(srcFeatures(map, "zones").some((f) => f.properties["kind"] === "zone")).toBe(true),
    );

    // Circle
    fireEvent.click(screen.getByText(t("ar", "g3Circle")));
    clickAt(map, 36.8, 10.18);
    clickAt(map, 36.81, 10.18);
    await waitFor(() =>
      expect(srcFeatures(map, "zones").some((f) => f.properties["kind"] === "circle")).toBe(true),
    );
  });

  it("does not sync on 'load' alone when the style document is not ready, then syncs via styledata", async () => {
    storeMocks.loadAppData.mockResolvedValue(preloadedData());
    const map = await renderReady({ fireLoad: true, docReady: false });

    // 'load' fired but sources are not registered yet: nothing synced.
    await act(async () => {
      await Promise.resolve();
    });
    expect(srcFeatures(map, "lines")).toHaveLength(0);
    expect(liveMarkers()).toHaveLength(0);

    map.docReady = true;
    await act(async () => {
      map.handlers["styledata"]?.({} as never);
    });
    await waitFor(() => expect(srcFeatures(map, "lines")).toHaveLength(2));
    await waitFor(() => expect(liveMarkers()).toHaveLength(1));
  });

  it("syncs via the bounded poll when no readiness event fires", async () => {
    storeMocks.loadAppData.mockResolvedValue(preloadedData());
    const map = await renderReady({ fireLoad: false, docReady: false });

    await act(async () => {
      await Promise.resolve();
    });
    expect(srcFeatures(map, "lines")).toHaveLength(0);

    // Style document/sources become ready with no event; the poll (500ms) confirms it.
    map.docReady = true;
    await waitFor(() => expect(srcFeatures(map, "lines")).toHaveLength(2), { timeout: 4000 });
    await waitFor(() => expect(liveMarkers()).toHaveLength(1));
  });

  it("builds the Tunisia border source without duplicating the closing point", async () => {
    const map = await renderReady();
    const style = (
      map as unknown as {
        opts: {
          style?: {
            sources?: Record<
              string,
              { data?: { geometry?: { coordinates?: Array<[number, number]> } } }
            >;
          };
        };
      }
    ).opts.style;
    const coords = style?.sources?.["tunisia"]?.data?.geometry?.coordinates;
    expect(coords).toBeDefined();
    // Source data is already closed (last == first); no extra appended point.
    expect(coords).toHaveLength(TUNISIA_BORDER_POLYGON.length);
    expect(coords![0]).toEqual([TUNISIA_BORDER_POLYGON[0]![1], TUNISIA_BORDER_POLYGON[0]![0]]);
  });

  it("removes readiness listeners and cleans up when the map is removed", async () => {
    const map = await renderReady();
    expect(map.handlers["load"]).toBeTypeOf("function");
    expect(map.handlers["styledata"]).toBeTypeOf("function");
    expect(map.handlers["idle"]).toBeTypeOf("function");

    act(() => {
      lastUnmount?.();
    });

    const offEvents = map.offCalls.map(([ev]) => ev);
    expect(offEvents).toEqual(expect.arrayContaining(["load", "styledata", "idle"]));
    expect(map.handlers["load"]).toBeUndefined();
    expect(map.handlers["styledata"]).toBeUndefined();
    expect(map.handlers["idle"]).toBeUndefined();
    expect(map.removed).toBe(true);
  });

  it("syncs when the style document/sources are ready even though raster/DEM tiles never settle", async () => {
    storeMocks.loadAppData.mockResolvedValue(preloadedData());
    // Tiles remain unsettled forever: isStyleLoaded()/loaded() stay false.
    const map = await renderReady({ fireLoad: true, docReady: true, tilesSettled: false });
    expect(map.isStyleLoaded()).toBe(false);
    expect(map.loaded()).toBe(false);

    await waitFor(() => expect(srcFeatures(map, "lines")).toHaveLength(2));
    expect(srcFeatures(map, "zones")).toHaveLength(2);
    await waitFor(() => expect(liveMarkers()).toHaveLength(1));
    expect(liveMarkers()[0]!.lngLat).toEqual([10.18, 36.8]);
  });

  it("latches readiness: repeated styledata/idle events do not recreate markers or re-sync sources", async () => {
    storeMocks.loadAppData.mockResolvedValue(preloadedData());
    const map = await renderReady();
    await waitFor(() => expect(srcFeatures(map, "lines")).toHaveLength(2));
    await waitFor(() => expect(liveMarkers()).toHaveLength(1));

    const markerBefore = liveMarkers()[0]!;
    const linesDataBefore = map.sources["lines"];
    const zonesDataBefore = map.sources["zones"];
    const linesCallsBefore = map.setDataCounts["lines"] ?? 0;
    const zonesCallsBefore = map.setDataCounts["zones"] ?? 0;
    const markerTotalBefore = mocks.state.markers.length;

    // Simulate tile-loading churn: tiles unsettle, then repeated readiness events.
    map.tilesSettled = false;
    await act(async () => {
      map.handlers["styledata"]?.({} as never);
      map.handlers["idle"]?.({} as never);
    });
    map.tilesSettled = true;
    await act(async () => {
      map.handlers["styledata"]?.({} as never);
      map.handlers["idle"]?.({} as never);
      map.handlers["load"]?.({} as never);
      map.handlers["styledata"]?.({} as never);
      map.handlers["idle"]?.({} as never);
    });

    // Same marker instance (not removed/recreated), same source payloads,
    // and no additional setData calls.
    expect(liveMarkers()).toHaveLength(1);
    expect(liveMarkers()[0]).toBe(markerBefore);
    expect(markerBefore.removed).toBe(false);
    expect(mocks.state.markers.length).toBe(markerTotalBefore);
    expect(map.sources["lines"]).toBe(linesDataBefore);
    expect(map.sources["zones"]).toBe(zonesDataBefore);
    expect(map.setDataCounts["lines"] ?? 0).toBe(linesCallsBefore);
    expect(map.setDataCounts["zones"] ?? 0).toBe(zonesCallsBefore);
  });

  it("clears the readiness poll on unmount while it is still pending", async () => {
    const map = await renderReady({ fireLoad: false, docReady: false });
    const clearSpy = vi.spyOn(window, "clearInterval");

    act(() => {
      lastUnmount?.();
    });

    expect(clearSpy).toHaveBeenCalled();
    expect(map.handlers["load"]).toBeUndefined();
    expect(map.handlers["styledata"]).toBeUndefined();
    expect(map.handlers["idle"]).toBeUndefined();
    clearSpy.mockRestore();
  });
});

describe("Geo3D drawing doubleClickZoom lifecycle", () => {
  it("route: disables double-click zoom while drawing and restores it on dblclick finish", async () => {
    const map = await renderReady();
    expect(map.doubleClickZoom.isEnabled()).toBe(true);

    fireEvent.click(screen.getByText(t("ar", "g3Path")));
    await waitFor(() => expect(map.doubleClickZoom.isEnabled()).toBe(false));
    expect(map.doubleClickZoom.disableCalls).toBe(1);

    clickAt(map, 36.8, 10.18);
    clickAt(map, 36.9, 10.28);
    await act(async () => {
      map.handlers["dblclick"]?.({ preventDefault: () => undefined } as never);
    });
    await waitFor(() => expect(ctx.data.routes).toHaveLength(1));
    await waitFor(() => expect(map.doubleClickZoom.isEnabled()).toBe(true));
    expect(map.doubleClickZoom.enableCalls).toBeGreaterThanOrEqual(1);
  });

  it("zone: disables while drawing and restores on cancel without saving", async () => {
    const map = await renderReady();
    fireEvent.click(screen.getByText(t("ar", "g3Zone")));
    await waitFor(() => expect(map.doubleClickZoom.isEnabled()).toBe(false));

    clickAt(map, 36.8, 10.18);
    fireEvent.click(screen.getByLabelText(t("ar", "cancel")));

    await waitFor(() => expect(map.doubleClickZoom.isEnabled()).toBe(true));
    expect(ctx.data.polygons).toHaveLength(0);
  });

  it("tool switch route→zone stays disabled (single disable); toggling off restores", async () => {
    const map = await renderReady();
    fireEvent.click(screen.getByText(t("ar", "g3Path")));
    await waitFor(() => expect(map.doubleClickZoom.disableCalls).toBe(1));

    fireEvent.click(screen.getByText(t("ar", "g3Zone")));
    await waitFor(() => expect(screen.getByTestId("geo3d-hud")).toBeTruthy());
    expect(map.doubleClickZoom.isEnabled()).toBe(false);
    expect(map.doubleClickZoom.disableCalls).toBe(1);

    fireEvent.click(screen.getByText(t("ar", "g3Zone"))); // toggle off
    await waitFor(() => expect(map.doubleClickZoom.isEnabled()).toBe(true));
  });

  it("measure tool also disables double-click zoom while active", async () => {
    const map = await renderReady();
    fireEvent.click(screen.getByText(t("ar", "g3Measure")));
    await waitFor(() => expect(map.doubleClickZoom.isEnabled()).toBe(false));
    fireEvent.click(screen.getByLabelText(t("ar", "cancel")));
    await waitFor(() => expect(map.doubleClickZoom.isEnabled()).toBe(true));
  });

  it("never enables double-click zoom that was already disabled before drawing", async () => {
    const map = await renderReady();
    map.doubleClickZoom.enabled = false; // previously disabled state

    fireEvent.click(screen.getByText(t("ar", "g3Path")));
    expect(map.doubleClickZoom.disableCalls).toBe(0);
    clickAt(map, 36.8, 10.18);
    clickAt(map, 36.9, 10.28);
    await act(async () => {
      map.handlers["dblclick"]?.({ preventDefault: () => undefined } as never);
    });
    await waitFor(() => expect(ctx.data.routes).toHaveLength(1));
    expect(map.doubleClickZoom.enableCalls).toBe(0);
    expect(map.doubleClickZoom.isEnabled()).toBe(false);
  });

  it("restores double-click zoom on unmount while drawing", async () => {
    const map = await renderReady();
    fireEvent.click(screen.getByText(t("ar", "g3Path")));
    await waitFor(() => expect(map.doubleClickZoom.isEnabled()).toBe(false));

    act(() => {
      lastUnmount?.();
    });
    expect(map.doubleClickZoom.isEnabled()).toBe(true);
    expect(map.doubleClickZoom.enableCalls).toBeGreaterThanOrEqual(1);
  });

  it("drawing HUD wraps on narrow screens (flex-wrap)", async () => {
    await renderReady();
    fireEvent.click(screen.getByText(t("ar", "g3Path")));
    const hud = await screen.findByTestId("geo3d-hud");
    expect(hud.parentElement?.classList.contains("flex-wrap")).toBe(true);
  });

  it("search overlay does not block map taps outside its controls", async () => {
    await renderReady();
    const input = screen.getByPlaceholderText(t("ar", "searchLocation"));
    const outer = input.closest(".max-w-sm");
    expect(outer?.classList.contains("pointer-events-none")).toBe(true);
    expect(input.parentElement?.classList.contains("pointer-events-auto")).toBe(true);
    // Search itself still works, and its results container re-enables pointer events.
    fireEvent.change(input, { target: { value: "Sousse" } });
    expect((await screen.findAllByText("سوسة", { exact: false })).length).toBeGreaterThan(0);
    const results = document.querySelector("div[class*='overflow-y-auto']");
    expect(results?.classList.contains("pointer-events-auto")).toBe(true);
  });
});

describe("Geo3D 3D buildings prototype (online vector source)", () => {
  interface StyleLike {
    sources?: Record<string, { type?: string; url?: string }>;
    layers?: Array<Record<string, unknown>>;
  }
  function styleOf(map: FakeMapInstance): StyleLike {
    return (map as unknown as { opts: { style?: StyleLike } }).opts.style ?? {};
  }
  function visibilityCallsFor(layerId: string): string[] {
    return mocks.state.layoutCalls
      .filter((c) => c[0] === layerId && c[1] === "visibility")
      .map((c) => String(c[2]));
  }

  it("registers the verified buildings source and a single fill-extrusion layer, OFF by default", async () => {
    const map = await renderReady();
    const style = styleOf(map);

    expect(style.sources?.["buildings"]).toMatchObject({
      type: "vector",
      url: "https://tiles.openfreemap.org/planet",
    });
    const layers = (style.layers ?? []).filter((l) => l["id"] === "buildings-3d");
    expect(layers).toHaveLength(1);
    expect(layers[0]).toMatchObject({
      type: "fill-extrusion",
      source: "buildings",
      "source-layer": "building",
      minzoom: 13,
    });
    expect((layers[0]!["layout"] as { visibility?: string }).visibility).toBe("none");

    // Paint: real per-building colour wins; otherwise a height-graded palette.
    const paint = layers[0]!["paint"] as Record<string, unknown>;
    const colorExpr = paint["fill-extrusion-color"] as unknown[];
    expect(colorExpr[0]).toBe("coalesce");
    expect(colorExpr[1]).toEqual(["get", "colour"]);
    const step = colorExpr[2] as unknown[];
    expect(step[0]).toBe("step");
    expect(step[1]).toEqual(["coalesce", ["get", "render_height"], 6]);
    expect(step.slice(2).filter((_, i) => i % 2 === 1)).toEqual([6, 12, 25, 50]);
    expect(step.slice(2).filter((_, i) => i % 2 === 0)).toHaveLength(5);
    // Zero/invalid heights are floored so buildings never collapse invisibly.
    expect(paint["fill-extrusion-height"]).toEqual([
      "max",
      ["coalesce", ["get", "render_height"], 6],
      3,
    ]);
    expect(paint["fill-extrusion-base"]).toEqual(["coalesce", ["get", "render_min_height"], 0]);
    expect(paint["fill-extrusion-vertical-gradient"]).toBe(true);

    // Default OFF state is applied to the map without any user toggle.
    await waitFor(() => expect(visibilityCallsFor("buildings-3d")).toContain("none"));
    expect(ctx.data.geoSettings.visibility.buildings).toBeUndefined();
  });

  it("toggle enables and disables the layer immediately, persisting the preference", async () => {
    const map = await renderReady();
    fireEvent.click(screen.getAllByText(t("ar", "layers"))[0]!);
    const toggle = await screen.findByText(t("ar", "layerBuildings3d"));
    expect(map.doubleClickZoom).toBeTruthy(); // sanity: unrelated handlers intact

    fireEvent.click(toggle);
    await waitFor(() => expect(ctx.data.geoSettings.visibility.buildings).toBe(true));
    await waitFor(() => expect(visibilityCallsFor("buildings-3d")).toContain("visible"));

    fireEvent.click(toggle);
    await waitFor(() => expect(ctx.data.geoSettings.visibility.buildings).toBe(false));
    await waitFor(() => {
      const calls = visibilityCallsFor("buildings-3d");
      expect(calls[calls.length - 1]).toBe("none");
    });
  });

  it("does not duplicate source/layer registration on remount; map still initializes if tiles never arrive", async () => {
    const first = await renderReady();
    const style1 = styleOf(first);
    expect((style1.layers ?? []).filter((l) => l["id"] === "buildings-3d")).toHaveLength(1);
    act(() => lastUnmount?.());

    const second = await renderReady();
    const style2 = styleOf(second);
    expect(Object.keys(style2.sources ?? {}).filter((k) => k === "buildings")).toHaveLength(1);
    expect((style2.layers ?? []).filter((l) => l["id"] === "buildings-3d")).toHaveLength(1);
    // Map initialized and ready despite the mock vector source never
    // delivering tiles (no setData/tiles are required for creation).
    expect(second.sources["buildings"]).toBeUndefined();
  });

  it("preference saved ON in settings shows the layer on load", async () => {
    storeMocks.loadAppData.mockResolvedValue({
      ...makeData(),
      geoSettings: {
        ...DEFAULT_GEO_SETTINGS,
        visibility: { ...DEFAULT_GEO_SETTINGS.visibility, buildings: true },
      },
    });
    await renderReady();
    await waitFor(() => expect(visibilityCallsFor("buildings-3d")).toContain("visible"));
  });
});

describe("Geo3D initial camera, tilt zoom and DEM offline hint", () => {
  function setOnLine(value: boolean) {
    Object.defineProperty(window.navigator, "onLine", { value, configurable: true });
  }

  it("starts tilted at zoom 8.5 over Tunisia when no camera is saved", async () => {
    const map = await renderReady();
    expect(map.opts.zoom).toBe(8.5);
    expect(map.opts.pitch).toBe(50);
    expect(map.opts.center).toEqual([9.56, 33.89]);
    // Online by default in jsdom: no DEM hint.
    expect(screen.queryByTestId("geo3d-dem-offline-hint")).toBeNull();
  });

  it("restores a saved camera exactly (terrain defaults not applied)", async () => {
    storeMocks.loadAppData.mockResolvedValue({
      ...makeData(),
      geoSettings: {
        ...DEFAULT_GEO_SETTINGS,
        camera: { center: [10.5, 36.8], zoom: 6, pitch: 0, bearing: 15 },
      },
    });
    const map = await renderReady();
    expect(map.opts.zoom).toBe(6);
    expect(map.opts.pitch).toBe(0);
    expect(map.opts.center).toEqual([10.5, 36.8]);
  });

  it("Tilt raises zoom to 9 when below it, and restores pitch 0 without touching zoom", async () => {
    const map = await renderReady(); // starts at zoom 8.5, pitch 50 (unsaved default)
    fireEvent.click(screen.getAllByText(t("ar", "layers"))[0]!);
    fireEvent.click(screen.getAllByText(t("ar", "g3Tilt"))[0]!);
    const on = map.easeToCalls[map.easeToCalls.length - 1] as { pitch?: number; zoom?: number };
    expect(on.pitch).toBe(65);
    expect(on.zoom).toBe(9);

    fireEvent.click(screen.getAllByText(t("ar", "g3Tilt"))[0]!);
    const off = map.easeToCalls[map.easeToCalls.length - 1] as { pitch?: number; zoom?: number };
    expect(off.pitch).toBe(0);
    expect(off.zoom).toBeUndefined();
  });

  it("Tilt does not lower an already-closer zoom", async () => {
    storeMocks.loadAppData.mockResolvedValue({
      ...makeData(),
      geoSettings: {
        ...DEFAULT_GEO_SETTINGS,
        camera: { center: [10.5, 36.8], zoom: 12, pitch: 0, bearing: 0 },
      },
    });
    const map = await renderReady();
    fireEvent.click(screen.getAllByText(t("ar", "layers"))[0]!);
    fireEvent.click(screen.getAllByText(t("ar", "g3Tilt"))[0]!);
    const on = map.easeToCalls[map.easeToCalls.length - 1] as { pitch?: number; zoom?: number };
    expect(on.pitch).toBe(65);
    expect(on.zoom).toBeUndefined();
  });

  it("shows the DEM offline hint when offline with no DEM data, and hides it once a DEM pack exists", async () => {
    setOnLine(false);
    try {
      const first = await renderReady();
      await waitFor(() => expect(screen.getByTestId("geo3d-dem-offline-hint")).toBeTruthy());
      expect(first).toBeTruthy();
      act(() => lastUnmount?.());

      storeMocks.getOfflineStorageStats.mockResolvedValue({
        totalTiles: 42,
        totalBytes: 2048,
        runtime: { tiles: 0, bytes: 0 },
        layers: { dem: { tiles: 42, bytes: 2048 } },
        packs: [
          {
            packId: "dem-tn-overview",
            layer: "dem",
            tileCount: 42,
            sizeBytes: 2048,
            downloadedAt: 0,
            minZoom: 6,
            maxZoom: 9,
          },
        ],
      });
      await renderReady();
      await act(async () => {
        await Promise.resolve();
      });
      expect(screen.queryByTestId("geo3d-dem-offline-hint")).toBeNull();
    } finally {
      setOnLine(true);
    }
  });
});

describe("Geo3D Phase B: legacy camera migration and DEM diagnostics", () => {
  const camBase = { center: [9.56, 33.89] as [number, number] };

  it("migrates a legacy flat camera (pitch 0, zoom 4.6) once and persists it", async () => {
    storeMocks.loadAppData.mockResolvedValue({
      ...makeData(),
      geoSettings: {
        ...DEFAULT_GEO_SETTINGS,
        camera: { ...camBase, zoom: 4.6, pitch: 0, bearing: 0 },
      },
    });
    const map = await renderReady();
    expect(map.opts.pitch).toBe(50);
    expect(map.opts.zoom).toBe(8.5);
    await waitFor(() =>
      expect(ctx.data.geoSettings.camera).toMatchObject({ zoom: 8.5, pitch: 50 }),
    );
    expect(ctx.data.geoSettings.camera?.center).toEqual([9.56, 33.89]);

    // Remount: migrated camera is restored as-is, no second migration.
    act(() => lastUnmount?.());
    storeMocks.loadAppData.mockResolvedValue(ctx.data);
    const map2 = await renderReady();
    expect(map2.opts.pitch).toBe(50);
    expect(map2.opts.zoom).toBe(8.5);
    expect(ctx.data.geoSettings.camera).toMatchObject({ zoom: 8.5, pitch: 50 });
  });

  it("leaves a custom tilted camera (pitch 65, zoom 12) untouched", async () => {
    storeMocks.loadAppData.mockResolvedValue({
      ...makeData(),
      geoSettings: {
        ...DEFAULT_GEO_SETTINGS,
        camera: { ...camBase, zoom: 12, pitch: 65, bearing: 30 },
      },
    });
    const map = await renderReady();
    expect(map.opts.pitch).toBe(65);
    expect(map.opts.zoom).toBe(12);
    expect(map.opts.bearing).toBe(30);
  });

  it("leaves a flat but zoomed-in saved camera (pitch 0, zoom 12) untouched", async () => {
    storeMocks.loadAppData.mockResolvedValue({
      ...makeData(),
      geoSettings: {
        ...DEFAULT_GEO_SETTINGS,
        camera: { ...camBase, zoom: 12, pitch: 0, bearing: 0 },
      },
    });
    const map = await renderReady();
    expect(map.opts.pitch).toBe(0);
    expect(map.opts.zoom).toBe(12);
  });

  const demError = (map: FakeMapInstance) =>
    act(() => {
      map.handlers["error"]?.({ sourceId: "dem", error: new Error("dem tile failed") } as never);
    });
  const demOk = (map: FakeMapInstance) =>
    act(() => {
      map.handlers["data"]?.({
        sourceId: "dem",
        dataType: "source",
        sourceDataType: "content",
      } as never);
    });

  it("shows the DEM failure hint only after repeated DEM errors, and clears it on DEM success", async () => {
    const map = await renderReady();
    const otherError = () =>
      act(() => {
        map.handlers["error"]?.({ sourceId: "lines", error: new Error("lines failed") } as never);
      });

    // Other-layer errors are never classified as DEM failures.
    otherError();
    otherError();
    otherError();
    expect(screen.queryByTestId("geo3d-dem-error-hint")).toBeNull();

    // Two DEM failures: below threshold, still no hint.
    demError(map);
    demError(map);
    expect(screen.queryByTestId("geo3d-dem-error-hint")).toBeNull();

    // Third consecutive DEM failure surfaces the hint.
    demError(map);
    expect(await screen.findByTestId("geo3d-dem-error-hint")).toBeTruthy();

    // One success only decays the streak (3→2): the hint clears, but a
    // single further failure brings it straight back — successes from other
    // (e.g. cached) tiles must not mask tiles that are still failing.
    demOk(map);
    await waitFor(() => expect(screen.queryByTestId("geo3d-dem-error-hint")).toBeNull());
    demError(map);
    expect(await screen.findByTestId("geo3d-dem-error-hint")).toBeTruthy();

    // Sustained DEM success drains the streak fully; a transient pair of
    // failures afterwards stays below the threshold (no false alert).
    demOk(map);
    demOk(map);
    demOk(map);
    demOk(map);
    await waitFor(() => expect(screen.queryByTestId("geo3d-dem-error-hint")).toBeNull());
    demError(map);
    demError(map);
    expect(screen.queryByTestId("geo3d-dem-error-hint")).toBeNull();
  });

  it("does not duplicate DEM listeners after map recreation", async () => {
    const first = await renderReady();
    act(() => lastUnmount?.());
    storeMocks.loadAppData.mockResolvedValue(makeData());

    const second = await renderReady();
    // Old map's handlers were removed in cleanup.
    expect(first.handlers["error"]).toBeUndefined();
    expect(first.handlers["data"]).toBeUndefined();

    demError(second);
    demError(second);
    expect(screen.queryByTestId("geo3d-dem-error-hint")).toBeNull();
    demError(second);
    expect(await screen.findByTestId("geo3d-dem-error-hint")).toBeTruthy();
  });

  it("surfaces WebGL context loss and removes its listener on unmount", async () => {
    const map = await renderReady();
    const canvas = map.getCanvasContainer().querySelector("canvas")!;
    const removeSpy = vi.spyOn(canvas, "removeEventListener");

    act(() => {
      canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
    });
    expect(await screen.findByTestId("geo3d-webgl-lost-hint")).toBeTruthy();

    act(() => {
      lastUnmount?.();
    });
    expect(removeSpy).toHaveBeenCalledWith("webglcontextlost", expect.any(Function));
    removeSpy.mockRestore();
    // Dispatching after unmount is harmless (listener removed).
    act(() => {
      canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
    });
  });
});

describe("Geo3D timeline filtering", () => {
  it("renders DOM markers only for bookmarks inside the selected month", async () => {
    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:photo-3d");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    storeMocks.loadAppData.mockResolvedValue({
      ...makeData(),
      bookmarks: [
        {
          id: "bm_dec",
          name: "DecMarker",
          lat: 36.8,
          lng: 10.18,
          zoom: 12,
          note: "",
          createdAt: 0,
          updatedAt: 0,
          eventDate: "2026-12-20",
        },
        {
          id: "bm_nov",
          name: "NovMarker",
          lat: 36.81,
          lng: 10.19,
          zoom: 12,
          note: "",
          createdAt: 0,
          updatedAt: 0,
          eventDate: "2026-11-05",
        },
        {
          id: "bm_none",
          name: "UndatedMarker",
          lat: 36.82,
          lng: 10.2,
          zoom: 12,
          note: "",
          createdAt: 0,
          updatedAt: 0,
        },
      ],
      geoSettings: {
        ...makeData().geoSettings,
        timeline: { enabled: true, year: 2026, month: 12 },
      },
    });
    await renderReady();
    await waitFor(() => {
      const titles = mocks.state.markers
        .map((m) => (m.element as HTMLElement | undefined)?.title ?? "")
        .filter(Boolean);
      expect(titles).toContain("DecMarker");
      expect(titles).not.toContain("NovMarker");
      // Undated markers stay visible by default (showUndated on).
      expect(titles).toContain("UndatedMarker");
    });
    createObjectURL.mockRestore();
  });
});

describe("Geo3D heatmap layer", () => {
  it("adds the native heatmap layer hidden by default and feeds it timeline-filtered points when enabled", async () => {
    const bm = (id: string, lat: number, eventDate?: string) => ({
      id,
      name: id,
      lat,
      lng: 10.18,
      zoom: 12,
      note: "",
      createdAt: 0,
      updatedAt: 0,
      ...(eventDate ? { eventDate } : {}),
    });

    // Default (heatmap flag absent): layer exists but stays invisible.
    storeMocks.loadAppData.mockResolvedValue({
      ...makeData(),
      bookmarks: [bm("bm_dec", 36.8, "2026-12-20")],
    });
    const map1 = await renderReady();
    const style1 = (map1 as unknown as { opts: { style: { layers: Array<{ id: string; type: string }> } } }).opts.style;
    expect(style1.layers.some((l) => l.id === "heatmap" && l.type === "heatmap")).toBe(true);
    expect(
      mocks.state.layoutCalls.some(
        (c) => c[0] === "heatmap" && c[1] === "visibility" && c[2] === "none",
      ),
    ).toBe(true);
    act(() => {
      lastUnmount?.();
    });

    // Enabled + timeline Dec 2026: only the December point feeds the source.
    storeMocks.loadAppData.mockResolvedValue({
      ...makeData(),
      bookmarks: [bm("bm_dec", 36.8, "2026-12-20"), bm("bm_nov", 36.81, "2026-11-05"), bm("bm_none", 36.82)],
      geoSettings: {
        ...makeData().geoSettings,
        visibility: { ...makeData().geoSettings.visibility, heatmap: true },
        timeline: { enabled: true, year: 2026, month: 12 },
      },
    });
    const map2 = await renderReady();
    await waitFor(() =>
      expect(
        mocks.state.layoutCalls.some(
          (c) => c[0] === "heatmap" && c[1] === "visibility" && c[2] === "visible",
        ),
      ).toBe(true),
    );
    const heatData = map2.sources["heatpts"] as { features: unknown[] } | undefined;
    // December + undated (showUndated defaults ON); November is filtered out.
    expect(heatData?.features).toHaveLength(2);
  });
});

describe("Geo3D marker customization", () => {
  it("renders the photo inside the DOM marker at the configured size", async () => {
    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:photo-3d");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    storeMocks.loadAppData.mockResolvedValue({
      ...makeData(),
      bookmarks: [
        {
          id: "bm_photo3d",
          name: "Photo3D",
          lat: 36.8,
          lng: 10.18,
          zoom: 12,
          note: "",
          createdAt: 0,
          updatedAt: 0,
          iconSize: 44,
          photoId: "f_photo3d",
        },
      ],
    });
    await renderReady();
    await waitFor(() => {
      const htmls = mocks.state.markers.map((m) =>
        String((m.element as HTMLElement | undefined)?.innerHTML ?? ""),
      );
      expect(htmls.some((h) => h.includes("<img") && h.includes("blob:photo-3d"))).toBe(true);
      expect(htmls.some((h) => h.includes("width:44px"))).toBe(true);
    });
    createObjectURL.mockRestore();
  });

  it("changing category preserves icon/color/size; size slider commits on release", async () => {
    storeMocks.loadAppData.mockResolvedValue({
      ...makeData(),
      bookmarks: [
        {
          id: "bm_custom",
          name: "Custom3D",
          lat: 36.8,
          lng: 10.18,
          zoom: 12,
          note: "",
          createdAt: 0,
          updatedAt: 0,
          category: "general",
          icon: "eye",
          color: "#ef4444",
          iconSize: 40,
        },
      ],
    });
    await renderReady();

    fireEvent.click(screen.getAllByText(t("ar", "g3Places"))[0]!);
    fireEvent.click(await screen.findByText("Custom3D"));

    // Inspector category change keeps the custom symbol intact.
    fireEvent.click(await screen.findByLabelText(t("ar", "geoCategory")));
    fireEvent.click(await screen.findByRole("option", { name: t("ar", "cat_hq") }));
    await waitFor(() =>
      expect(ctx.data.bookmarks.find((b) => b.id === "bm_custom")).toMatchObject({
        category: "hq",
        icon: "eye",
        color: "#ef4444",
        iconSize: 40,
      }),
    );

    // Size slider commits on pointer release, not per tick.
    const slider = screen.getByLabelText(t("ar", "markerSize"));
    fireEvent.change(slider, { target: { value: "60" } });
    fireEvent.pointerUp(slider);
    await waitFor(() =>
      expect(ctx.data.bookmarks.find((b) => b.id === "bm_custom")?.iconSize).toBe(60),
    );
  });
});
