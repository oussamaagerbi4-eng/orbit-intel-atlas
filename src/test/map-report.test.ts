import { describe, expect, it } from "vitest";

import {
  DEFAULT_MAP_REPORT_SETTINGS,
  MapCaptureError,
  canvasToPdfBlob,
  canvasToPngBlob,
  composeReportCanvas,
  formatReportCoords,
  niceScaleBar,
  northArrowRotationDeg,
  pointsInBounds,
  sanitizeMapReportSettings,
  type MapReportSettings,
  type ReportScene,
} from "@/lib/mapReport";

describe("sanitizeMapReportSettings", () => {
  it("defaults everything for missing/invalid persisted values", () => {
    expect(sanitizeMapReportSettings(undefined)).toEqual(DEFAULT_MAP_REPORT_SETTINGS);
    expect(sanitizeMapReportSettings("junk")).toEqual(DEFAULT_MAP_REPORT_SETTINGS);
    expect(sanitizeMapReportSettings(null)).toEqual(DEFAULT_MAP_REPORT_SETTINGS);
  });

  it("validates per field (booleans and strings fall back independently)", () => {
    const out = sanitizeMapReportSettings({
      showLegend: false,
      showMarkers: "yes",
      author: "Sara",
      title: 42,
      classification: "عام",
    });
    expect(out.showLegend).toBe(false);
    expect(out.showMarkers).toBe(true);
    expect(out.author).toBe("Sara");
    expect(out.title).toBe("");
    expect(out.classification).toBe("عام");
  });
});

describe("scale bar and north arrow math", () => {
  it("niceScaleBar picks 1/2/5 × 10^n meters near the target width", () => {
    expect(niceScaleBar(10)).toEqual({ meters: 1000, px: 100 });
    expect(niceScaleBar(0.5)).toEqual({ meters: 50, px: 100 });
    expect(niceScaleBar(2)).toEqual({ meters: 200, px: 100 });
    expect(niceScaleBar(0)).toEqual({ meters: 0, px: 0 });
    expect(niceScaleBar(Number.NaN)).toEqual({ meters: 0, px: 0 });
  });

  it("northArrowRotationDeg counter-rotates the map bearing", () => {
    expect(northArrowRotationDeg(0)).toBe(0);
    expect(northArrowRotationDeg(90)).toBe(270);
    expect(northArrowRotationDeg(-30)).toBe(30);
    expect(northArrowRotationDeg(360)).toBe(0);
  });
});

describe("pointsInBounds / coords formatting", () => {
  it("keeps only points inside the bounds", () => {
    const pts = [
      { lat: 36.8, lng: 10.18, id: "in" },
      { lat: 40, lng: 10.18, id: "north-out" },
      { lat: 36.8, lng: 5, id: "west-out" },
    ];
    const kept = pointsInBounds(pts, { north: 37.5, south: 35, east: 11, west: 9 });
    expect(kept.map((p) => p.id)).toEqual(["in"]);
  });

  it("formats coordinates to 5 decimals", () => {
    expect(formatReportCoords(36.806489999, 10.18151666)).toBe("36.80649, 10.18152");
  });
});

interface StubCtx {
  texts: string[];
  ctx: CanvasRenderingContext2D;
}

function stubCtx(): StubCtx {
  const texts: string[] = [];
  const noop = () => {};
  const ctx = {
    fillText: (text: string) => {
      texts.push(text);
    },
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
  } as unknown as CanvasRenderingContext2D;
  return { texts, ctx };
}

function fakeScene(): ReportScene {
  return {
    baseCanvas: document.createElement("canvas"),
    width: 400,
    height: 300,
    points: [
      {
        x: 100,
        y: 80,
        name: "نقطة ألفا",
        lat: 36.80649,
        lng: 10.18152,
        note: "ملاحظة مهمة",
        kind: "marker",
        color: "#ef4444",
      },
      {
        x: 220,
        y: 160,
        name: "مسار واحد",
        lat: 36.9,
        lng: 10.3,
        kind: "route",
        color: "#22d3ee",
        extraLabel: "12 كم",
      },
    ],
    legend: [
      { label: "عام", color: "#ef4444" },
      { label: "المسارات", color: "#22d3ee" },
    ],
    metersPerPixel: 10,
    bearingDeg: 30,
    attribution: "© OpenStreetMap contributors",
    scaleLabel: "1 كم",
  };
}

