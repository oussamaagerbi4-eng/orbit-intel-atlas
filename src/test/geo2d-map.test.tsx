import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { AppProvider, useApp } from "@/context/AppContext";
import { DEFAULT_GEO_SETTINGS, type AppData } from "@/lib/dataStore";
import { haversineDistance } from "@/lib/geo";
import { parseKmlText } from "@/lib/kml";
import { t } from "@/lib/i18n";
import { GeoPage } from "@/screens/GeoScreen";

// ---------------------------------------------------------------------------
// Fake Leaflet: records every layer instance and which group it live- belongs
// to, so tests can assert what Geo2D actually renders (centre/radius/options)
// without a real map. Group.clearLayers() empties the live set, mirroring
// Leaflet's re-render effects in GeoScreen.
// ---------------------------------------------------------------------------
interface FakeLayerOpts {
  color?: string;
  weight?: number;
  fillOpacity?: number;
  radius?: number;
  draggable?: boolean;
  [k: string]: unknown;
}

const mocks = vi.hoisted(() => {
  class FakeLayerGroup {
    layers: unknown[] = [];
    addTo(map: { groups: FakeLayerGroup[] }) {
      map.groups.push(this);
      state.groups.push(this);
      return this;
    }
    clearLayers() {
      this.layers.length = 0;
    }
    addLayer(l: unknown) {
      this.layers.push(l);
    }
  }
  class FakePath {
    latlng: unknown;
    options: FakeLayerOpts;
    group: FakeLayerGroup | null = null;
    tooltip: string | null = null;
    constructor(latlng: unknown, options?: FakeLayerOpts) {
      this.latlng = latlng;
      this.options = options ?? {};
    }
    bindTooltip(text: string) {
      this.tooltip = text;
      return this;
    }
    on() {
      return this;
    }
    addTo(target: FakeLayerGroup) {
      this.group = target;
      if (target && Array.isArray(target.layers)) target.layers.push(this);
      return this;
    }
  }
  class FakeCircle extends FakePath {
    constructor(latlng: unknown, options?: FakeLayerOpts) {
      super(latlng, options);
      state.circles.push(this);
    }
  }
  class FakeCircleMarker extends FakePath {
    constructor(latlng: unknown, options?: FakeLayerOpts) {
      super(latlng, options);
      state.circleMarkers.push(this);
    }
  }
  class FakePolyline extends FakePath {
    points: unknown;
    constructor(points: unknown, options?: FakeLayerOpts) {
      super(points, options);
      this.points = points;
      state.polylines.push(this);
    }
    setLatLngs() {}
  }
  class FakePolygon extends FakePath {
    constructor(points: unknown, options?: FakeLayerOpts) {
      super(points, options);
      state.polygons.push(this);
    }
  }
  class FakeMarker extends FakePath {
    constructor(latlng: unknown, options?: FakeLayerOpts) {
      super(latlng, options);
      state.markers.push(this);
    }
    setLatLng() {
      return this;
    }
    getLatLng() {
      return { lat: 0, lng: 0 };
    }
    getElement() {
      return document.createElement("div");
    }
    openPopup() {}
  }
  class FakeTileLayer {
    url: string;
    options: FakeLayerOpts;
    handlers: Record<string, () => void> = {};
    constructor(url: string, options?: FakeLayerOpts) {
      this.url = url;
      this.options = options ?? {};
      state.tileLayers.push(this);
    }
    on(ev: string, cb: () => void) {
      this.handlers[ev] = cb;
      return this;
    }
    addTo(map: { layers: unknown[] }) {
      map.layers.push(this);
      return this;
    }
    bringToBack() {
      return this;
    }
  }
  class FakeMap {
    handlers: Record<string, unknown> = {};
    groups: FakeLayerGroup[] = [];
    layers: unknown[] = [];
    attributionControl = { setPosition: () => {} };
    constructor(public el: unknown, public opts: unknown) {
      state.maps.push(this);
    }
    fitBounds() {}
    flyTo() {}
    invalidateSize() {}
    getZoom() {
      return 8;
    }
    getCenter() {
      return { lat: 36.8, lng: 10.18 };
    }
    on(ev: string, cb: unknown) {
      this.handlers[ev] = cb;
    }
    off() {}
    latLngToContainerPoint() {
      return { x: 50, y: 50 };
    }
    removeLayer() {}
    remove() {}
  }
  const state = {
    maps: [] as FakeMap[],
    groups: [] as FakeLayerGroup[],
    circles: [] as FakeCircle[],
    markers: [] as FakeMarker[],
    polylines: [] as FakePolyline[],
    polygons: [] as FakePolygon[],
    circleMarkers: [] as FakeCircleMarker[],
    tileLayers: [] as FakeTileLayer[],
  };
  const leaflet = {
    map: (el: unknown, opts?: unknown) => new FakeMap(el, opts),
    layerGroup: () => new FakeLayerGroup(),
    tileLayer: (url: string, opts?: FakeLayerOpts) => new FakeTileLayer(url, opts),
    marker: (latlng: unknown, opts?: FakeLayerOpts) => new FakeMarker(latlng, opts),
    polyline: (points: unknown, opts?: FakeLayerOpts) => new FakePolyline(points, opts),
    polygon: (points: unknown, opts?: FakeLayerOpts) => new FakePolygon(points, opts),
    circle: (latlng: unknown, opts?: FakeLayerOpts) => new FakeCircle(latlng, opts),
    circleMarker: (latlng: unknown, opts?: FakeLayerOpts) => new FakeCircleMarker(latlng, opts),
    divIcon: (opts: unknown) => ({ options: opts }),
    imageOverlay: () => new FakePath(undefined, {}),
    latLngBounds: (a: unknown, b: unknown) => ({ a, b }),
    control: {
      zoom: () => ({
        addTo: () => ({ setPosition: () => {} }),
      }),
      scale: () => ({ addTo: () => ({}) }),
    },
    TileLayer: Object.assign(FakeTileLayer, {
      extend: (_props: unknown) =>
        class extends FakeTileLayer {},
    }),
  };
  return { state, leaflet, FakeLayerGroup };
});

