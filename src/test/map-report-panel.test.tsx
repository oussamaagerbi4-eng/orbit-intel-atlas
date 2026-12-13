import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppProvider, useApp } from "@/context/AppContext";
import { MapReportPanel } from "@/components/MapReportPanel";
import { DEFAULT_GEO_SETTINGS, type AppData } from "@/lib/dataStore";
import { t } from "@/lib/i18n";
import { MapCaptureError, type MapReportSettings, type ReportScene } from "@/lib/mapReport";

const storeMocks = vi.hoisted(() => ({
  loadAppData: vi.fn(),
  saveAppData: vi.fn(),
  listStoredFiles: vi.fn(),
  saveStoredFiles: vi.fn(),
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
  };
});

function makeData(patch: Partial<AppData> = {}): AppData {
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
    ...patch,
  };
}

let ctx!: ReturnType<typeof useApp>;
function Probe() {
  ctx = useApp();
  return <span data-testid="ready">{String(ctx.ready)}</span>;
}

function stubScene(): ReportScene {
  const baseCanvas = document.createElement("canvas");
  baseCanvas.width = 400;
  baseCanvas.height = 300;
  return {
    baseCanvas,
    width: 400,
    height: 300,
    points: [
      {
        x: 100,
        y: 80,
        name: "نقطة",
        lat: 36.8,
        lng: 10.18,
        kind: "marker",
        color: "#ef4444",
      },
    ],
    legend: [{ label: "عام", color: "#ef4444" }],
    metersPerPixel: 10,
    bearingDeg: 0,
    attribution: "© OpenStreetMap contributors",
    scaleLabel: "1 كم",
  };
}

// Minimal 2D context stub so the composer can run under jsdom.
function installStubCtx() {
  const noop = () => {};
  const stub = {
    fillText: noop,
    measureText: (text: string) => ({ width: text.length * 6 }),
    fillRect: noop,
    strokeRect: noop,
    beginPath: noop,
    moveTo: noop,
    lineTo: noop,
    arcTo: noop,
    closePath: noop,
    fill: noop,
    stroke: noop,
    arc: noop,
    save: noop,
    restore: noop,
    scale: noop,
    setTransform: noop,
    translate: noop,
    rotate: noop,
    drawImage: noop,
  };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    stub as unknown as CanvasRenderingContext2D,
  );
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/jpeg;base64,xxx");
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (
    this: HTMLCanvasElement,
    cb: (b: Blob | null) => void,
  ) {
    cb(new Blob(["png"], { type: "image/png" }));
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
  installStubCtx();
  storeMocks.loadAppData.mockResolvedValue(makeData());
  storeMocks.listStoredFiles.mockResolvedValue([]);
  storeMocks.saveAppData.mockResolvedValue(undefined);
  storeMocks.saveStoredFiles.mockResolvedValue(undefined);
});

async function renderPanel(getScene: () => Promise<ReportScene>) {
  const utils = render(
    <AppProvider>
      <Probe />
      <MapReportPanel open onClose={() => {}} getScene={getScene} />
    </AppProvider>,
  );
  await waitFor(() => expect(screen.getByTestId("ready")).toHaveTextContent("true"));
  return utils;
}

describe("MapReportPanel", () => {
  it("shows all element switches, persists choices, and previews the report", async () => {
    await renderPanel(async () => stubScene());

    const switches = await screen.findAllByRole("switch");
    expect(switches).toHaveLength(14);
    expect(screen.getByRole("switch", { name: t("ar", "mapReportShowLegend") })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    // Live preview canvas was composed from the scene.
    await waitFor(() => expect(screen.getByLabelText(t("ar", "mapReport"))).toBeTruthy());

    fireEvent.click(screen.getByRole("switch", { name: t("ar", "mapReportShowLegend") }));
    await waitFor(() => {
      const last = storeMocks.saveAppData.mock.calls.at(-1)?.[0] as AppData | undefined;
      expect(last?.mapReportSettings?.showLegend).toBe(false);
    });
    expect(ctx.data.mapReportSettings?.showLegend).toBe(false);
  });

  it("shows a clear error and no download when tiles cannot be captured", async () => {
    await renderPanel(async () => {
      throw new MapCaptureError("tiles missing");
    });
    expect(await screen.findByRole("alert")).toHaveTextContent(t("ar", "mapReportTilesError"));
    expect(
      screen.getByRole("button", { name: new RegExp(t("ar", "mapReportPng")) }),
    ).toHaveProperty("disabled", true);
  });

  it("exports a PNG download from the composed canvas", async () => {
    const createObjectURL = vi.fn(() => "blob:fake");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { ...URL, createObjectURL, revokeObjectURL });
    await renderPanel(async () => stubScene());

    const pngBtn = await screen.findByRole("button", { name: new RegExp(t("ar", "mapReportPng")) });
    await waitFor(() => expect(pngBtn).not.toHaveProperty("disabled", true));
    fireEvent.click(pngBtn);
    await waitFor(() => expect(createObjectURL).toHaveBeenCalled());
  });

  it("restores remembered settings from saved data", async () => {
    const remembered: MapReportSettings = {
      showTitle: true,
      showAuthor: false,
      showDateTime: true,
      showClassification: true,
      showMarkers: true,
      showRoutes: false,
      showZones: true,
      showPointsTable: false,
      showCoordinates: true,
      showNotes: true,
      showDistancesAreas: true,
      showScaleBar: false,
      showNorthArrow: true,
      showLegend: true,
      title: "",
      author: "",
      classification: "سرّي",
    };
    storeMocks.loadAppData.mockResolvedValue(makeData({ mapReportSettings: remembered }));
    await renderPanel(async () => stubScene());

    expect(
      await screen.findByRole("switch", { name: t("ar", "mapReportShowLegend") }),
    ).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("switch", { name: t("ar", "mapReportShowRoutes") })).toHaveAttribute(
      "aria-checked",
      "false",
    );
    expect(screen.getByLabelText(t("ar", "mapReportClassificationLabel"))).toHaveValue("سرّي");
  });
});