function fakeTarget(): HTMLCanvasElement {
  const c = document.createElement("canvas");
  return c;
}

describe("composeReportCanvas", () => {
  const header = {
    title: "تقرير اختبار",
    author: "المؤلف سارة",
    dateTime: "2026-12-13",
    classification: "عام",
  };

  it("draws header, labels, table and always the attribution", () => {
    const { texts, ctx } = stubCtx();
    const settings: MapReportSettings = {
      ...DEFAULT_MAP_REPORT_SETTINGS,
      showClassification: true,
    };
    composeReportCanvas(
      fakeScene(),
      {
        lang: "ar",
        settings,
        header,
        scale: 1,
        tableTitle: "نقاط الخريطة",
        tableMoreLabel: "…و {count} أخرى",
        ctxOverride: ctx,
      },
      fakeTarget(),
    );
    expect(texts).toContain("© OpenStreetMap contributors");
    expect(texts).toContain("تقرير اختبار");
    expect(texts).toContain("المؤلف سارة");
    expect(texts).toContain("عام");
    expect(texts).toContain("نقطة ألفا");
    expect(texts).toContain("ملاحظة مهمة");
    expect(texts).toContain("36.80649, 10.18152");
    expect(texts).toContain("12 كم");
    expect(texts).toContain("نقاط الخريطة");
    expect(texts).toContain("1 كم");
  });

  it("with every toggle off, only the attribution remains", () => {
    const { texts, ctx } = stubCtx();
    const settings: MapReportSettings = {
      ...DEFAULT_MAP_REPORT_SETTINGS,
      showTitle: false,
      showAuthor: false,
      showDateTime: false,
      showClassification: false,
      showMarkers: false,
      showRoutes: false,
      showZones: false,
      showPointsTable: false,
      showCoordinates: false,
      showNotes: false,
      showDistancesAreas: false,
      showScaleBar: false,
      showNorthArrow: false,
      showLegend: false,
    };
    composeReportCanvas(
      fakeScene(),
      { lang: "ar", settings, header, scale: 1, ctxOverride: ctx },
      fakeTarget(),
    );
    expect(texts).toEqual(["© OpenStreetMap contributors"]);
  });

  it("hides the points table when its toggle is off", () => {
    const { texts, ctx } = stubCtx();
    composeReportCanvas(
      fakeScene(),
      {
        lang: "fr",
        settings: { ...DEFAULT_MAP_REPORT_SETTINGS, showPointsTable: false },
        header: {},
        scale: 1,
        tableTitle: "Points de la carte",
        ctxOverride: ctx,
      },
      fakeTarget(),
    );
    expect(texts).not.toContain("Points de la carte");
    expect(texts).toContain("© OpenStreetMap contributors");
  });
});

describe("export encoders", () => {
  it("canvasToPdfBlob produces a real PDF", async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 800;
    canvas.height = 600;
    canvas.toDataURL = () => "data:image/jpeg;base64,/9j/4AAQ";
    const blob = await canvasToPdfBlob(canvas);
    expect(blob.type).toBe("application/pdf");
    const head = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(blob.slice(0, 4));
    });
    expect(head).toBe("%PDF");
  });

  it("canvasToPngBlob rejects when encoding yields nothing (tainted canvas)", async () => {
    const canvas = document.createElement("canvas");
    canvas.toBlob = ((cb: (b: Blob | null) => void) => cb(null)) as typeof canvas.toBlob;
    await expect(canvasToPngBlob(canvas)).rejects.toBeInstanceOf(MapCaptureError);
  });
});
