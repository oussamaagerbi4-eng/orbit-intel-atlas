import { describe, expect, it } from "vitest";

import {
  DEFAULT_WEATHER_THRESHOLDS,
  GOVERNORATES,
  WEATHER_CACHE_KEY,
  WEATHER_CACHE_MAX_AGE_MS,
  WEATHER_FORECAST_DAYS,
  addDaysToKey,
  buildOpenMeteoUrl,
  clampDateKey,
  dateKeysRange,
  evaluateWeather,
  forecastForDate,
  getCachedForecast,
  getMoonInfo,
  isForecastStale,
  isValidDateKey,
  parseOpenMeteoForecast,
  putCachedForecast,
  sanitizeThresholds,
  tunisTodayKey,
  upcomingDays,
  type DayForecast,
} from "@/lib/weather";

// jsdom here may lack localStorage; shim an in-memory one for the cache tests.
if (typeof localStorage === "undefined") {
  const m = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    value: {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, String(v)),
      removeItem: (k: string) => void m.delete(k),
      clear: () => m.clear(),
    },
    configurable: true,
  });
}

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
    expect(url).toContain("precipitation_sum");
    expect(url).not.toContain("rain_sum");
    expect(url).toContain("precipitation_probability_max");
    expect(url).toContain("sunshine_duration");
    expect(url).toContain("visibility");
    expect(url).toContain("cloud_cover");
    expect(url).toContain("Africa%2FTunis");
    expect(url).toContain("forecast_days=16");
    expect(WEATHER_FORECAST_DAYS).toBe(16);
  });

  it("parses daily values and converts hourly visibility (m→km, daily min) and cloud cover (daily mean)", () => {
    const days = parseOpenMeteoForecast({
      daily: {
        time: ["2026-12-13", "2026-12-14"],
        temperature_2m_max: [24, null],
        temperature_2m_min: [15, 10],
        wind_speed_10m_max: [12.9, 20],
        wind_gusts_10m_max: [35.6, 65.2],
        precipitation_sum: [0, 2.4],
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

describe("Africa/Tunis date alignment", () => {
  it("tunisTodayKey follows the Tunis calendar, including the UTC+1 rollover", () => {
    expect(tunisTodayKey(new Date("2026-12-13T10:00:00Z"))).toBe("2026-12-13");
    expect(tunisTodayKey(new Date("2026-12-13T23:30:00Z"))).toBe("2026-12-14");
    expect(addDaysToKey("2026-12-13", 1)).toBe("2026-12-14");
    expect(addDaysToKey("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("upcomingDays drops past days and forecastForDate never fabricates a day", () => {
    const days = [
      benignDay({ date: "2026-12-12" }),
      benignDay({ date: "2026-12-13", tempMaxC: 24 }),
      benignDay({ date: "2026-12-14", tempMaxC: 19 }),
    ];
    const upcoming = upcomingDays(days, "2026-12-13");
    expect(upcoming.map((d) => d.date)).toEqual(["2026-12-13", "2026-12-14"]);
    expect(forecastForDate(upcoming, "2026-12-13")?.tempMaxC).toBe(24);
    expect(forecastForDate(upcoming, addDaysToKey("2026-12-13", 1))?.tempMaxC).toBe(19);
    expect(forecastForDate(upcoming, "2026-12-15")).toBeNull();
    expect(forecastForDate(null, "2026-12-13")).toBeNull();
    // A missing date can never be judged good.
    expect(evaluateWeather(forecastForDate(upcoming, "2026-12-15")).level).toBe("unknown");
  });
});

describe("cache staleness and v1 invalidation", () => {
  it("isForecastStale flags only caches older than 12 hours", () => {
    const now = 1_000_000_000_000;
    expect(WEATHER_CACHE_MAX_AGE_MS).toBe(12 * 60 * 60 * 1000);
    expect(isForecastStale(now - WEATHER_CACHE_MAX_AGE_MS + 1, now)).toBe(false);
    expect(isForecastStale(now - WEATHER_CACHE_MAX_AGE_MS, now)).toBe(false);
    expect(isForecastStale(now - WEATHER_CACHE_MAX_AGE_MS - 1, now)).toBe(true);
  });

  it("ignores the old v2 (7-day) cache and writes only under the v3 key", () => {
    localStorage.clear();
    localStorage.setItem(
      "tiu-weather-cache-v2",
      JSON.stringify({
        byGovernorate: {
          "gov-tunis": { fetchedAt: 1, days: [benignDay({ tempMaxC: 99 })] },
        },
      }),
    );
    expect(getCachedForecast("gov-tunis")).toBeNull();

    putCachedForecast("gov-tunis", [benignDay({ tempMaxC: 24 })]);
    expect(getCachedForecast("gov-tunis")?.days[0]?.tempMaxC).toBe(24);
    expect(WEATHER_CACHE_KEY).toBe("tiu-weather-cache-v3");
    expect(localStorage.getItem(WEATHER_CACHE_KEY)).toContain("gov-tunis");
  });
});

describe("date picker range (today … today+15)", () => {
  it("clampDateKey keeps in-range dates and clamps past/future/invalid ones", () => {
    const today = "2026-12-13";
    const max = "2026-12-28"; // today + 15 (16 forecast days including today)
    expect(addDaysToKey(today, WEATHER_FORECAST_DAYS - 1)).toBe(max);
    expect(clampDateKey("2026-12-20", today)).toBe("2026-12-20");
    expect(clampDateKey("2026-12-12", today)).toBe(today);
    expect(clampDateKey("2027-01-05", today)).toBe(max);
    expect(clampDateKey("not-a-date", today)).toBe(today);
    expect(clampDateKey("", today)).toBe(today);
  });

  it("isValidDateKey rejects malformed and impossible calendar dates", () => {
    expect(isValidDateKey("2026-12-13")).toBe(true);
    expect(isValidDateKey("2026-02-30")).toBe(false);
    expect(isValidDateKey("2026-13-01")).toBe(false);
    expect(isValidDateKey("13/12/2026")).toBe(false);
  });

  it("dateKeysRange builds consecutive keys across month boundaries", () => {
    expect(dateKeysRange("2026-12-30", 4)).toEqual([
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
    ]);
    expect(dateKeysRange("2026-12-13", WEATHER_FORECAST_DAYS)).toHaveLength(16);
  });
});
