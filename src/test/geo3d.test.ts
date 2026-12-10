import { describe, expect, it } from "vitest";
import {
  decodeTerrarium,
  lngLatToTilePixel,
  profileStats,
  samplePolyline,
  type ProfileSample,
} from "@/lib/elevation";
import {
  buildGeoJson,
  circleArea,
  circleRing,
  destinationPoint,
  isVisible,
  normalizeRouteStyle,
} from "@/lib/geo3d";
import { haversineDistance } from "@/lib/geo";
import { parseGeoJson, validateTileArchive } from "@/lib/geoImport";
import { TUNISIA_BORDER_POLYGON } from "@/lib/tunisiaData";
import { readFileSync } from "node:fs";

describe("elevation helpers", () => {
  it("decodes Terrarium pixels to meters", () => {
    expect(decodeTerrarium(128, 0, 0)).toBe(0); // sea level
    expect(decodeTerrarium(128, 100, 0)).toBe(100);
    expect(decodeTerrarium(127, 255, 0)).toBe(-1);
  });

  it("maps coordinates to a tile pixel inside the 256 grid", () => {
    const { tx, ty, px, py } = lngLatToTilePixel(36.8065, 10.1815, 11);
    expect(tx).toBe(1081);
    expect(ty).toBe(798);
    expect(px).toBeGreaterThanOrEqual(0);
    expect(px).toBeLessThan(256);
    expect(py).toBeGreaterThanOrEqual(0);
    expect(py).toBeLessThan(256);
  });

  it("samples a polyline evenly by distance", () => {
    const line: Array<[number, number]> = [
      [36, 10],
      [36, 10.1],
      [36.1, 10.1],
    ];
    const s = samplePolyline(line, 21);
    expect(s).toHaveLength(21);
    expect(s[0]!.dist).toBe(0);
    const total = haversineDistance(line[0]!, line[1]!) + haversineDistance(line[1]!, line[2]!);
    expect(s[20]!.dist).toBeCloseTo(total, 0);
    expect(s[20]!.lat).toBeCloseTo(36.1, 4);
    expect(samplePolyline([[36, 10]], 10)).toEqual([]);
  });

  it("computes min, max, gain and loss, ignoring DEM jitter", () => {
    const mk = (eles: Array<number | null>): ProfileSample[] =>
      eles.map((ele, i) => ({ dist: i * 100, lat: 0, lng: 0, ele }));
    const stats = profileStats(mk([100, 150, 140, 200, 199]));
    expect(stats).toEqual({ min: 100, max: 200, gain: 110, loss: 10, length: 400 });
    expect(profileStats(mk([null, null, 5]))).toBeNull();
  });
});

