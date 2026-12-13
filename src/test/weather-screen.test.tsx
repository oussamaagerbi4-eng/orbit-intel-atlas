import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppProvider, useApp } from "@/context/AppContext";
import { DEFAULT_GEO_SETTINGS, type AppData } from "@/lib/dataStore";
import { t } from "@/lib/i18n";
import { WeatherPage } from "@/screens/WeatherScreen";
import { DEFAULT_WEATHER_THRESHOLDS, putCachedForecast, type DayForecast } from "@/lib/weather";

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

function makeData(): AppData {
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
    weatherThresholds: DEFAULT_WEATHER_THRESHOLDS,
    language: "ar",
    theme: "dark",
  };
}

interface DaySpec {
  tmax: number;
  tmin: number;
  wind: number;
  gust: number;
  rain: number;
  visKm: number;
}

function fmtMediumFor(key: string) {
  return new Intl.DateTimeFormat("ar-TN", {
    dateStyle: "medium",
    timeZone: "Africa/Tunis",
  }).format(new Date(`${key}T12:00:00+01:00`));
}

/** Opens the custom date sheet and taps the given calendar day. */
async function pickDateViaSheet(key: string) {
  fireEvent.click(screen.getByLabelText(t("ar", "weatherPickDate")));
  fireEvent.click(await screen.findByRole("button", { name: fmtMediumFor(key) }));
}

function fmtDateFor(key: string) {
  return new Intl.DateTimeFormat("ar-TN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "Africa/Tunis",
  }).format(new Date(`${key}T12:00:00+01:00`));
}

function payloadFor(spec: DaySpec[], daysCount = 7, startDay = 13) {
  const dates = Array.from({ length: daysCount }, (_, i) => {
    const d = new Date(Date.UTC(2026, 11, startDay + i));
    return d.toISOString().slice(0, 10);
  });
  const pick = (i: number, key: keyof DaySpec) => spec[Math.min(i, spec.length - 1)]![key];
  const hourlyTime: string[] = [];
  const hourlyVis: number[] = [];
  const hourlyCloud: number[] = [];
  dates.forEach((date, di) => {
    for (let h = 0; h < 24; h++) {
      hourlyTime.push(`${date}T${String(h).padStart(2, "0")}:00`);
      // First hour carries the day's spec visibility (m), so the daily min matches visKm.
      hourlyVis.push(h === 0 ? pick(di, "visKm") * 1000 : 20000);
      hourlyCloud.push(40);
    }
  });
  // Day 1 visibility: the spec's visKm for the first day (min of the day).
  return {
    daily: {
      time: dates,
      temperature_2m_max: dates.map((_, i) => pick(i, "tmax")),
      temperature_2m_min: dates.map((_, i) => pick(i, "tmin")),
      wind_speed_10m_max: dates.map((_, i) => pick(i, "wind")),
      wind_gusts_10m_max: dates.map((_, i) => pick(i, "gust")),
      precipitation_sum: dates.map((_, i) => pick(i, "rain")),
      precipitation_probability_max: dates.map(() => 5),
      sunrise: dates.map((d) => `${d}T07:23`),
      sunset: dates.map((d) => `${d}T17:05`),
      sunshine_duration: dates.map(() => 27000),
    },
    hourly: {
      time: hourlyTime,
      visibility: hourlyVis,
      cloud_cover: hourlyCloud,
    },
  };
}

const tunisSpec: DaySpec[] = [
  { tmax: 24, tmin: 15, wind: 12.9, gust: 20, rain: 0, visKm: 20 },
  { tmax: 19, tmin: 12, wind: 15, gust: 25, rain: 0.5, visKm: 18 },
];
const sfaxSpec: DaySpec[] = [{ tmax: 30, tmin: 20, wind: 8, gust: 12, rain: 0, visKm: 25 }];

let ctx!: ReturnType<typeof useApp>;
function Probe() {
  ctx = useApp();
  return <span data-testid="ready">{String(ctx.ready)}</span>;
}

/** Asserts the detail card for daily maximum temperature shows the given value. */
async function expectTempMax(txt: string) {
  await waitFor(() => {
    const label = screen.queryByText(t("ar", "weatherTempMax"));
    expect(label?.closest("div")?.parentElement).toHaveTextContent(txt);
  });
}

async function renderWeather() {
  const utils = render(
    <AppProvider>
      <Probe />
      <WeatherPage />
    </AppProvider>,
  );
  await waitFor(() => expect(screen.getByTestId("ready")).toHaveTextContent("true"));
  return utils;
}

let fetchUrls: string[] = [];

beforeEach(() => {
  vi.clearAllMocks();
  // Pin "today" to 2026-12-13 in Africa/Tunis (11:00 UTC = 12:00 Tunis) so the
  // date-alignment tests are deterministic on any run date.
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-13T11:00:00Z"));
  localStorage.clear();
  fetchUrls = [];
  storeMocks.loadAppData.mockResolvedValue(makeData());
  storeMocks.listStoredFiles.mockResolvedValue([]);
  storeMocks.saveAppData.mockResolvedValue(undefined);
  storeMocks.saveStoredFiles.mockResolvedValue(undefined);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      fetchUrls.push(String(url));
      const payload = String(url).includes("34.7406")
        ? payloadFor(sfaxSpec)
        : payloadFor(tunisSpec);
      return { ok: true, status: 200, json: async () => payload };
    }),
  );
});

