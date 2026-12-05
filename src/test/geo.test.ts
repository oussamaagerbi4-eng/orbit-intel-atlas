import { describe, expect, it } from "vitest";

import { TUNISIA_BOUNDS, controlCorners } from "@/lib/geo";

const inside = ([lat, lng]: [number, number]) =>
  lat >= TUNISIA_BOUNDS[0][0] &&
  lat <= TUNISIA_BOUNDS[1][0] &&
  lng >= TUNISIA_BOUNDS[0][1] &&
  lng <= TUNISIA_BOUNDS[1][1];

describe("default map extent", () => {
  it("covers Tunisia from north to south and west to east", () => {
    expect(inside([36.8065, 10.1815])).toBe(true); // Tunis
    expect(inside([37.2744, 9.8739])).toBe(true); // Bizerte
    expect(inside([33.9197, 8.1335])).toBe(true); // Tozeur
    expect(inside([32.9297, 10.4518])).toBe(true); // Tataouine
    expect(inside([30.25, 9.55])).toBe(true); // Borj El Khadra
    expect(inside([33.8076, 10.8451])).toBe(true); // Djerba
  });

  it("is no longer centred on Damascus", () => {
    expect(inside([33.5138, 36.2765])).toBe(false);
  });
});

describe("map control corners", () => {
  it("puts zoom at the top-start corner and attribution at the bottom-end corner", () => {
    expect(controlCorners("rtl")).toEqual({ zoom: "topright", attribution: "bottomleft" });
    expect(controlCorners("ltr")).toEqual({ zoom: "topleft", attribution: "bottomright" });
  });
});