describe("geo3d helpers", () => {
  it("builds a geodesic circle that closes and keeps its radius", () => {
    const center: [number, number] = [34, 9];
    const ring = circleRing(center, 5000, 36);
    expect(ring).toHaveLength(37);
    expect(ring[0]).toEqual(ring[36]);
    for (const p of ring) expect(haversineDistance(center, p)).toBeCloseTo(5000, -1);
    expect(circleArea(1000)).toBeCloseTo(Math.PI * 1e6, 3);
  });

  it("moves a point by bearing and distance", () => {
    const [lat, lng] = destinationPoint(0, 0, 90, 111_195);
    expect(lat).toBeCloseTo(0, 3);
    expect(lng).toBeCloseTo(1, 2);
  });

  it("hides an item when it or its folder is hidden", () => {
    const folders = [
      { id: "f1", name: "A", hidden: true, createdAt: 0 },
      { id: "f2", name: "B", createdAt: 0 },
    ];
    expect(isVisible({}, folders)).toBe(true);
    expect(isVisible({ hidden: true }, folders)).toBe(false);
    expect(isVisible({ folderId: "f1" }, folders)).toBe(false);
    expect(isVisible({ folderId: "f2" }, folders)).toBe(true);
    expect(isVisible({ folderId: "gone" }, folders)).toBe(true);
  });

  it("skips hidden features and flags the selected one in GeoJSON", () => {
    const base = {
      description: "",
      category: "general" as const,
      color: "#fff",
      createdAt: 0,
      updatedAt: 0,
    };
    const gj = buildGeoJson({
      markers: [],
      routes: [
        {
          ...base,
          id: "r1",
          name: "r1",
          style: "solid",
          points: [
            [1, 1],
            [2, 2],
          ],
        },
        {
          ...base,
          id: "r2",
          name: "r2",
          style: "dashed",
          points: [
            [1, 1],
            [2, 2],
          ],
          hidden: true,
        },
      ],
      polygons: [
        {
          ...base,
          id: "p1",
          name: "p1",
          points: [
            [0, 0],
            [0, 1],
            [1, 1],
          ],
        },
      ],
      circles: [{ ...base, id: "c1", name: "c1", center: [0, 0], radius: 100 }],
      folders: [],
      selected: { kind: "route", id: "r1" },
    });
    expect(gj.lines.features).toHaveLength(1);
    expect(gj.lines.features[0]!.properties.selected).toBe(1);
    expect(gj.zones.features).toHaveLength(2);
    expect(gj.lines.features[0]!.geometry.coordinates[0]).toEqual([1, 1]); // [lng, lat]
  });

  it("normalizes missing or unsupported route styles to solid for rendering only", () => {
    expect(normalizeRouteStyle("solid")).toBe("solid");
    expect(normalizeRouteStyle("dashed")).toBe("dashed");
    expect(normalizeRouteStyle("dotted")).toBe("dotted");
    expect(normalizeRouteStyle(undefined)).toBe("solid");
    expect(normalizeRouteStyle("wavy")).toBe("solid");
    expect(normalizeRouteStyle(null)).toBe("solid");

    const bogusRoute = {
      id: "r-bogus",
      name: "r-bogus",
      description: "",
      category: "general" as const,
      color: "#fff",
      style: "wavy" as never,
      points: [
        [1, 1],
        [2, 2],
      ] as Array<[number, number]>,
      createdAt: 0,
      updatedAt: 0,
    };
    const gj = buildGeoJson({
      markers: [],
      routes: [bogusRoute],
      polygons: [],
      circles: [],
      folders: [],
      selected: null,
    });
    expect(gj.lines.features[0]!.properties.style).toBe("solid");
    // Stored record untouched (normalization is rendering-only).
    expect(bogusRoute.style).toBe("wavy");
  });
});

describe("Tunisia border overlay fidelity", () => {
  it("stays close to the detailed national boundary shipped in the governorates GeoJSON", () => {
    const ring = TUNISIA_BORDER_POLYGON.slice(0, -1); // drop closing duplicate
    const geojson = JSON.parse(
      readFileSync("public/geo/tunisia-governorates.geojson", "utf8"),
    ) as {
      features: Array<{
        geometry: { coordinates: number[][][][] };
      }>;
    };
    // National-boundary edges = edges belonging to exactly one governorate.
    const counts = new Map<string, number>();
    const edgeKey = (a: number[], b: number[]) =>
      [a.map((v) => v.toFixed(5)).join(","), b.map((v) => v.toFixed(5)).join(",")]
        .sort()
        .join("|");
    for (const f of geojson.features)
      for (const poly of f.geometry.coordinates)
        for (const r of poly)
          for (let i = 0; i < r.length - 1; i++) {
            const k = edgeKey(r[i]!, r[i + 1]!);
            counts.set(k, (counts.get(k) ?? 0) + 1);
          }
    const national: Array<[[number, number], [number, number]]> = [];
    for (const f of geojson.features)
      for (const poly of f.geometry.coordinates)
        for (const r of poly)
          for (let i = 0; i < r.length - 1; i++)
            if (counts.get(edgeKey(r[i]!, r[i + 1]!)) === 1)
              national.push([
                [r[i]![1]!, r[i]![0]!],
                [r[i + 1]![1]!, r[i + 1]![0]!],
              ]);
    expect(national.length).toBeGreaterThan(1000);

    const toXY = (p: [number, number], lat0: number): [number, number] => [
      (p[1] * Math.PI) / 180 * 6371 * Math.cos((lat0 * Math.PI) / 180),
      (p[0] * Math.PI) / 180 * 6371,
    ];
    const distToSegKm = (p: [number, number], a: [number, number], b: [number, number]) => {
      const [px, py] = toXY(p, p[0]);
      const [ax, ay] = toXY(a, p[0]);
      const [bx, by] = toXY(b, p[0]);
      const dx = bx - ax;
      const dy = by - ay;
      const l2 = dx * dx + dy * dy;
      const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
      return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
    };
    let maxDev = 0;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      for (const t of [0.25, 0.5, 0.75]) {
        const mid: [number, number] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        let best = Infinity;
        for (const [na, nb] of national) best = Math.min(best, distToSegKm(mid, na, nb));
        maxDev = Math.max(maxDev, best);
      }
    }
    // Simplified overlay must track the shipped detailed boundary closely
    // (measured ~9.8 km worst-case after the 2026 fidelity pass; was ~29.5 km).
    expect(maxDev).toBeLessThan(12);
  });
});