vi.mock("leaflet", () => ({ default: mocks.leaflet }));

const storeMocks = vi.hoisted(() => ({
  loadAppData: vi.fn(),
  saveAppData: vi.fn(),
  listStoredFiles: vi.fn(),
  saveStoredFiles: vi.fn(),
  retrieveFileBlob: vi.fn(),
  storeMarkerPhoto: vi.fn(),
  cleanupUnusedOwnedFiles: vi.fn(),
}));

vi.mock("@/lib/dataStore", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/dataStore")>();
  return { ...actual, loadAppData: storeMocks.loadAppData, saveAppData: storeMocks.saveAppData };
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

vi.mock("@/lib/markerPhotos", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/markerPhotos")>();
  return {
    ...actual,
    storeMarkerPhoto: storeMocks.storeMarkerPhoto,
    cleanupUnusedOwnedFiles: storeMocks.cleanupUnusedOwnedFiles,
  };
});

function makeData(overrides: Partial<AppData> = {}): AppData {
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
    ...overrides,
  };
}

const circleFixture = {
  id: "ci_1",
  name: "Camp Alpha",
  description: "Patrol area",
  category: "general" as const,
  color: "#f59e0b",
  center: [36.8, 10.18] as [number, number],
  radius: 1500,
  createdAt: 1,
  updatedAt: 1,
};

function live<T extends { group: { layers: unknown[] } | null }>(arr: T[]): T[] {
  return arr.filter((x) => x.group?.layers.includes(x));
}
const liveCircles = () => live(mocks.state.circles);
const liveMarkers = () => live(mocks.state.markers);
const livePolylines = () => live(mocks.state.polylines);
const livePolygons = () => live(mocks.state.polygons);

