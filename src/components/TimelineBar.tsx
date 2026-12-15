import React from "react";
import { ChevronLeft, ChevronRight, History } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { t } from "@/lib/i18n";
import type { TimelineSettings } from "@/lib/dataStore";
import { tunisTodayKey } from "@/lib/weather";

function currentYear(): number {
  return Number(tunisTodayKey().slice(0, 4));
}

function resolveTimeline(timeline: TimelineSettings | undefined): TimelineSettings {
  return timeline ?? { enabled: false, year: currentYear(), month: null, showUndated: true };
}

/**
 * Optional timeline filter for dated markers (January–December with year
 * selection), shown at the top of the Layer Manager in both Geo2D and
 * Geo3D. Off by default; enabling it only filters rendering (map, manager
 * rendering and map report) — stored data is never modified. Undated
 * markers stay visible unless the separate "show undated" switch is off.
 * The chosen year/month are remembered in GeoSettings across sessions.
 */
export function TimelineBar() {
  const { data, mutate } = useApp();
  const lang = data.language;
  const locale = lang === "ar" ? "ar-TN" : "fr-FR";
  const timeline = resolveTimeline(data.geoSettings.timeline);

  function update(patch: Partial<TimelineSettings>) {
    void mutate((d) => ({
      ...d,
      geoSettings: {
        ...d.geoSettings,
        timeline: { ...resolveTimeline(d.geoSettings.timeline), ...patch },
      },
    }));
  }

  const monthNames = Array.from({ length: 12 }, (_, i) =>
    new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" }).format(
      new Date(Date.UTC(2026, i, 1)),
    ),
  );

  return (
    <div className="pb-3 mb-3 border-b border-surface-200/40 dark:border-surface-700/40">
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-semibold flex items-center gap-1.5">
          <History size={13} className="text-accent-500" />
          {t(lang, "timeline")}
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={timeline.enabled}
          aria-label={t(lang, "timeline")}
          onClick={() => update({ enabled: !timeline.enabled })}
          className={`relative w-11 h-6 rounded-full shrink-0 transition-colors ${
            timeline.enabled ? "bg-accent-500" : "bg-surface-300 dark:bg-surface-700"
          }`}
        >
          <span
            className={`absolute top-0.5 start-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
              timeline.enabled ? "translate-x-5 rtl:-translate-x-5" : "translate-x-0"
            }`}
          />
        </button>
      </div>

      {timeline.enabled && (
        <div className="mt-2 space-y-2">
          <div className="flex items-center justify-between">
            <button
              type="button"
              aria-label={t(lang, "previousYear")}
              onClick={() => update({ year: timeline.year - 1 })}
              className="p-1.5 rounded-lg text-surface-400 hover:text-accent-500 hover:bg-surface-200/60 dark:hover:bg-surface-800/60"
            >
              <ChevronLeft size={15} className="rtl:rotate-180" />
            </button>
            <span className="text-sm font-bold" dir="ltr">
              {timeline.year}
            </span>
            <button
              type="button"
              aria-label={t(lang, "nextYear")}
              onClick={() => update({ year: timeline.year + 1 })}
              className="p-1.5 rounded-lg text-surface-400 hover:text-accent-500 hover:bg-surface-200/60 dark:hover:bg-surface-800/60"
            >
              <ChevronRight size={15} className="rtl:rotate-180" />
            </button>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {monthNames.map((name, i) => {
              const month = i + 1;
              const active = timeline.month === month;
              return (
                <button
                  key={month}
                  type="button"
                  aria-pressed={active}
                  onClick={() => update({ month: active ? null : month })}
                  className={`px-1 py-1.5 rounded-lg text-[11px] transition-colors ${
                    active
                      ? "bg-accent-500/15 text-accent-600 dark:text-accent-400 font-semibold ring-2 ring-accent-500/50"
                      : "glass hover:bg-surface-200/60 dark:hover:bg-surface-800/60"
                  }`}
                >
                  {name}
                </button>
              );
            })}
          </div>
          {timeline.month === null && (
            <p className="text-[11px] text-surface-400 text-center">{t(lang, "timelineAllYear")}</p>
          )}
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs">{t(lang, "timelineShowUndated")}</span>
            <button
              type="button"
              role="switch"
              aria-checked={timeline.showUndated !== false}
              aria-label={t(lang, "timelineShowUndated")}
              onClick={() => update({ showUndated: timeline.showUndated === false })}
              className={`relative w-11 h-6 rounded-full shrink-0 transition-colors ${
                timeline.showUndated !== false
                  ? "bg-accent-500"
                  : "bg-surface-300 dark:bg-surface-700"
              }`}
            >
              <span
                className={`absolute top-0.5 start-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                  timeline.showUndated !== false
                    ? "translate-x-5 rtl:-translate-x-5"
                    : "translate-x-0"
                }`}
              />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
