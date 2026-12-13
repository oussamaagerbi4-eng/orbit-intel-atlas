import React, { useEffect, useMemo, useState } from "react";
import {
  Cloud,
  CloudRain,
  Eye,
  Loader2,
  Moon,
  RotateCcw,
  SlidersHorizontal,
  Sun,
  Sunrise,
  Sunset,
  Thermometer,
  Wind,
} from "lucide-react";
import { useApp } from "@/context/AppContext";
import { t, type TranslationKey } from "@/lib/i18n";
import {
  DEFAULT_WEATHER_THRESHOLDS,
  GOVERNORATES,
  addDaysToKey,
  evaluateWeather,
  fetchGovernorateWeather,
  forecastForDate,
  getCachedForecast,
  getMoonInfo,
  isForecastStale,
  putCachedForecast,
  sanitizeThresholds,
  tunisTodayKey,
  upcomingDays,
  type DayForecast,
  type MoonPhaseKey,
  type WeatherReasonKey,
  type WeatherThresholds,
  type WeatherVerdictLevel,
} from "@/lib/weather";

type Mode = "today" | "tomorrow" | "week";

const fieldCls =
  "w-full glass rounded-xl px-3 py-2 text-sm outline-hidden focus:ring-2 focus:ring-accent-500/40";
const chipCls =
  "flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium glass transition-colors";
const activeChip = "ring-2 ring-accent-500/60 text-accent-500";

const VERDICT_BADGE: Record<WeatherVerdictLevel, string> = {
  bad: "bg-red-500/15 text-red-500 border-red-500/40",
  caution: "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/40",
  good: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/40",
  unknown: "bg-surface-500/10 text-surface-500 border-surface-500/30",
};
const VERDICT_DOT: Record<WeatherVerdictLevel, string> = {
  bad: "bg-red-500",
  caution: "bg-amber-500",
  good: "bg-emerald-500",
  unknown: "bg-surface-400",
};
const REASON_LABEL_KEYS: Record<WeatherReasonKey, TranslationKey> = {
  wind: "weatherReasonWind",
  gust: "weatherReasonGust",
  visibility: "weatherReasonVisibility",
  rain: "weatherReasonRain",
  tempHigh: "weatherReasonTempHigh",
  tempLow: "weatherReasonTempLow",
  missing: "weatherReasonMissing",
};
const MOON_PHASE_KEYS: Record<MoonPhaseKey, TranslationKey> = {
  new: "moonPhaseNew",
  waxingCrescent: "moonPhaseWaxingCrescent",
  firstQuarter: "moonPhaseFirstQuarter",
  waxingGibbous: "moonPhaseWaxingGibbous",
  full: "moonPhaseFull",
  waningGibbous: "moonPhaseWaningGibbous",
  lastQuarter: "moonPhaseLastQuarter",
  waningCrescent: "moonPhaseWaningCrescent",
};

const THRESHOLD_FIELDS: Array<{
  key: keyof WeatherThresholds;
  labelKey: TranslationKey;
  unit: string;
}> = [
  { key: "windBadKmh", labelKey: "weatherWindBad", unit: "km/h" },
  { key: "gustBadKmh", labelKey: "weatherGustBad", unit: "km/h" },
  { key: "visibilityBadKm", labelKey: "weatherVisibilityBad", unit: "km" },
  { key: "rainBadMm", labelKey: "weatherRainBad", unit: "mm" },
  { key: "windWarnKmh", labelKey: "weatherWindWarn", unit: "km/h" },
  { key: "gustWarnKmh", labelKey: "weatherGustWarn", unit: "km/h" },
  { key: "visibilityWarnKm", labelKey: "weatherVisibilityWarn", unit: "km" },
  { key: "rainWarnMm", labelKey: "weatherRainWarn", unit: "mm" },
  { key: "tempHighC", labelKey: "weatherTempHighLimit", unit: "°C" },
  { key: "tempLowC", labelKey: "weatherTempLowLimit", unit: "°C" },
];

function fmtNum(v: number | null, digits = 0): string {
  return v === null ? "—" : v.toFixed(digits);
}