let ctx!: ReturnType<typeof useApp>;
function Probe() {
  ctx = useApp();
  return <span data-testid="ready">{String(ctx.ready)}</span>;
}

let lastUnmount: (() => void) | null = null;
async function renderReady(data: AppData) {
  storeMocks.loadAppData.mockResolvedValue(data);
  const utils = render(
    <AppProvider>
      <Probe />
      <GeoPage />
    </AppProvider>,
  );
  lastUnmount = utils.unmount;
  await waitFor(() => expect(screen.getByTestId("ready")).toHaveTextContent("true"));
  await waitFor(() => expect(mocks.state.maps.length).toBeGreaterThan(0));
  return utils;
}

beforeAll(() => {
  // jsdom reports 0x0 boxes; GeoScreen only boots its map at >=10px.
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 800 });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 600 });
  class FakeResizeObserver {
    observe() {}
    disconnect() {}
    unobserve() {}
  }
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.state.maps.length = 0;
  mocks.state.groups.length = 0;
  mocks.state.circles.length = 0;
  mocks.state.markers.length = 0;
  mocks.state.polylines.length = 0;
  mocks.state.polygons.length = 0;
  mocks.state.circleMarkers.length = 0;
  mocks.state.tileLayers.length = 0;
  storeMocks.loadAppData.mockResolvedValue(makeData());
  storeMocks.saveAppData.mockResolvedValue(undefined);
  storeMocks.listStoredFiles.mockResolvedValue([]);
  storeMocks.saveStoredFiles.mockResolvedValue(undefined);
  storeMocks.retrieveFileBlob.mockResolvedValue(new Blob(["fake-jpeg"], { type: "image/jpeg" }));
  storeMocks.storeMarkerPhoto.mockResolvedValue({ ok: true, photoId: "f_picked" });
  storeMocks.cleanupUnusedOwnedFiles.mockResolvedValue(undefined);
});

describe("Geo2D circle rendering", () => {
  it("renders a saved circle at the correct centre and radius", async () => {
    await renderReady(makeData({ circles: [circleFixture] }));
    await waitFor(() => expect(liveCircles()).toHaveLength(1));
    const c = liveCircles()[0]!;
    expect(c.latlng).toEqual([36.8, 10.18]);
    expect(c.options.radius).toBe(1500);
    expect(c.options.color).toBe("#f59e0b");
    expect(c.tooltip).toContain("Camp Alpha");
    // The map report button is present in the tools bar.
    expect(screen.getByRole("button", { name: new RegExp(t("ar", "mapReport")) })).toBeTruthy();
  });

  it("circle remains visible after navigation away and back (data reload)", async () => {
    const data = makeData({ circles: [circleFixture] });
    await renderReady(data);
    await waitFor(() => expect(liveCircles()).toHaveLength(1));

    act(() => lastUnmount?.());
    mocks.state.maps.length = 0;
    mocks.state.circles.length = 0;
    mocks.state.groups.length = 0;

    await renderReady(data);
    await waitFor(() => expect(liveCircles()).toHaveLength(1));
    expect(liveCircles()[0]!.latlng).toEqual([36.8, 10.18]);
    expect(liveCircles()[0]!.options.radius).toBe(1500);
  });

  it("hidden circles are not rendered", async () => {
    await renderReady(makeData({ circles: [{ ...circleFixture, hidden: true }] }));
    await waitFor(() => expect(mocks.state.maps.length).toBeGreaterThan(0));
    // Effects run after mapReady; give the render a tick, then assert absence.
    await act(async () => {
      await Promise.resolve();
    });
    expect(liveCircles()).toHaveLength(0);
  });
});

