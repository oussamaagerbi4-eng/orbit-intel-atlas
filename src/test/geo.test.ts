import { describe, expect, it } from "vitest";

import { TUNISIA_BOUNDS, controlCorners, formatArea, formatDistance } from "@/lib/geo";
import type { AreaUnitPreference, DistanceUnitPreference } from "@/lib/dataStore";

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

describe("formatDistance unit preferences", () => {
  it("auto preserves the magnitude thresholds", () => {
    expect(formatDistance(0, "fr")).toBe("0 m");
    expect(formatDistance(999.4, "fr")).toBe("999 m");
    expect(formatDistance(999.6, "fr")).toBe("1000 m");
    expect(formatDistance(1000, "fr")).toBe("1.00 km");
    expect(formatDistance(1500, "fr")).toBe("1.50 km");
    expect(formatDistance(99_999, "fr")).toBe("100.00 km");
    expect(formatDistance(100_000, "fr")).toBe("100.0 km");
    expect(formatDistance(123_456, "fr")).toBe("123.5 km");
  });

  it("metres mode always converts to metres (never relabels km)", () => {
    expect(formatDistance(250, "fr", "m")).toBe("250 m");
    expect(formatDistance(2500.4, "fr", "m")).toBe("2500 m");
    expect(formatDistance(2500.6, "fr", "m")).toBe("2501 m");
    expect(formatDistance(123_456, "fr", "m")).toBe("123456 m");
  });

  it("kilometres mode always converts to kilometres", () => {
    expect(formatDistance(0, "fr", "km")).toBe("0.00 km");
    expect(formatDistance(250, "fr", "km")).toBe("0.25 km");
    expect(formatDistance(999, "fr", "km")).toBe("1.00 km");
    expect(formatDistance(1500, "fr", "km")).toBe("1.50 km");
    expect(formatDistance(123_456, "fr", "km")).toBe("123.5 km");
  });

  it("Arabic labels are correct in every mode", () => {
    expect(formatDistance(42, "ar", "auto")).toBe("42 م");
    expect(formatDistance(42, "ar", "m")).toBe("42 م");
    expect(formatDistance(42, "ar", "km")).toBe("0.04 كم");
    expect(formatDistance(1500, "ar", "auto")).toBe("1.50 كم");
    expect(formatDistance(1500, "ar", "km")).toBe("1.50 كم");
  });

  it("an omitted or invalid preference behaves as auto", () => {
    expect(formatDistance(1500, "fr")).toBe(formatDistance(1500, "fr", "auto"));
    expect(formatDistance(1500, "fr", "yards" as DistanceUnitPreference)).toBe("1.50 km");
    expect(formatDistance(500, "fr", "yards" as DistanceUnitPreference)).toBe("500 m");
  });
});

describe("formatArea unit preferences", () => {
  it("auto preserves the magnitude thresholds", () => {
    expect(formatArea(0, "fr")).toBe("0 m²");
    expect(formatArea(9_999.4, "fr")).toBe("9999 m²");
    expect(formatArea(10_000, "fr")).toBe("1.00 ha");
    expect(formatArea(250_000, "fr")).toBe("25.00 ha");
    expect(formatArea(999_999, "fr")).toBe("100.00 ha");
    expect(formatArea(1_000_000, "fr")).toBe("1.00 km²");
    expect(formatArea(2_500_000, "fr")).toBe("2.50 km²");
    expect(formatArea(123_450_000, "fr")).toBe("123.5 km²");
  });

  it("square-metres mode always converts to m²", () => {
    expect(formatArea(500, "fr", "m2")).toBe("500 m²");
    expect(formatArea(25_000, "fr", "m2")).toBe("25000 m²");
    expect(formatArea(2_500_000, "fr", "m2")).toBe("2500000 m²");
  });

  it("hectares mode always converts to ha", () => {
    expect(formatArea(500, "fr", "ha")).toBe("0.05 ha");
    expect(formatArea(10_000, "fr", "ha")).toBe("1.00 ha");
    expect(formatArea(2_500_000, "fr", "ha")).toBe("250.00 ha");
  });

  it("square-kilometres mode always converts to km²", () => {
    expect(formatArea(500, "fr", "km2")).toBe("0.00 km²");
    expect(formatArea(500_000, "fr", "km2")).toBe("0.50 km²");
    expect(formatArea(123_450_000, "fr", "km2")).toBe("123.5 km²");
  });

  it("Arabic labels are correct in every mode", () => {
    expect(formatArea(500, "ar", "auto")).toBe("500 م²");
    expect(formatArea(500, "ar", "m2")).toBe("500 م²");
    expect(formatArea(500, "ar", "ha")).toBe("0.05 هكتار");
    expect(formatArea(500_000, "ar", "km2")).toBe("0.50 كم²");
    expect(formatArea(2_500_000, "ar", "auto")).toBe("2.50 كم²");
  });

  it("an omitted or invalid preference behaves as auto", () => {
    expect(formatArea(25_000, "fr")).toBe(formatArea(25_000, "fr", "auto"));
    expect(formatArea(25_000, "fr", "acre" as AreaUnitPreference)).toBe("2.50 ha");
  });
});