export function WeatherPage() {
  const { data, mutate } = useApp();
  const lang = data.language;
  const locale = lang === "ar" ? "ar-TN" : "fr-FR";
  const thresholds = sanitizeThresholds(data.weatherThresholds);

  const [govId, setGovId] = useState(GOVERNORATES[0]!.id);
  const [mode, setMode] = useState<Mode>("today");
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [days, setDays] = useState<DayForecast[] | null>(
    () => getCachedForecast(GOVERNORATES[0]!.id)?.days ?? null,
  );
  const [fetchedAt, setFetchedAt] = useState<number | null>(
    () => getCachedForecast(GOVERNORATES[0]!.id)?.fetchedAt ?? null,
  );
  const [stale, setStale] = useState(false);
  const [loading, setLoading] = useState(false);
  const [showSettings, setShowSettings] = useState(false);

  const gov = GOVERNORATES.find((g) => g.id === govId) ?? GOVERNORATES[0]!;

  useEffect(() => {
    let cancelled = false;
    const cached = getCachedForecast(govId);
    if (cached) {
      setDays(cached.days);
      setFetchedAt(cached.fetchedAt);
      setStale(true);
    } else {
      setDays(null);
      setFetchedAt(null);
      setStale(false);
    }
    setLoading(true);
    void fetchGovernorateWeather(gov)
      .then((fresh) => {
        if (cancelled) return;
        setDays(fresh);
        setFetchedAt(Date.now());
        setStale(false);
        putCachedForecast(govId, fresh);
      })
      .catch(() => {
        if (cancelled) return;
        if (!cached) setDays(null); // keep cached days on screen when available
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [govId]);

  // Today/Tomorrow are anchored to the real Africa/Tunis calendar date, never
  // to the first entry of a (possibly stale) cached list. Past days are dropped.
  const todayKey = tunisTodayKey();
  const upcoming = useMemo(() => (days ? upcomingDays(days, todayKey) : []), [days, todayKey]);
  const selectedDay =
    mode === "today"
      ? forecastForDate(upcoming, todayKey)
      : mode === "tomorrow"
        ? forecastForDate(upcoming, addDaysToKey(todayKey, 1))
        : (upcoming[Math.min(selectedIdx, upcoming.length - 1)] ?? null);
  const cacheTooOld = stale && fetchedAt !== null && isForecastStale(fetchedAt, Date.now());
  const verdict = useMemo(
    () => evaluateWeather(selectedDay, thresholds),
    [selectedDay, thresholds],
  );
  const moon = useMemo(
    () => getMoonInfo(selectedDay?.date ?? todayKey, gov.lat, gov.lng),
    [selectedDay?.date, todayKey, gov.lat, gov.lng],
  );

  const fmtDate = (dateISO: string) =>
    new Intl.DateTimeFormat(locale, {
      weekday: "short",
      day: "numeric",
      month: "short",
      timeZone: "Africa/Tunis",
    }).format(new Date(`${dateISO}T12:00:00+01:00`));

  const fmtTime = (d: Date | null) =>
    d === null
      ? "—"
      : new Intl.DateTimeFormat(locale, {
          hour: "2-digit",
          minute: "2-digit",
          timeZone: "Africa/Tunis",
        }).format(d);

  const fmtSunshine = (sec: number | null) =>
    sec === null ? "—" : `${Math.floor(sec / 3600)}h ${Math.round((sec % 3600) / 60)}m`;

  const cards: Array<{ icon: React.ElementType; labelKey: TranslationKey; value: string }> = [
    {
      icon: Thermometer,
      labelKey: "weatherTempMax",
      value: selectedDay ? `${fmtNum(selectedDay.tempMaxC)}°` : "—",
    },
    {
      icon: Thermometer,
      labelKey: "weatherTempMin",
      value: selectedDay ? `${fmtNum(selectedDay.tempMinC)}°` : "—",
    },
    {
      icon: Wind,
      labelKey: "weatherWind",
      value: selectedDay ? `${fmtNum(selectedDay.windMaxKmh)} km/h` : "—",
    },
    {
      icon: Wind,
      labelKey: "weatherGusts",
      value: selectedDay ? `${fmtNum(selectedDay.gustMaxKmh)} km/h` : "—",
    },
    {
      icon: CloudRain,
      labelKey: "weatherRain",
      value: selectedDay
        ? `${fmtNum(selectedDay.rainMm, 1)} mm · ${fmtNum(selectedDay.rainProbabilityPct)}%`
        : "—",
    },
    {
      icon: Eye,
      labelKey: "weatherVisibility",
      value: selectedDay ? `${fmtNum(selectedDay.visibilityMinKm, 1)} km` : "—",
    },
    {
      icon: Cloud,
      labelKey: "weatherCloudCover",
      value: selectedDay ? `${fmtNum(selectedDay.cloudCoverPct)}%` : "—",
    },
    {
      icon: Sun,
      labelKey: "weatherSunshine",
      value: selectedDay ? fmtSunshine(selectedDay.sunshineDurationSec) : "—",
    },
    {
      icon: Sunrise,
      labelKey: "weatherSunrise",
      value: selectedDay?.sunrise?.slice(11, 16) ?? "—",
    },
    { icon: Sunset, labelKey: "weatherSunset", value: selectedDay?.sunset?.slice(11, 16) ?? "—" },
  ];

  const modes: Array<{ id: Mode; labelKey: TranslationKey }> = [
    { id: "today", labelKey: "weatherToday" },
    { id: "tomorrow", labelKey: "weatherTomorrow" },
    { id: "week", labelKey: "weatherWeek" },
  ];

  function setThreshold(key: keyof WeatherThresholds, raw: string) {
    // Clearing the field must not persist 0 (Number("") === 0).
    if (raw.trim() === "") return;
    const v = Number(raw);
    if (!Number.isFinite(v)) return;
    void mutate((d) => ({ ...d, weatherThresholds: { ...thresholds, [key]: v } }));
  }

  return (
    <div className="space-y-4 max-w-5xl mx-auto">
      {/* Controls */}
      <section className="glass rounded-2xl p-4 space-y-3">
        <div className="grid sm:grid-cols-[1fr_auto] gap-3 items-end">
          <label className="text-xs text-surface-400 block">
            {t(lang, "weatherGovernorate")}
            <select
              aria-label={t(lang, "weatherGovernorate")}
              className={`${fieldCls} mt-1`}
              value={govId}
              onChange={(e) => {
                setGovId(e.target.value);
                setSelectedIdx(0);
              }}
            >
              {GOVERNORATES.map((g) => (
                <option key={g.id} value={g.id}>
                  {lang === "ar" ? g.nameAr : g.nameFr}
                </option>
              ))}
            </select>
          </label>
          <div className="flex gap-1.5" role="group" aria-label={t(lang, "weatherWeek")}>
            {modes.map(({ id, labelKey }) => (
              <button
                key={id}
                onClick={() => setMode(id)}
                aria-pressed={mode === id}
                className={`${chipCls} ${mode === id ? activeChip : ""}`}
              >
                {t(lang, labelKey)}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-surface-400">
          <span>
            {lang === "ar" ? gov.nameAr : gov.nameFr}
            {selectedDay ? ` · ${fmtDate(selectedDay.date)}` : ""}
          </span>
          {loading && <Loader2 size={14} className="animate-spin" />}
          {fetchedAt !== null && (
            <span>
              {t(lang, "weatherUpdatedAt")}:{" "}
              {new Intl.DateTimeFormat(locale, {
                dateStyle: "medium",
                timeStyle: "short",
                timeZone: "Africa/Tunis",
              }).format(new Date(fetchedAt))}
              {stale ? ` · ${t(lang, "weatherCachedNote")}` : ""}
            </span>
          )}
          <button
            onClick={() => setShowSettings((v) => !v)}
            aria-expanded={showSettings}
            className="ms-auto flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium glass"
          >
            <SlidersHorizontal size={13} />
            {t(lang, "weatherThresholds")}
          </button>
        </div>
        {showSettings && (
          <div className="space-y-3 border-t border-surface-200/40 dark:border-surface-700/40 pt-3">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
              {THRESHOLD_FIELDS.map(({ key, labelKey, unit }) => (
                <label key={key} className="text-[11px] text-surface-400 block">
                  {t(lang, labelKey)} ({unit})
                  <input
                    type="number"
                    inputMode="decimal"
                    aria-label={t(lang, labelKey)}
                    className={`${fieldCls} mt-1`}
                    value={thresholds[key]}
                    onChange={(e) => setThreshold(key, e.target.value)}
                  />
                </label>
              ))}
            </div>
            <button
              onClick={() =>
                void mutate((d) => ({ ...d, weatherThresholds: { ...DEFAULT_WEATHER_THRESHOLDS } }))
              }
              className={`${chipCls}`}
            >
              <RotateCcw size={13} />
              {t(lang, "weatherResetThresholds")}
            </button>
          </div>
        )}
      </section>

      {cacheTooOld && (
        <section
          role="status"
          className="rounded-2xl border border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300 px-4 py-2.5 text-xs font-medium"
        >
          {t(lang, "weatherStaleWarning")}
        </section>
      )}

      {/* Selected-day detail (re-animates on governorate/day change; disabled under reduced-motion) */}
      <div
        key={`${gov.id}-${mode}-${selectedDay?.date ?? "none"}`}
        className="animate-fade-up space-y-4"
      >
        <section
          className={`rounded-2xl border p-4 flex flex-wrap items-center gap-3 ${VERDICT_BADGE[verdict.level]}`}
          data-testid="weather-verdict"
        >
          <span className="text-lg font-bold">
            {t(lang, `weatherVerdict${cap(verdict.level)}` as TranslationKey)}
          </span>
          {verdict.reasons.length > 0 && (
            <span className="flex flex-wrap gap-1.5">
              {verdict.reasons.map((r) => (
                <span
                  key={r}
                  className="px-2 py-0.5 rounded-full bg-black/10 dark:bg-white/10 text-[11px] font-medium"
                >
                  {t(lang, REASON_LABEL_KEYS[r])}
                </span>
              ))}
            </span>
          )}
          {!loading && !selectedDay && <span className="text-xs">{t(lang, "weatherNoData")}</span>}
        </section>

        <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {cards.map(({ icon: Icon, labelKey, value }) => (
            <div key={labelKey} className="glass rounded-2xl p-3.5">
              <div className="flex items-center gap-1.5 text-surface-400 text-[11px]">
                <Icon size={14} className="text-accent-500 shrink-0" />
                {t(lang, labelKey)}
              </div>
              <div className="mt-1.5 text-base font-bold" dir="ltr">
                {value}
              </div>
            </div>
          ))}
        </section>

        {/* Moon (computed locally, always available offline) */}
        <section className="glass rounded-2xl p-4">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Moon size={16} className="text-accent-500" />
            {t(lang, "weatherMoon")}
            <span className="text-surface-400 font-normal text-xs">
              {t(lang, MOON_PHASE_KEYS[moon.phase])} · {t(lang, "weatherIllumination")}{" "}
              {Math.round(moon.fraction * 100)}%
            </span>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-3 text-sm">
            <div>
              <span className="text-surface-400 text-xs block">{t(lang, "weatherMoonrise")}</span>
              <span className="font-semibold" dir="ltr">
                {fmtTime(moon.rise)}
              </span>
            </div>
            <div>
              <span className="text-surface-400 text-xs block">{t(lang, "weatherMoonset")}</span>
              <span className="font-semibold" dir="ltr">
                {fmtTime(moon.set)}
              </span>
            </div>
          </div>
        </section>
      </div>

      {/* 7-day overview */}
      {mode === "week" && upcoming.length > 0 && (
        <section className="space-y-2 animate-fade-up" key={`week-${gov.id}`}>
          {upcoming.map((d, i) => {
            const v = evaluateWeather(d, thresholds);
            return (
              <button
                key={d.date}
                onClick={() => setSelectedIdx(i)}
                aria-pressed={selectedDay?.date === d.date}
                className={`w-full glass rounded-xl px-3 py-2.5 flex items-center gap-3 text-start text-xs ${selectedDay?.date === d.date ? activeChip : ""}`}
              >
                <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${VERDICT_DOT[v.level]}`} />
                <span className="font-semibold min-w-0 flex-1 truncate">{fmtDate(d.date)}</span>
                <span dir="ltr" className="shrink-0">
                  {fmtNum(d.tempMinC)}°–{fmtNum(d.tempMaxC)}°
                </span>
                <span dir="ltr" className="shrink-0 text-surface-400">
                  {fmtNum(d.windMaxKmh)}km/h · {fmtNum(d.rainMm, 1)}mm
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold shrink-0 ${VERDICT_BADGE[v.level]}`}
                >
                  {t(lang, `weatherVerdict${cap(v.level)}` as TranslationKey)}
                </span>
              </button>
            );
          })}
        </section>
      )}

      <p className="text-[11px] text-surface-400">
        {t(lang, "weatherAttribution")}{" "}
        <a href="https://open-meteo.com/" target="_blank" rel="noreferrer" className="underline">
          open-meteo.com
        </a>
      </p>
    </div>
  );
}

function cap(level: WeatherVerdictLevel): string {
  return level.charAt(0).toUpperCase() + level.slice(1);
}
