import React, { useEffect, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { useAppOptional } from "@/context/AppContext";
import { t, type Lang } from "@/lib/i18n";
import { isValidDateKey, tunisTodayKey } from "@/lib/weather";
import { Sheet } from "./Sheet";

const DEFAULT_TRIGGER_CLS =
  "w-full glass rounded-xl px-3 py-2.5 text-sm outline-hidden focus:ring-2 focus:ring-accent-500/40 flex items-center justify-between gap-2 cursor-pointer";

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function keyOf(year: number, monthIdx: number, day: number): string {
  return `${year}-${pad2(monthIdx + 1)}-${pad2(day)}`;
}

function parseKey(key: string): { y: number; m: number; d: number } | null {
  if (!isValidDateKey(key)) return null;
  const [y, m, d] = key.split("-").map(Number);
  return { y: y!, m: m! - 1, d: d! };
}

/**
 * Custom date picker replacing native date inputs: a glass trigger field
 * opening a bottom Sheet with a month calendar. `min`/`max` (YYYY-MM-DD,
 * inclusive) bound selectable days; month navigation stops at the bounds.
 * An empty value shows the placeholder and offers a clear action.
 */
export function DatePickerSheet({
  value,
  onChange,
  ariaLabel,
  className,
  min,
  max,
  placeholder,
  lang: langProp,
}: {
  value: string;
  onChange: (value: string) => void;
  ariaLabel?: string;
  className?: string;
  min?: string;
  max?: string;
  placeholder?: string;
  lang?: Lang;
}) {
  const ctx = useAppOptional();
  const lang = langProp ?? ctx?.data.language ?? "ar";
  const locale = lang === "ar" ? "ar-TN" : "fr-FR";
  const [open, setOpen] = useState(false);
  const todayKey = tunisTodayKey();

  const initial = parseKey(value) ?? parseKey(min ?? "") ?? parseKey(todayKey)!;
  const [cursor, setCursor] = useState({ y: initial.y, m: initial.m });

  useEffect(() => {
    if (open) {
      const p = parseKey(value) ?? parseKey(min ?? "") ?? parseKey(todayKey)!;
      setCursor({ y: p.y, m: p.m });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const fmtMedium = (key: string) =>
    new Intl.DateTimeFormat(locale, {
      dateStyle: "medium",
      timeZone: "Africa/Tunis",
    }).format(new Date(`${key}T12:00:00+01:00`));

  const monthTitle = new Intl.DateTimeFormat(locale, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(cursor.y, cursor.m, 1)));

  const weekdayLabels = Array.from({ length: 7 }, (_, i) =>
    new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" }).format(
      new Date(Date.UTC(2024, 0, 1 + i)), // 2024-01-01 was a Monday
    ),
  );

  const firstOffset = (new Date(Date.UTC(cursor.y, cursor.m, 1)).getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(cursor.y, cursor.m + 1, 0)).getUTCDate();
  const cells: Array<string | null> = [
    ...Array.from({ length: firstOffset }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => keyOf(cursor.y, cursor.m, i + 1)),
  ];

  const cursorMonth = `${cursor.y}-${pad2(cursor.m + 1)}`;
  const canPrev = !min || cursorMonth > min.slice(0, 7);
  const canNext = !max || cursorMonth < max.slice(0, 7);

  function moveMonth(delta: number) {
    const d = new Date(Date.UTC(cursor.y, cursor.m + delta, 1));
    setCursor({ y: d.getUTCFullYear(), m: d.getUTCMonth() });
  }

  function pick(key: string) {
    onChange(key);
    setOpen(false);
  }

  return (
    <>
      <button
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className={className ?? DEFAULT_TRIGGER_CLS}
      >
        <span className="truncate">
          {isValidDateKey(value) ? fmtMedium(value) : (placeholder ?? t(lang, "selectDate"))}
        </span>
        <CalendarDays size={16} className="shrink-0 text-surface-400" />
      </button>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={ariaLabel ?? t(lang, "selectDate")}
        lang={lang}
      >
        <div className="flex items-center justify-between mb-2">
          <button
            type="button"
            aria-label={t(lang, "prev")}
            disabled={!canPrev}
            onClick={() => moveMonth(-1)}
            className="p-2 rounded-lg hover:bg-surface-200/60 dark:hover:bg-surface-800/60 disabled:opacity-30"
          >
            <ChevronLeft size={18} className="rtl:rotate-180" />
          </button>
          <span className="font-semibold text-sm">{monthTitle}</span>
          <button
            type="button"
            aria-label={t(lang, "next")}
            disabled={!canNext}
            onClick={() => moveMonth(1)}
            className="p-2 rounded-lg hover:bg-surface-200/60 dark:hover:bg-surface-800/60 disabled:opacity-30"
          >
            <ChevronRight size={18} className="rtl:rotate-180" />
          </button>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center">
          {weekdayLabels.map((label, i) => (
            <span key={i} className="text-[11px] text-surface-400 py-1">
              {label}
            </span>
          ))}
          {cells.map((key, i) =>
            key === null ? (
              <span key={`blank-${i}`} />
            ) : (
              <button
                key={key}
                type="button"
                aria-label={fmtMedium(key)}
                aria-pressed={key === value}
                disabled={(!!min && key < min) || (!!max && key > max)}
                onClick={() => pick(key)}
                className={`py-2 rounded-xl text-sm transition-colors disabled:opacity-25 ${
                  key === value
                    ? "bg-accent-500 text-white font-bold"
                    : "hover:bg-surface-200/60 dark:hover:bg-surface-800/60"
                } ${key === todayKey && key !== value ? "ring-2 ring-accent-500/60 font-semibold" : ""}`}
              >
                {Number(key.slice(8, 10))}
              </button>
            ),
          )}
        </div>
        {isValidDateKey(value) && (
          <button
            type="button"
            onClick={() => pick("")}
            className="mt-3 text-xs text-surface-400 underline"
          >
            {t(lang, "clear")}
          </button>
        )}
      </Sheet>
    </>
  );
}
