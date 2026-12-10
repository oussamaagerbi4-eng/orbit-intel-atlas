import { act, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppProvider, useApp } from "@/context/AppContext";
import { DEFAULT_GEO_SETTINGS, type AppData } from "@/lib/dataStore";
import { Geo3DPage } from "@/screens/Geo3DScreen";

// Dedicated RTL-plugin suite: this file gets a fresh module registry, so the
// one-time registration guard in offlineProtocol starts unset here. Test
// order matters and is intentional:
//   1. already-loaded status -> setter skipped, guard NOT consumed
//   2. first real registration (async rejection) -> args/order/map-created
//   3. remount -> still exactly one registration attempt

const mocks = vi.hoisted(() => {
  class FakeMarker {
    element: unknown;
    lngLat: [number, number] | null = null;
    removed = false;
    constructor(opts?: { element?: unknown }) {
      this.element = opts?.element;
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
    handlers: Record<string, (e: never) => void> = {};
    removed = false;
    constructor() {
      state.events.push("map:create");
      state.instances.push(this);
    }
    on(ev: string, cb: (e: never) => void) {
      this.handlers[ev] = cb;
      return this;
    }
    off() {
      return this;
    }
    getCanvasContainer() {
      return document.createElement("div");
    }
    addControl() {}
    queryTerrainElevation() {
      return 120;
    }
    getSource() {
      return {
        setData: () => undefined,
      };
    }
    isStyleLoaded() {
      return true;
    }
    loaded() {
      return true;
    }
    getZoom() {
      return 10;
    }
    getCenter() {
      return { lng: 10, lat: 36 };
    }
    getPitch() {
      return 0;
    }
    getBearing() {
      return 0;
    }
    setLayoutProperty() {}
    setTerrain() {}
    setProjection() {}
    easeTo() {}
    fitBounds() {}
    flyTo() {}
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
    events: [] as string[],
    rtlCalls: [] as Array<{ url: string; lazy: boolean }>,
    pluginStatus: "unavailable",
    pluginFail: null as "reject" | "throw" | null,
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
      addProtocol: () => undefined,
      setRTLTextPlugin(url: string, lazy: boolean) {
        state.events.push("rtl:set");
        state.rtlCalls.push({ url, lazy });
        if (state.pluginFail === "reject") return Promise.reject(new Error("plugin load failed"));
        if (state.pluginFail === "throw") throw new Error("sync plugin failure");
        state.pluginStatus = "deferred";
        return Promise.resolve();
      },
      getRTLTextPluginStatus() {
        return state.pluginStatus;
      },
    },
  };
});

vi.mock("maplibre-gl", () => ({ default: mocks.maplibre }));

const storeMocks = vi.hoisted(() => ({
  loadAppData: vi.fn(),
  saveAppData: vi.fn(),
  listStoredFiles: vi.fn(),
  saveStoredFiles: vi.fn(),
  downloadOfflinePack: vi.fn(),
  getOfflineTileStats: vi.fn(),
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
  };
});

vi.mock("@/lib/fileService", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/fileService")>();
  return {
    ...actual,
    listStoredFiles: storeMocks.listStoredFiles,
    saveStoredFiles: storeMocks.saveStoredFiles,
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

let readyFlag = false;
function Probe() {
  const ctx = useApp();
  readyFlag = ctx.ready;
  return null;
}

async function renderGeo3D() {
  const utils = render(
    <AppProvider>
      <Probe />
      <Geo3DPage />
    </AppProvider>,
  );
  await waitFor(() => expect(readyFlag).toBe(true));
  await waitFor(() => expect(mocks.state.instances.length).toBeGreaterThan(0));
  return utils;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.state.instances.length = 0;
  mocks.state.events.length = 0;
  // rtlCalls intentionally NOT cleared: it is cumulative across this file so
  // the remount test can prove exactly one registration attempt in total.
  mocks.state.pluginStatus = "unavailable";
  mocks.state.pluginFail = null;
  storeMocks.loadAppData.mockResolvedValue(makeData());
  storeMocks.saveAppData.mockResolvedValue(undefined);
  storeMocks.listStoredFiles.mockResolvedValue([]);
  storeMocks.saveStoredFiles.mockResolvedValue(undefined);
  storeMocks.downloadOfflinePack.mockResolvedValue({
    ok: true,
    saved: 1,
    failed: 0,
    bytes: 42,
    aborted: false,
  });
  storeMocks.getOfflineTileStats.mockResolvedValue({ totalTiles: 0, totalBytes: 0, packs: [] });
});

describe("Geo3D RTL text plugin registration", () => {
  it("skips registration when a plugin is already loaded, and still creates the map", async () => {
    mocks.state.pluginStatus = "loaded";
    const utils = await renderGeo3D();
    expect(mocks.state.rtlCalls).toHaveLength(0);
    expect(mocks.state.instances).toHaveLength(1);
    utils.unmount();
  });

  it("registers once with the local bundled plugin URL and lazy=true, before map creation, even when loading rejects", async () => {
    mocks.state.pluginFail = "reject";
    const utils = await renderGeo3D();

    expect(mocks.state.rtlCalls).toHaveLength(1);
    const call = mocks.state.rtlCalls[0]!;
    expect(call.lazy).toBe(true);
    expect(call.url).toContain("mapbox-gl-rtl-text");
    expect(call.url.startsWith("http")).toBe(false); // local asset, never a CDN
    // Registration happened before the Map was constructed.
    expect(mocks.state.events.indexOf("rtl:set")).toBeLessThan(
      mocks.state.events.indexOf("map:create"),
    );
    // Rejection was swallowed: the map was still created.
    expect(mocks.state.instances).toHaveLength(1);
    await act(async () => {
      await Promise.resolve();
    });
    utils.unmount();
  });

  it("does not re-register after unmount and remount (map recreation)", async () => {
    const first = await renderGeo3D();
    first.unmount();

    await renderGeo3D();

    expect(mocks.state.rtlCalls).toHaveLength(1);
    expect(mocks.state.instances.length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByTestId("geo3d-map")).toBeTruthy();
  });
});
