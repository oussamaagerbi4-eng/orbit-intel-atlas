import { describe, expect, it } from "vitest";

import {
  DEFAULT_WEATHER_THRESHOLDS,
  GOVERNORATES,
  buildOpenMeteoUrl,
  evaluateWeather,
  getMoonInfo,
  parseOpenMeteoForecast,
  sanitizeThresholds,
  type DayForecast,
} from "@/lib/weather";

function benignDay(overrides: Partial<DayForecast> = {}): DayForecast {
  return {
    date: "2026-12-13",
    tempMaxC: 24,
    tempMinC: 15,
    windMaxKmh: 10,
    gustMaxKmh: 15,
    rainMm: 0,
    rainProbabilityPct: 5,
    visibilityMinKm: 20,
    cloudCoverPct: 40,
    sunrise: "2026-12-13T07:23",
    sunset: "2026-12-13T17:05",
    sunshineDurationSec: 27000,
    ...overrides,
  };
}

describe("governorate targets", () => {
  it("covers all 24 governorates with unique ids inside Tunisia", () => {
    expect(GOVERNORATES).toHaveLength(24);
    expect(new Set(GOVERNORATES.map((g) => g.id)).size).toBe(24);
    for (const g of GOVERNORATES) {
      expect(g.lat).toBeGreaterThanOrEqual(30);
      expect(g.lat).toBeLessThanOrEqual(38);
      expect(g.lng).toBeGreaterThanOrEqual(7.4);
      expect(g.lng).toBeLessThanOrEqual(11.7);
      expect(g.nameAr.length).toBeGreaterThan(0);
      expect(g.nameFr.length).toBeGreaterThan(0);
    }
  });
});

describe("Open-Meteo URL and parsing", () => {
  it("builds the forecast URL with the required fields and Africa/Tunis timezone", () => {
    const url = buildOpenMeteoUrl(GOVERNORATES[0]!);
    expect(url).toContain("https://api.open-meteo.com/v1/forecast?");
    expect(url).toContain("latitude=36.8065");
    expect(url).toContain("wind_gusts_10m_max");
    expect(url).toContain("precipitation_probability_max");
    expect(url).toContain("sunshine_duration");
    expect(url).toContain("visibility");
    expect(url).toContain("cloud_cover");
    expect(url).toContain("Africa%2FTunis");
    expect(url).toContain("forecast_days=7");
  });

  it("parses daily values and converts hourly visibility (m→km, daily min) and cloud cover (daily mean)", () => {
    const days = parseOpenMeteoForecast({
      daily: {
        time: ["2026-12-13", "2026-12-14"],
        temperature_2m_max: [24, null],
        temperature_2m_min: [15, 10],
        wind_speed_10m_max: [12.9, 20],
        wind_gusts_10m_max: [35.6, 65.2],
        rain_sum: [0, 2.4],
        precipitation_probability_max: [8, null],
        sunrise: ["2026-12-13T07:23", "2026-12-14T07:24"],
        sunset: ["2026-12-13T17:05", "2026-12-14T17:05"],
        sunshine_duration: [27251, null],
      },
      hourly: {
        time: ["2026-12-13T00:00", "2026-12-13T06:00", "2026-12-13T12:00", "2026-12-14T00:00"],
        visibility: [37120, 800, 14280, 5000],
        cloud_cover: [100, 50, 30, 90],
      },
    });
    expect(days).toHaveLength(2);
    expect(days[0]).toMatchObject({
      date: "2026-12-13",
      tempMaxC: 24,
      windMaxKmh: 12.9,
      gustMaxKmh: 35.6,
      visibilityMinKm: 0.8,
      cloudCoverPct: 60,
      sunshineDurationSec: 27251,
    });
    expect(days[1]).toMatchObject({ tempMaxC: null, gustMaxKmh: 65.2, visibilityMinKm: 5 });
    expect(days[1]!.sunshineDurationSec).toBeNull();
  });
});

