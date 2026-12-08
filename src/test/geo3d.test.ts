import { describe, expect, it } from "vitest";
import {
  decodeTerrarium,
  lngLatToTilePixel,
  profileStats,
  samplePolyline,
  type ProfileSample,
} from "@/lib/elevation";
import { buildGeoJson, circleArea, circleRing, destinationPoint, isVisible } from "@/lib/geo3d";
import { haversineDistance } from "@/lib/geo";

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
});
