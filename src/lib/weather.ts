import { TUNISIA_PLACES } from "@/lib/tunisiaData";
import { getMoonIllumination, getMoonTimes } from "suncalc";

/** One governorate forecast target (capital coordinates from the bundled places data). */
export interface GovernorateWeatherTarget {
  id: string;
  nameAr: string;
  nameFr: string;
  lat: number;
  lng: number;
}

/** Forecast horizon in days, today included (today … today+15 in Africa/Tunis). */
export const WEATHER_FORECAST_DAYS = 16;

/** The 24 Tunisian governorates, in the bundled places-data order. */
export const GOVERNORATES: GovernorateWeatherTarget[] = TUNISIA_PLACES.filter(
  (p) => p.kind === "governorate",
).map((p) => ({ id: p.id, nameAr: p.nameAr, nameFr: p.nameFr, lat: p.lat, lng: p.lng }));

export interface WeatherThresholds {
  windBadKmh: number;
  gustBadKmh: number;
  visibilityBadKm: number;
  rainBadMm: number;
  windWarnKmh: number;
  gustWarnKmh: number;
  visibilityWarnKm: number;
  rainWarnMm: number;
  tempHighC: number;
  tempLowC: number;
}

/** Defaults implement the approved verdict rules (bad ≥50 km/h wind/gust, vis <1 km, rain ≥20 mm; caution ≥30, <5 km, ≥2 mm, ≥40°C, ≤2°C). */
export const DEFAULT_WEATHER_THRESHOLDS: WeatherThresholds = {
  windBadKmh: 50,
  gustBadKmh: 50,
  visibilityBadKm: 1,
  rainBadMm: 20,
  windWarnKmh: 30,
  gustWarnKmh: 30,
  visibilityWarnKm: 5,
  rainWarnMm: 2,
  tempHighC: 40,
  tempLowC: 2,
};

/** Per-field validation for persisted thresholds: anything non-finite falls back to the default. */
export function sanitizeThresholds(value: unknown): WeatherThresholds {
  const out = { ...DEFAULT_WEATHER_THRESHOLDS };
  if (value && typeof value === "object") {
    const rec = value as Record<string, unknown>;
    (Object.keys(DEFAULT_WEATHER_THRESHOLDS) as Array<keyof WeatherThresholds>).forEach((k) => {
      const v = rec[k];
      if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
    });
  }
  return out;
}

export interface DayForecast {
  /** Local forecast date in Africa/Tunis, YYYY-MM-DD. */
  date: string;
  tempMaxC: number | null;
  tempMinC: number | null;
  windMaxKmh: number | null;
  gustMaxKmh: number | null;
  rainMm: number | null;
  rainProbabilityPct: number | null;
  /** Minimum hourly visibility of the day, converted to km. */
  visibilityMinKm: number | null;
  /** Mean hourly cloud cover of the day, percent. */
  cloudCoverPct: number | null;
  sunrise: string | null;
  sunset: string | null;
  sunshineDurationSec: number | null;
}

export type WeatherVerdictLevel = "bad" | "caution" | "good" | "unknown";
export type WeatherReasonKey =
  "wind" | "gust" | "visibility" | "rain" | "tempHigh" | "tempLow" | "missing";

export interface WeatherVerdict {
  level: WeatherVerdictLevel;
  reasons: WeatherReasonKey[];
}

/**
 * Judges one forecast day against the (editable) thresholds.
 * Precedence: any bad rule → "bad" with the bad reasons only; else any
 * caution rule → "caution" with the caution reasons only; else "good"
 * only when every safety-relevant field is present. Missing data can
 * never produce "good": if a required field is absent (and nothing worse
 * was detected from the fields that are present), the verdict is
 * "unknown" with the "missing" reason.
 */
export function evaluateWeather(
  day: DayForecast | null,
  thresholds: WeatherThresholds = DEFAULT_WEATHER_THRESHOLDS,
): WeatherVerdict {
  if (!day) return { level: "unknown", reasons: ["missing"] };
  const bad: WeatherReasonKey[] = [];
  const caution: WeatherReasonKey[] = [];
  if (day.windMaxKmh !== null && day.windMaxKmh >= thresholds.windBadKmh) bad.push("wind");
  else if (day.windMaxKmh !== null && day.windMaxKmh >= thresholds.windWarnKmh)
    caution.push("wind");
  if (day.gustMaxKmh !== null && day.gustMaxKmh >= thresholds.gustBadKmh) bad.push("gust");
  else if (day.gustMaxKmh !== null && day.gustMaxKmh >= thresholds.gustWarnKmh)
    caution.push("gust");
  if (day.visibilityMinKm !== null && day.visibilityMinKm < thresholds.visibilityBadKm)
    bad.push("visibility");
  else if (day.visibilityMinKm !== null && day.visibilityMinKm < thresholds.visibilityWarnKm)
    caution.push("visibility");
  if (day.rainMm !== null && day.rainMm >= thresholds.rainBadMm) bad.push("rain");
  else if (day.rainMm !== null && day.rainMm >= thresholds.rainWarnMm) caution.push("rain");
  if (day.tempMaxC !== null && day.tempMaxC >= thresholds.tempHighC) caution.push("tempHigh");
  if (day.tempMinC !== null && day.tempMinC <= thresholds.tempLowC) caution.push("tempLow");

  if (bad.length > 0) return { level: "bad", reasons: bad };
  if (caution.length > 0) return { level: "caution", reasons: caution };
  const requiredPresent =
    day.windMaxKmh !== null &&
    day.gustMaxKmh !== null &&
    day.visibilityMinKm !== null &&
    day.rainMm !== null &&
    day.tempMaxC !== null &&
    day.tempMinC !== null;
  if (!requiredPresent) return { level: "unknown", reasons: ["missing"] };
  return { level: "good", reasons: [] };
}