describe("Geo2D visibility and folders", () => {
  const folder = { id: "gf_hidden", name: "Hidden folder", hidden: true, createdAt: 1 };
  const bookmark = {
    id: "bm_1", name: "Hidden bookmark", lat: 36.8, lng: 10.18, zoom: 12, note: "",
    createdAt: 1, updatedAt: 1, folderId: "gf_hidden",
  };
  const route = {
    id: "rt_1", name: "Hidden route", description: "", category: "general" as const,
    color: "#22d3ee", style: "solid" as const,
    points: [[36.8, 10.1], [36.9, 10.2]] as Array<[number, number]>,
    createdAt: 1, updatedAt: 1, folderId: "gf_hidden",
  };
  const zone = {
    id: "pg_1", name: "Hidden zone", description: "", category: "general" as const,
    color: "#3b82f6",
    points: [[36.8, 10.1], [36.8, 10.2], [36.9, 10.2]] as Array<[number, number]>,
    createdAt: 1, updatedAt: 1, folderId: "gf_hidden",
  };
  const circle = { ...circleFixture, folderId: "gf_hidden" };

  it("items in a hidden folder are not rendered (bookmark, route, zone, circle)", async () => {
    await renderReady(
      makeData({
        geoFolders: [folder],
        bookmarks: [bookmark],
        routes: [route],
        polygons: [zone],
        circles: [circle],
      }),
    );
    await waitFor(() => expect(mocks.state.maps.length).toBeGreaterThan(0));
    await act(async () => {
      await Promise.resolve();
    });
    expect(liveMarkers()).toHaveLength(0);
    // Corridors in the Tunisia overlay are also polylines; match the route's own points.
    const routePoints = JSON.stringify(route.points);
    expect(livePolylines().filter((p) => JSON.stringify(p.points) === routePoints)).toHaveLength(0);
    // The Tunisia border overlay is also a polygon; match the zone's own points.
    const zonePoints = JSON.stringify(zone.points);
    expect(livePolygons().filter((p) => JSON.stringify(p.latlng) === zonePoints)).toHaveLength(0);
    expect(liveCircles()).toHaveLength(0);
  });

  it("items in a visible subfolder of a hidden parent are not rendered", async () => {
    await renderReady(
      makeData({
        geoFolders: [
          { id: "gf_parent", name: "Hidden parent", hidden: true, createdAt: 1 },
          { id: "gf_child", name: "Visible child", createdAt: 2, parentId: "gf_parent" },
        ],
        bookmarks: [{ ...bookmark, folderId: "gf_child" }],
      }),
    );
    await waitFor(() => expect(mocks.state.maps.length).toBeGreaterThan(0));
    await act(async () => {
      await Promise.resolve();
    });
    expect(liveMarkers()).toHaveLength(0);
  });

  it("renders a marker at its custom iconSize with matching anchor", async () => {
    await renderReady(
      makeData({
        bookmarks: [
          { id: "bm_big", name: "Big", lat: 36.8, lng: 10.18, zoom: 12, note: "", createdAt: 1, updatedAt: 1, iconSize: 48 },
        ],
      }),
    );
    await waitFor(() => expect(liveMarkers().length).toBeGreaterThanOrEqual(1));
    const iconOpts = (
      liveMarkers()[0]!.options as { icon: { options: { iconSize: number[]; iconAnchor: number[] } } }
    ).icon.options;
    expect(iconOpts.iconSize).toEqual([48, 48]);
    expect(iconOpts.iconAnchor).toEqual([24, 24]);
  });

  it("renders a photo marker at its configured size when the blob resolves", async () => {
    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:photo-1");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    await renderReady(
      makeData({
        bookmarks: [
          {
            id: "bm_photo", name: "Photo", lat: 36.8, lng: 10.18, zoom: 12, note: "",
            createdAt: 1, updatedAt: 1, iconSize: 48, photoId: "f_photo",
          },
        ],
      }),
    );
    await waitFor(() => {
      const opts = (
        liveMarkers()[0]?.options as
          | { icon: { options: { html: string; iconSize: number[] } } }
          | undefined
      )?.icon.options;
      expect(opts?.html).toContain("<img");
      expect(opts?.html).toContain("blob:photo-1");
      expect(opts?.iconSize).toEqual([48, 48]);
    });
    createObjectURL.mockRestore();
  });

  it("canceling the create modal cleans up the newly picked photo file", async () => {
    await renderReady(makeData());
    const map = mocks.state.maps.at(-1)!;
    act(() => {
      (map.handlers["click"] as (e: unknown) => void)({ latlng: { lat: 36.8, lng: 10.18 } });
    });

    const gallery = await screen.findByLabelText(t("ar", "choosePhoto"));
    fireEvent.change(gallery, {
      target: { files: [new File(["x"], "p.jpg", { type: "image/jpeg" })] },
    });
    await waitFor(() => expect(storeMocks.storeMarkerPhoto).toHaveBeenCalled());

    fireEvent.click(screen.getByRole("button", { name: t("ar", "cancel") }));
    await waitFor(() =>
      expect(storeMocks.cleanupUnusedOwnedFiles).toHaveBeenCalledWith(
        ["f_picked"],
        expect.anything(),
        undefined,
      ),
    );
  });

  it("changing category in the marker modal preserves icon, color and size", async () => {
    await renderReady(
      makeData({
        bookmarks: [
          {
            id: "bm_custom", name: "Custom", lat: 36.8, lng: 10.18, zoom: 12, note: "",
            createdAt: 1, updatedAt: 1, category: "general", icon: "eye", color: "#ef4444", iconSize: 40,
          },
        ],
      }),
    );
    await waitFor(() => expect(liveMarkers()).toHaveLength(1));
    fireEvent.click(screen.getByLabelText(t("ar", "edit")));
    // Tapping opens the detail sheet; editing happens inside it now.
    fireEvent.click(await screen.findByText(t("ar", "edit")));

    fireEvent.click(screen.getByLabelText(t("ar", "geoCategory")));
    fireEvent.click(await screen.findByRole("option", { name: t("ar", "cat_hq") }));
    const slider = screen.getByLabelText(t("ar", "markerSize"));
    fireEvent.change(slider, { target: { value: "56" } });
    fireEvent.pointerUp(slider);
    fireEvent.click(screen.getByRole("button", { name: t("ar", "save") }));

    await waitFor(() =>
      expect(ctx.data.bookmarks.find((b) => b.id === "bm_custom")).toMatchObject({
        category: "hq",
        icon: "eye",
        color: "#ef4444",
        iconSize: 56,
      }),
    );
  });

  it("timeline filter shows only bookmarks in the selected month (undated hidden only when showUndated is off)", async () => {
    const bm = (id: string, eventDate?: string) => ({
      id, name: id, lat: 36.8, lng: 10.18, zoom: 12, note: "", createdAt: 1, updatedAt: 1,
      ...(eventDate ? { eventDate } : {}),
    });
    const bookmarks = [bm("bm_dec", "2026-12-20"), bm("bm_nov", "2026-11-05"), bm("bm_none")];

    // showUndated explicitly OFF: only the December marker renders.
    await renderReady(
      makeData({
        bookmarks,
        geoSettings: {
          ...DEFAULT_GEO_SETTINGS,
          timeline: { enabled: true, year: 2026, month: 12, showUndated: false },
        },
      }),
    );
    await waitFor(() => expect(liveMarkers()).toHaveLength(1));

    // Default (showUndated on): December + undated render, November stays hidden.
    act(() => {
      lastUnmount?.();
    });
    mocks.state.markers.length = 0;
    mocks.state.maps.length = 0;
    await renderReady(
      makeData({
        bookmarks,
        geoSettings: {
          ...DEFAULT_GEO_SETTINGS,
          timeline: { enabled: true, year: 2026, month: 12 },
        },
      }),
    );
    await waitFor(() => expect(liveMarkers()).toHaveLength(2));
  });

  it("heatmap overlay canvas appears only when enabled (and respects the timeline)", async () => {
    const bm = (id: string, eventDate?: string) => ({
      id, name: id, lat: 36.8, lng: 10.18, zoom: 12, note: "", createdAt: 1, updatedAt: 1,
      ...(eventDate ? { eventDate } : {}),
    });

    // Disabled by default: no heat canvas in the map container.
    await renderReady(makeData({ bookmarks: [bm("bm_dec", "2026-12-20")] }));
    await waitFor(() => expect(liveMarkers()).toHaveLength(1));
    expect(document.querySelector('canvas[data-heat="true"]')).toBeNull();
    act(() => {
      lastUnmount?.();
    });
    mocks.state.markers.length = 0;
    mocks.state.maps.length = 0;

    // Enabled (fresh render with the flag on): overlay canvas is mounted.
    await renderReady(
      makeData({
        bookmarks: [bm("bm_dec", "2026-12-20"), bm("bm_nov", "2026-11-05")],
        geoSettings: {
          ...DEFAULT_GEO_SETTINGS,
          visibility: { ...DEFAULT_GEO_SETTINGS.visibility, heatmap: true },
          timeline: { enabled: true, year: 2026, month: 12 },
        },
      }),
    );
    await waitFor(() =>
      expect(document.querySelector('canvas[data-heat="true"]')).not.toBeNull(),
    );
    // Only the December marker renders (timeline still applies).
    await waitFor(() => expect(liveMarkers()).toHaveLength(1));
  });

  it("items without a folder remain visible, as do items in a visible folder", async () => {
    const visibleFolder = { id: "gf_vis", name: "Visible folder", createdAt: 1 };
    await renderReady(
      makeData({
        geoFolders: [visibleFolder],
        bookmarks: [{ id: "bm_loose", name: "Loose", lat: 36.8, lng: 10.18, zoom: 12, note: "", createdAt: 1, updatedAt: 1 }],
        routes: [{
          id: "rt_loose", name: "Loose route", description: "", category: "general" as const,
          color: "#22d3ee", style: "solid" as const,
          points: [[36.8, 10.1], [36.9, 10.2]] as Array<[number, number]>,
          createdAt: 1, updatedAt: 1,
        }],
        polygons: [{
          id: "pg_loose", name: "Loose zone", description: "", category: "general" as const,
          color: "#3b82f6",
          points: [[36.8, 10.1], [36.8, 10.2], [36.9, 10.2]] as Array<[number, number]>,
          createdAt: 1, updatedAt: 1,
        }],
        circles: [{ ...circleFixture, folderId: "gf_vis" }],
      }),
    );
    await waitFor(() => expect(liveCircles()).toHaveLength(1));
    await waitFor(() => expect(liveMarkers().length).toBeGreaterThanOrEqual(1));
    const looseRoutePoints = JSON.stringify([[36.8, 10.1], [36.9, 10.2]]);
    await waitFor(() =>
      expect(livePolylines().filter((p) => JSON.stringify(p.points) === looseRoutePoints)).toHaveLength(1),
    );
    const looseZonePoints = JSON.stringify([[36.8, 10.1], [36.8, 10.2], [36.9, 10.2]]);
    expect(livePolygons().filter((p) => JSON.stringify(p.latlng) === looseZonePoints)).toHaveLength(1);
  });

  it("toggling Polygons visibility updates circles immediately", async () => {
    await renderReady(makeData({ circles: [circleFixture] }));
    await waitFor(() => expect(liveCircles()).toHaveLength(1));

    fireEvent.click(screen.getByText(t("ar", "layerPolygons")));
    await waitFor(() => expect(liveCircles()).toHaveLength(0));
    expect(ctx.data.geoSettings.visibility.polygons).toBe(false);

    fireEvent.click(screen.getByText(t("ar", "layerPolygons")));
    await waitFor(() => expect(liveCircles()).toHaveLength(1));
    expect(ctx.data.geoSettings.visibility.polygons).toBe(true);
  });
});

