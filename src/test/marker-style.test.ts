import { beforeEach, describe, expect, it, vi } from "vitest";

import { getData } from "@/lib/fileStore";
import { loadAppData, type MapBookmark } from "@/lib/dataStore";
import { effectiveMarkerStyle, markerSvgHtml, sanitizeMarkerSize } from "@/lib/geo";
import { exportGeoToKml, parseKmlText } from "@/lib/kml";

vi.mock("@/lib/fileStore", () => ({
  getData: vi.fn(),
  putData: vi.fn(async () => {}),
}));

describe("sanitizeMarkerSize", () => {
  it("accepts finite numbers and clamps into 16..72", () => {
    expect(sanitizeMarkerSize(28)).toBe(28);
    expect(sanitizeMarkerSize(40.6)).toBe(41);
    expect(sanitizeMarkerSize(4)).toBe(16);
    expect(sanitizeMarkerSize(500)).toBe(72);
  });

  it("rejects invalid values", () => {
    expect(sanitizeMarkerSize(undefined)).toBeUndefined();
    expect(sanitizeMarkerSize("48")).toBeUndefined();
    expect(sanitizeMarkerSize(Number.NaN)).toBeUndefined();
    expect(sanitizeMarkerSize(Number.POSITIVE_INFINITY)).toBeUndefined();
    expect(sanitizeMarkerSize(null)).toBeUndefined();
  });
});

describe("effectiveMarkerStyle", () => {
  it("falls back to category defaults for missing fields (old records)", () => {
    expect(effectiveMarkerStyle({})).toEqual({ icon: "pin", color: "#22d3ee", size: 28 });
    expect(effectiveMarkerStyle({ category: "hq" })).toEqual({
      icon: "shield",
      color: "#3b82f6",
      size: 28,
    });
  });

  it("preserves custom icon/color/size over category defaults", () => {
    expect(
      effectiveMarkerStyle({ category: "hq", icon: "eye", color: "#ef4444", iconSize: 48 }),
    ).toEqual({ icon: "eye", color: "#ef4444", size: 48 });
  });

  it("repairs invalid icon/color/size to category defaults", () => {
    expect(
      effectiveMarkerStyle({
        category: "target",
        icon: "bogus" as never,
        color: "not-a-color",
        iconSize: -5,
      }),
    ).toEqual({ icon: "crosshair", color: "#ef4444", size: 16 });
  });
});

describe("markerSvgHtml sizes", () => {
  it("renders the default 28px marker", () => {
    const html = markerSvgHtml("pin", "#22d3ee");
    expect(html).toContain("width:28px;height:28px");
    expect(html).toContain('width="15"');
  });

  it("scales box and glyph with the requested size", () => {
    const html = markerSvgHtml("eye", "#ef4444", false, 56);
    expect(html).toContain("width:56px;height:56px");
    expect(html).toContain('width="30"');
  });

  it("clamps out-of-range sizes", () => {
    expect(markerSvgHtml("pin", "#22d3ee", false, 500)).toContain("width:72px");
    expect(markerSvgHtml("pin", "#22d3ee", false, 1)).toContain("width:16px");
  });
});

describe("loadAppData bookmark sanitization (backward compatible)", () => {
  beforeEach(() => {
    vi.mocked(getData).mockReset();
  });

  it("keeps valid customizations and repairs invalid ones; old records default", async () => {
    const base = {
      id: "bm1",
      name: "A",
      lat: 36.8,
      lng: 10.18,
      zoom: 12,
      note: "",
      createdAt: 1,
    } satisfies MapBookmark;
    vi.mocked(getData).mockResolvedValue({
      bookmarks: [
        { ...base, id: "good", icon: "eye", color: "#ef4444", iconSize: 48 },
        { ...base, id: "huge", iconSize: 999 },
        { ...base, id: "bad", icon: "nope", color: "red", iconSize: "big" },
        { ...base, id: "legacy" },
      ],
    });
    const data = await loadAppData();
    const byId = new Map(data.bookmarks.map((b) => [b.id, b]));
    expect(byId.get("good")).toMatchObject({ icon: "eye", color: "#ef4444", iconSize: 48 });
    expect(byId.get("huge")?.iconSize).toBe(72);
    expect(byId.get("bad")?.icon).toBeUndefined();
    expect(byId.get("bad")?.color).toBeUndefined();
    expect(byId.get("bad")?.iconSize).toBeUndefined();
    expect(byId.get("legacy")?.iconSize).toBeUndefined();
    expect(effectiveMarkerStyle(byId.get("legacy")!).size).toBe(28);
  });
});

describe("KML icon size round-trip", () => {
  const marker: MapBookmark = {
    id: "bm1",
    name: "Sized",
    lat: 36.8,
    lng: 10.18,
    zoom: 12,
    note: "",
    createdAt: 1,
    category: "observation",
    icon: "eye",
    color: "#ef4444",
    iconSize: 48,
  };

  it("exports and re-imports tiu_icon_size", () => {
    const xml = exportGeoToKml({ markers: [marker], routes: [], polygons: [] });
    expect(xml).toContain("tiu_icon_size");
    expect(xml).toContain("<value>48</value>");
    const res = parseKmlText(xml);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.markers[0]?.iconSize).toBe(48);
    expect(res.markers[0]?.icon).toBe("eye");
  });

  it("legacy KML without size imports with no iconSize (default 28 at render)", () => {
    const xml = exportGeoToKml({
      markers: [{ ...marker, iconSize: undefined }],
      routes: [],
      polygons: [],
    });
    expect(xml).not.toContain("tiu_icon_size");
    const res = parseKmlText(xml);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.markers[0]?.iconSize).toBeUndefined();
  });
});