const OPEN_METEO_BASE = "https://api.open-meteo.com/v1/forecast";

/** Builds the Open-Meteo request URL for one governorate (16 days, Africa/Tunis). */
export function buildOpenMeteoUrl(target: GovernorateWeatherTarget): string {
  const params = new URLSearchParams({
    latitude: String(target.lat),
    longitude: String(target.lng),
    daily:
      "temperature_2m_max,temperature_2m_min,wind_speed_10m_max,wind_gusts_10m_max,precipitation_sum,precipitation_probability_max,sunrise,sunset,sunshine_duration",
    hourly: "visibility,cloud_cover",
    timezone: "Africa/Tunis",
    forecast_days: String(WEATHER_FORECAST_DAYS),
  });
  return `${OPEN_METEO_BASE}?${params.toString()}`;
}

interface OpenMeteoResponse {
  daily?: {
    time?: string[];
    temperature_2m_max?: Array<number | null>;
    temperature_2m_min?: Array<number | null>;
    wind_speed_10m_max?: Array<number | null>;
    wind_gusts_10m_max?: Array<number | null>;
    precipitation_sum?: Array<number | null>;
    precipitation_probability_max?: Array<number | null>;
    sunrise?: Array<string | null>;
    sunset?: Array<string | null>;
    sunshine_duration?: Array<number | null>;
  };
  hourly?: {
    time?: string[];
    visibility?: Array<number | null>;
    cloud_cover?: Array<number | null>;
  };
}

const num = (v: number | null | undefined): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;

/** Parses an Open-Meteo payload into per-day forecasts (visibility min converted m→km, cloud cover averaged per day). */
export function parseOpenMeteoForecast(json: unknown): DayForecast[] {
  const data = (json ?? {}) as OpenMeteoResponse;
  const daily = data.daily;
  const times = daily?.time ?? [];
  const hourlyByDay = new Map<string, { vis: number[]; cloud: number[] }>();
  const ht = data.hourly?.time ?? [];
  (data.hourly?.visibility ?? []).forEach((v, i) => {
    const dayKey = (ht[i] ?? "").slice(0, 10);
    if (!dayKey) return;
    const bucket = hourlyByDay.get(dayKey) ?? { vis: [], cloud: [] };
    if (typeof v === "number" && Number.isFinite(v)) bucket.vis.push(v / 1000);
    hourlyByDay.set(dayKey, bucket);
  });
  (data.hourly?.cloud_cover ?? []).forEach((v, i) => {
    const dayKey = (ht[i] ?? "").slice(0, 10);
    if (!dayKey) return;
    const bucket = hourlyByDay.get(dayKey) ?? { vis: [], cloud: [] };
    if (typeof v === "number" && Number.isFinite(v)) bucket.cloud.push(v);
    hourlyByDay.set(dayKey, bucket);
  });

  return times.map((date, i) => {
    const bucket = hourlyByDay.get(date);
    const visMin =
      bucket && bucket.vis.length > 0 ? Math.round(Math.min(...bucket.vis) * 10) / 10 : null;
    const cloudMean =
      bucket && bucket.cloud.length > 0
        ? Math.round(bucket.cloud.reduce((s, v) => s + v, 0) / bucket.cloud.length)
        : null;
    return {
      date,
      tempMaxC: num(daily?.temperature_2m_max?.[i]),
      tempMinC: num(daily?.temperature_2m_min?.[i]),
      windMaxKmh: num(daily?.wind_speed_10m_max?.[i]),
      gustMaxKmh: num(daily?.wind_gusts_10m_max?.[i]),
      rainMm: num(daily?.precipitation_sum?.[i]),
      rainProbabilityPct: num(daily?.precipitation_probability_max?.[i]),
      visibilityMinKm: visMin,
      cloudCoverPct: cloudMean,
      sunrise: daily?.sunrise?.[i] ?? null,
      sunset: daily?.sunset?.[i] ?? null,
      sunshineDurationSec: num(daily?.sunshine_duration?.[i]),
    };
  });
}

/** Fetches and parses the 16-day forecast for one governorate. Throws on HTTP/network failure. */
export async function fetchGovernorateWeather(
  target: GovernorateWeatherTarget,
  fetchFn: typeof fetch = fetch,
): Promise<DayForecast[]> {
  const res = await fetchFn(buildOpenMeteoUrl(target));
  if (!res.ok) throw new Error(`Open-Meteo request failed: ${res.status}`);
  return parseOpenMeteoForecast(await res.json());
}