describe("Geo2D KML export includes circles", () => {
  it("exports each circle as a valid polygon with name, description and colour", async () => {
    await renderReady(makeData({ circles: [circleFixture] }));
    await waitFor(() => expect(liveCircles()).toHaveLength(1));

    let captured: Blob | null = null;
    const createSpy = vi
      .spyOn(URL, "createObjectURL")
      .mockImplementation((blob: Blob | MediaSource) => {
        captured = blob as Blob;
        return "blob:fake";
      });
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    try {
      fireEvent.click(screen.getByText(t("ar", "kmlExport")));
      await waitFor(() => expect(captured).not.toBeNull());
      const xml = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsText(captured!);
      });
      expect(xml).toContain("<Polygon>");
      expect(xml).toContain("Camp Alpha");
      expect(xml).toContain("Patrol area");

      const res = parseKmlText(xml);
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.polygons).toHaveLength(1);
      const poly = res.polygons[0]!;
      expect(poly.name).toBe("Camp Alpha");
      expect(poly.description).toBe("Patrol area");
      expect(poly.color).toBe("#f59e0b");
      // circleRing uses 72 steps; the closing duplicate is stripped on import.
      expect(poly.points.length).toBeGreaterThanOrEqual(36);
      for (const p of poly.points) {
        const d = haversineDistance(circleFixture.center, p);
        expect(Math.abs(d - circleFixture.radius)).toBeLessThan(2);
      }
    } finally {
      createSpy.mockRestore();
    }
  });
});