describe("GeoJSON import", () => {
  it("converts points, lines and polygons, skipping invalid coordinates", () => {
    const parsed = parseGeoJson({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: { name: "Tunis" },
          geometry: { type: "Point", coordinates: [10.18, 36.8] },
        },
        {
          type: "Feature",
          properties: { name: "Bad" },
          geometry: { type: "Point", coordinates: [999, 999] },
        },
        {
          type: "Feature",
          properties: { name: "Road" },
          geometry: {
            type: "LineString",
            coordinates: [
              [10.18, 36.8],
              [10.18, 36.8],
              [10.28, 36.9],
            ],
          },
        },
        {
          type: "Feature",
          properties: { name: "Zone" },
          geometry: {
            type: "Polygon",
            coordinates: [
              [
                [10, 36],
                [10.1, 36],
                [10.1, 36.1],
                [10, 36.1],
                [10, 36],
              ],
            ],
          },
        },
      ],
    });
    expect(parsed?.markers).toHaveLength(1);
    expect(parsed?.markers[0]).toMatchObject({ name: "Tunis", lat: 36.8, lng: 10.18 });
    expect(parsed?.routes).toHaveLength(1);
    expect(parsed?.routes[0]?.points).toEqual([
      [36.8, 10.18],
      [36.9, 10.28],
    ]);
    expect(parsed?.polygons).toHaveLength(1);
    expect(parsed?.polygons[0]?.points).toHaveLength(4); // closing duplicate dropped
  });

  it("rejects non-GeoJSON input and accepts a bare geometry", () => {
    expect(parseGeoJson({ hello: 1 })).toBeNull();
    expect(parseGeoJson(null)).toBeNull();
    const bare = parseGeoJson({ type: "Point", coordinates: [9.5, 33.9] });
    expect(bare?.markers).toHaveLength(1);
    expect(bare?.markers[0]).toMatchObject({ lat: 33.9, lng: 9.5 });
  });
});

describe("tile archive validation (MBTiles/PMTiles gate)", () => {
  const bytes = (str: string) => new TextEncoder().encode(str).buffer as ArrayBuffer;

  it("accepts structurally valid PMTiles and MBTiles headers", () => {
    expect(validateTileArchive({ name: "tn.pmtiles", size: 1024 }, bytes("PMTiles\0\0\0\0\0\0\0\0\0"))).toEqual({
      ok: true,
      format: "pmtiles",
      size: 1024,
    });
    expect(validateTileArchive({ name: "tn.mbtiles", size: 2048 }, bytes("SQLite format 3\0"))).toEqual({
      ok: true,
      format: "mbtiles",
      size: 2048,
    });
  });

  it("rejects bad headers, unknown extensions, empty and oversized files", () => {
    expect(validateTileArchive({ name: "tn.pmtiles", size: 10 }, bytes("NOPE......"))).toMatchObject({
      ok: false,
      reason: "bad-header",
    });
    expect(validateTileArchive({ name: "tn.zip", size: 10 }, bytes("PMTiles"))).toMatchObject({
      ok: false,
      reason: "unsupported-format",
    });
    expect(validateTileArchive({ name: "tn.pmtiles", size: 0 }, bytes("PMTiles"))).toMatchObject({
      ok: false,
      reason: "empty",
    });
    expect(
      validateTileArchive({ name: "tn.mbtiles", size: 300 * 1024 * 1024 }, bytes("SQLite format 3\0")),
    ).toMatchObject({ ok: false, reason: "too-large" });
  });
});