// --- Offline cache (last fetched forecast per governorate, in localStorage) ---

// v3: v2 entries only held the old 7-day forecast, so they are intentionally
// invalidated rather than migrated to the 16-day horizon.
export const WEATHER_CACHE_KEY = "tiu-weather-cache-v3";
const CACHE_KEY = WEATHER_CACHE_KEY;

/** Cached forecasts older than this (12 h) must be flagged to the user. */
export const WEATHER_CACHE_MAX_AGE_MS = 12 * 60 * 60 * 1000;

export function isForecastStale(fetchedAt: number, now: number): boolean {
  return now - fetchedAt > WEATHER_CACHE_MAX_AGE_MS;
}

export interface WeatherCacheEntry {
  fetchedAt: number;
  days: DayForecast[];
}

interface WeatherCacheFile {
  byGovernorate: Record<string, WeatherCacheEntry>;
}

function readCacheFile(): WeatherCacheFile {
  try {
    if (typeof localStorage === "undefined") return { byGovernorate: {} };
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return { byGovernorate: {} };
    const parsed = JSON.parse(raw) as Partial<WeatherCacheFile>;
    return { byGovernorate: parsed.byGovernorate ?? {} };
  } catch {
    return { byGovernorate: {} };
  }
}

export function getCachedForecast(governorateId: string): WeatherCacheEntry | null {
  return readCacheFile().byGovernorate[governorateId] ?? null;
}

export function putCachedForecast(governorateId: string, days: DayForecast[]): void {
  try {
    if (typeof localStorage === "undefined") return;
    const file = readCacheFile();
    file.byGovernorate[governorateId] = { fetchedAt: Date.now(), days };
    localStorage.setItem(CACHE_KEY, JSON.stringify(file));
  } catch {
    /* storage full/blocked: cache is best-effort only */
  }
}

// --- Date alignment (Africa/Tunis calendar) ---

/** Current calendar date in Africa/Tunis as YYYY-MM-DD. */
export function tunisTodayKey(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis" }).format(now);
}

/** Adds whole days to a YYYY-MM-DD key (UTC noon arithmetic, timezone-safe). */
export function addDaysToKey(dateKey: string, days: number): string {
  const d = new Date(`${dateKey}T12:00:00Z`);
  if (!Number.isFinite(d.getTime())) return dateKey;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Drops forecast days before todayKey (ISO keys compare lexicographically). */
export function upcomingDays(days: DayForecast[], todayKey: string): DayForecast[] {
  return days.filter((d) => d.date >= todayKey);
}

/** True when key is a real calendar date in YYYY-MM-DD form. */
export function isValidDateKey(key: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
  const d = new Date(`${key}T12:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === key;
}

/**
 * Clamps a chosen date key into [todayKey, todayKey + maxDays - 1].
 * Invalid or past values fall back to todayKey; future overflow to the max.
 */
export function clampDateKey(
  dateKey: string,
  todayKey: string,
  maxDays: number = WEATHER_FORECAST_DAYS,
): string {
  if (!isValidDateKey(dateKey) || dateKey < todayKey) return todayKey;
  const maxKey = addDaysToKey(todayKey, maxDays - 1);
  return dateKey > maxKey ? maxKey : dateKey;
}

/** `count` consecutive date keys starting at startKey. */
export function dateKeysRange(startKey: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => addDaysToKey(startKey, i));
}

/** The forecast for an exact date key, or null when that date is absent. */
export function forecastForDate(days: DayForecast[] | null, dateKey: string): DayForecast | null {
  return days?.find((d) => d.date === dateKey) ?? null;
}

// --- Moon (computed locally with SunCalc; no network needed) ---

export type MoonPhaseKey =
  | "new"
  | "waxingCrescent"
  | "firstQuarter"
  | "waxingGibbous"
  | "full"
  | "waningGibbous"
  | "lastQuarter"
  | "waningCrescent";

export interface MoonInfo {
  /** Illuminated fraction 0..1. */
  fraction: number;
  phase: MoonPhaseKey;
  rise: Date | null;
  set: Date | null;
}

const PHASE_KEYS: MoonPhaseKey[] = [
  "new",
  "waxingCrescent",
  "firstQuarter",
  "waxingGibbous",
  "full",
  "waningGibbous",
  "lastQuarter",
  "waningCrescent",
];

/** Moon phase/times for a YYYY-MM-DD date at a governorate (evaluated at local noon). */
export function getMoonInfo(dateISO: string, lat: number, lng: number): MoonInfo {
  const noon = new Date(`${dateISO}T12:00:00+01:00`);
  const illum = getMoonIllumination(noon);
  const times = getMoonTimes(noon, lat, lng);
  const valid = (d: Date | undefined | null): Date | null =>
    d instanceof Date && Number.isFinite(d.getTime()) ? d : null;
  const phase: MoonPhaseKey = PHASE_KEYS[Math.round(illum.phase * 8) % 8]!;
  return {
    fraction: Math.min(1, Math.max(0, illum.fraction)),
    phase,
    rise: valid(times.rise),
    set: valid(times.set),
  };
}