afterEach(() => {
  vi.useRealTimers();
});

describe("WeatherPage", () => {
  it("loads today's forecast for Tunis with verdict, details and moon", async () => {
    await renderWeather();
    await expectTempMax("24°");
    expect(screen.getByTestId("weather-verdict")).toHaveTextContent(t("ar", "weatherVerdictGood"));
    expect(screen.getAllByText(/km\/h/).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(t("ar", "weatherMoon"))).toBeTruthy();
    expect(fetchUrls[0]).toContain("latitude=36.8065");
    expect(fetchUrls[0]).toContain("forecast_days=16");
  });

  it("day strip button for tomorrow switches to the second forecast day", async () => {
    await renderWeather();
    await expectTempMax("24°");
    fireEvent.click(screen.getByRole("button", { name: fmtDateFor("2026-12-14") }));
    await expectTempMax("19°");
  });

  it("governorate selector refetches for the chosen governorate", async () => {
    await renderWeather();
    await expectTempMax("24°");
    fireEvent.click(screen.getByLabelText(t("ar", "weatherGovernorate")));
    fireEvent.change(await screen.findByLabelText(t("ar", "searchPlaceholder")), {
      target: { value: "صفاقس" },
    });
    fireEvent.click(await screen.findByRole("option", { name: "صفاقس" }));
    await expectTempMax("30°");
    expect(fetchUrls.some((u) => u.includes("latitude=34.7406"))).toBe(true);
  });

  it("7-day overview lists seven day rows that can be selected", async () => {
    await renderWeather();
    await expectTempMax("24°");
    const rows = await screen.findAllByText(/°–\d+°/);
    expect(rows.length).toBeGreaterThanOrEqual(7);
    fireEvent.click(rows[1]!);
    // Day 2 detail (19°) becomes the selected day's headline values.
    await expectTempMax("19°");
  });

  it("offline with a cached forecast shows cached data with its fetch date note", async () => {
    const cachedDay: DayForecast = {
      date: "2026-12-13",
      tempMaxC: 27,
      tempMinC: 18,
      windMaxKmh: 10,
      gustMaxKmh: 14,
      rainMm: 0,
      rainProbabilityPct: 0,
      visibilityMinKm: 25,
      cloudCoverPct: 20,
      sunrise: "2026-12-13T07:23",
      sunset: "2026-12-13T17:05",
      sunshineDurationSec: 27000,
    };
    putCachedForecast("gov-tunis", [cachedDay]);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network down");
      }),
    );
    await renderWeather();
    await expectTempMax("27°");
    expect(screen.getByText(new RegExp(t("ar", "weatherCachedNote")))).toBeTruthy();
    // A fresh (<12h) cache shows no staleness warning.
    expect(screen.queryByText(t("ar", "weatherStaleWarning"))).toBeNull();
  });

  it("editing a threshold in settings re-evaluates the verdict", async () => {
    await renderWeather();
    await expectTempMax("24°");
    expect(screen.getByTestId("weather-verdict")).toHaveTextContent(t("ar", "weatherVerdictGood"));

    fireEvent.click(screen.getByText(t("ar", "weatherThresholds")));
    const input = await screen.findByLabelText(t("ar", "weatherWindBad"));
    // Clearing a threshold field must not persist 0.
    fireEvent.change(input, { target: { value: "" } });
    await act(async () => {
      await Promise.resolve();
    });
    expect(ctx.data.weatherThresholds?.windBadKmh).toBe(50);
    fireEvent.change(input, { target: { value: "10" } });

    await act(async () => {
      await Promise.resolve();
    });
    expect(ctx.data.weatherThresholds?.windBadKmh).toBe(10);
    await waitFor(() =>
      expect(screen.getByTestId("weather-verdict")).toHaveTextContent(t("ar", "weatherVerdictBad")),
    );
  });

  it("today/tomorrow align to the real Tunis date and past days are dropped", async () => {
    // Payload starts yesterday (2026-12-12, 99°); today is the 13th (24°).
    const specPast: DaySpec[] = [
      { tmax: 99, tmin: 90, wind: 5, gust: 8, rain: 0, visKm: 20 },
      { tmax: 24, tmin: 15, wind: 12.9, gust: 20, rain: 0, visKm: 20 },
      { tmax: 19, tmin: 12, wind: 15, gust: 25, rain: 0.5, visKm: 18 },
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, status: 200, json: async () => payloadFor(specPast, 7, 12) })),
    );
    await renderWeather();
    await expectTempMax("24°");
    expect(screen.queryByText("99°")).toBeNull();
    // The past day is not offered in the strip at all.
    expect(screen.queryByRole("button", { name: fmtDateFor("2026-12-12") })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: fmtDateFor("2026-12-14") }));
    await expectTempMax("19°");
  });

  it("shows no data (never good) when today's date is missing from the forecast", async () => {
    // Payload starts tomorrow (2026-12-14); today (13th) is absent.
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => payloadFor(tunisSpec, 7, 14),
      })),
    );
    await renderWeather();
    expect((await screen.findAllByText(t("ar", "weatherNoData"))).length).toBeGreaterThan(0);
    expect(screen.getByTestId("weather-verdict")).toHaveTextContent(
      t("ar", "weatherVerdictUnknown"),
    );
    await expectTempMax("—");
  });

  it("warns clearly when cached data is older than 12 hours", async () => {
    const cachedDay: DayForecast = {
      date: "2026-12-13",
      tempMaxC: 27,
      tempMinC: 18,
      windMaxKmh: 10,
      gustMaxKmh: 14,
      rainMm: 0,
      rainProbabilityPct: 0,
      visibilityMinKm: 25,
      cloudCoverPct: 20,
      sunrise: "2026-12-13T07:23",
      sunset: "2026-12-13T17:05",
      sunshineDurationSec: 27000,
    };
    localStorage.setItem(
      "tiu-weather-cache-v3",
      JSON.stringify({
        byGovernorate: {
          "gov-tunis": { fetchedAt: Date.now() - 13 * 60 * 60 * 1000, days: [cachedDay] },
        },
      }),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network down");
      }),
    );
    await renderWeather();
    await expectTempMax("27°");
    expect(screen.getByText(t("ar", "weatherStaleWarning"))).toBeTruthy();
  });

  const spec16: DaySpec[] = [
    { tmax: 24, tmin: 15, wind: 12.9, gust: 20, rain: 0, visKm: 20 },
    { tmax: 19, tmin: 12, wind: 15, gust: 25, rain: 0.5, visKm: 18 },
    { tmax: 21, tmin: 13, wind: 10, gust: 16, rain: 0, visKm: 22 },
    { tmax: 26, tmin: 17, wind: 8, gust: 12, rain: 0, visKm: 25 },
  ];

  it("date picker spans today…+15 days and selecting a date syncs strip and details", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, status: 200, json: async () => payloadFor(spec16, 16, 13) })),
    );
    await renderWeather();
    await expectTempMax("24°");

    const picker = screen.getByLabelText(t("ar", "weatherPickDate"));
    expect(picker).toHaveTextContent(fmtMediumFor("2026-12-13"));
    // Horizontal strip offers all 16 horizon days.
    expect(document.querySelectorAll("[data-date]").length).toBe(16);

    // The sheet calendar bounds selection to today…today+15.
    fireEvent.click(picker);
    expect(await screen.findByRole("button", { name: fmtMediumFor("2026-12-12") })).toHaveProperty(
      "disabled",
      true,
    );
    expect(screen.getByRole("button", { name: fmtMediumFor("2026-12-29") })).toHaveProperty(
      "disabled",
      true,
    );
    fireEvent.click(screen.getByRole("button", { name: fmtMediumFor("2026-12-16") }));
    await expectTempMax("26°");
    await waitFor(() => expect(picker).toHaveTextContent(fmtMediumFor("2026-12-16")));
    expect(screen.getByRole("button", { name: fmtDateFor("2026-12-16") })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    // Strip click moves the picker too.
    fireEvent.click(screen.getByRole("button", { name: fmtDateFor("2026-12-15") }));
    await expectTempMax("21°");
    await waitFor(() => expect(picker).toHaveTextContent(fmtMediumFor("2026-12-15")));
  });

  it("7-day overview starts from the chosen date", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, status: 200, json: async () => payloadFor(spec16, 16, 13) })),
    );
    await renderWeather();
    await expectTempMax("24°");

    await pickDateViaSheet("2026-12-15");
    await expectTempMax("21°");

    const rows = screen.getAllByText(/°–\d+°/);
    expect(rows.length).toBeGreaterThanOrEqual(7);
    expect(rows[0]!.closest("button")).toHaveTextContent(fmtDateFor("2026-12-15"));
    // The full date stays visible on narrow phones (no truncation).
    const dateSpan = Array.from(rows[0]!.closest("button")!.querySelectorAll("span")).find(
      (s) => s.textContent === fmtDateFor("2026-12-15"),
    );
    expect(dateSpan?.className).not.toContain("truncate");
  });

  it("choosing a date beyond the returned forecast shows no data, never good", async () => {
    // Default mock returns 7 days (13th–19th); the 28th is picker-reachable but absent.
    await renderWeather();
    await expectTempMax("24°");

    await pickDateViaSheet("2026-12-28");
    expect((await screen.findAllByText(t("ar", "weatherNoData"))).length).toBeGreaterThan(0);
    expect(screen.getByTestId("weather-verdict")).toHaveTextContent(
      t("ar", "weatherVerdictUnknown"),
    );
    expect(screen.getByTestId("weather-verdict")).not.toHaveTextContent(
      t("ar", "weatherVerdictGood"),
    );
  });
});