describe("evaluateWeather verdict thresholds", () => {
  it("is good when everything is present and benign", () => {
    expect(evaluateWeather(benignDay())).toEqual({ level: "good", reasons: [] });
  });

  it("red boundaries: wind/gust >= 50, visibility < 1, rain >= 20", () => {
    expect(evaluateWeather(benignDay({ windMaxKmh: 50 })).level).toBe("bad");
    expect(evaluateWeather(benignDay({ windMaxKmh: 49.9 })).level).toBe("caution");
    expect(evaluateWeather(benignDay({ gustMaxKmh: 50 })).level).toBe("bad");
    expect(evaluateWeather(benignDay({ visibilityMinKm: 0.9 })).level).toBe("bad");
    expect(evaluateWeather(benignDay({ visibilityMinKm: 1 })).level).toBe("caution");
    expect(evaluateWeather(benignDay({ rainMm: 20 })).level).toBe("bad");
    expect(evaluateWeather(benignDay({ rainMm: 19.9 })).level).toBe("caution");
  });

  it("orange boundaries: wind/gust >= 30, visibility < 5, rain >= 2, temp >= 40 or <= 2", () => {
    expect(evaluateWeather(benignDay({ windMaxKmh: 30 })).level).toBe("caution");
    expect(evaluateWeather(benignDay({ gustMaxKmh: 30 })).level).toBe("caution");
    expect(evaluateWeather(benignDay({ visibilityMinKm: 4.9 })).level).toBe("caution");
    expect(evaluateWeather(benignDay({ visibilityMinKm: 5 })).level).toBe("good");
    expect(evaluateWeather(benignDay({ rainMm: 2 })).level).toBe("caution");
    expect(evaluateWeather(benignDay({ tempMaxC: 40 })).level).toBe("caution");
    expect(evaluateWeather(benignDay({ tempMinC: 2 })).level).toBe("caution");
    expect(evaluateWeather(benignDay({ tempMinC: 2.1 })).level).toBe("good");
  });

  it("bad takes precedence and reports only the bad reasons", () => {
    const v = evaluateWeather(benignDay({ windMaxKmh: 55, rainMm: 3, tempMaxC: 41 }));
    expect(v.level).toBe("bad");
    expect(v.reasons).toEqual(["wind"]);
  });

  it("missing data is never green", () => {
    expect(evaluateWeather(null)).toEqual({ level: "unknown", reasons: ["missing"] });
    expect(evaluateWeather(benignDay({ windMaxKmh: null })).level).toBe("unknown");
    expect(evaluateWeather(benignDay({ visibilityMinKm: null })).level).toBe("unknown");
    expect(evaluateWeather(benignDay({ rainMm: null })).level).toBe("unknown");
    // But a detected danger still wins over missing fields.
    expect(evaluateWeather(benignDay({ windMaxKmh: 60, rainMm: null })).level).toBe("bad");
  });

  it("respects editable thresholds", () => {
    const custom = { ...DEFAULT_WEATHER_THRESHOLDS, windBadKmh: 10, windWarnKmh: 5 };
    expect(evaluateWeather(benignDay({ windMaxKmh: 12 }), custom).level).toBe("bad");
    expect(evaluateWeather(benignDay({ windMaxKmh: 7 }), custom).level).toBe("caution");
  });
});

describe("sanitizeThresholds", () => {
  it("falls back per-field for invalid persisted values", () => {
    expect(sanitizeThresholds(undefined)).toEqual(DEFAULT_WEATHER_THRESHOLDS);
    expect(sanitizeThresholds("junk")).toEqual(DEFAULT_WEATHER_THRESHOLDS);
    expect(sanitizeThresholds({ windBadKmh: 42, rainBadMm: "x", tempLowC: Number.NaN })).toEqual({
      ...DEFAULT_WEATHER_THRESHOLDS,
      windBadKmh: 42,
    });
  });
});

describe("moon computation (offline, SunCalc)", () => {
  it("returns a sane phase, illumination and times for Tunis on a fixed date", () => {
    const moon = getMoonInfo("2026-12-13", 36.8065, 10.1815);
    expect(moon.fraction).toBeGreaterThanOrEqual(0);
    expect(moon.fraction).toBeLessThanOrEqual(1);
    expect([
      "new",
      "waxingCrescent",
      "firstQuarter",
      "waxingGibbous",
      "full",
      "waningGibbous",
      "lastQuarter",
      "waningCrescent",
    ]).toContain(moon.phase);
    for (const d of [moon.rise, moon.set]) {
      if (d !== null) expect(Number.isFinite(d.getTime())).toBe(true);
    }
  });
});