describe("Geo2D tile error detection", () => {
  function baseTileHandlers() {
    const layer = mocks.state.tileLayers[mocks.state.tileLayers.length - 1];
    if (!layer) throw new Error("base tile layer was not created");
    return layer.handlers;
  }
  const fire = (ev: "tileload" | "tileerror") => {
    act(() => {
      baseTileHandlers()[ev]?.();
    });
  };

  it("shows the online tiles-error message after 3 consecutive failures, even after earlier successes", async () => {
    await renderReady(makeData());
    await waitFor(() => expect(baseTileHandlers()["tileerror"]).toBeTypeOf("function"));

    // Historical successes must not suppress later failures (the old bug):
    // a successful load, then a fresh streak of failures while zooming.
    fire("tileload");
    fire("tileerror");
    fire("tileerror");
    expect(screen.queryByText(t("ar", "mapTilesError"))).toBeNull();
    fire("tileerror");
    expect(await screen.findByText(t("ar", "mapTilesError"))).toBeTruthy();
  });

  it("shows the offline message when failures occur while offline", async () => {
    await renderReady(makeData());
    await waitFor(() => expect(baseTileHandlers()["tileerror"]).toBeTypeOf("function"));

    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    fire("tileload");
    fire("tileerror");
    fire("tileerror");
    fire("tileerror");
    expect(await screen.findByText(t("ar", "mapOfflineNotice"))).toBeTruthy();
  });

  it("a successful tile resets the streak and clears the error state", async () => {
    await renderReady(makeData());
    await waitFor(() => expect(baseTileHandlers()["tileerror"]).toBeTypeOf("function"));

    fire("tileerror");
    fire("tileerror");
    fire("tileload"); // breaks the streak before the threshold
    fire("tileerror");
    fire("tileerror");
    expect(screen.queryByText(t("ar", "mapTilesError"))).toBeNull();

    fire("tileerror"); // third consecutive failure -> error
    expect(await screen.findByText(t("ar", "mapTilesError"))).toBeTruthy();

    fire("tileload"); // recovery clears the error
    await waitFor(() => expect(screen.queryByText(t("ar", "mapTilesError"))).toBeNull());
  });
});
