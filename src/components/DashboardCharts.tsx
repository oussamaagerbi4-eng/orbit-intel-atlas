import { useEffect, useMemo, useState } from "react";
import { Activity, PieChart as PieIcon } from "lucide-react";
import { Bar, BarChart, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { t, type Lang, type TranslationKey } from "@/lib/i18n";
import {
  FILE_CATEGORY_ORDER,
  activityByDay,
  countByCategory,
  type FileCategory,
} from "@/lib/dashboardStats";

const CATEGORY_COLOR: Record<FileCategory, string> = {
  presentations: "#f59e0b",
  documents: "#10b981",
  spreadsheets: "#06b6d4",
  images: "#8b5cf6",
  archives: "#ef4444",
  other: "#64748b",
};

const CATEGORY_LABEL: Record<FileCategory, TranslationKey> = {
  presentations: "dashCatPresentations",
  documents: "dashCatDocuments",
  spreadsheets: "dashCatSpreadsheets",
  images: "dashCatImages",
  archives: "dashCatArchives",
  other: "dashCatOther",
};

/** Animates 0 → value; renders the final value at once when reduced motion is preferred. */
export function AnimatedNumber({ value, duration = 800 }: { value: number; duration?: number }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const reduce =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce || value <= 0 || typeof requestAnimationFrame !== "function") {
      setShown(value);
      return;
    }
    let raf = 0;
    const startAt = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - startAt) / duration);
      setShown(Math.round(value * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);
  return <>{shown}</>;
}

export function DashboardCharts({
  files,
  activity,
  lang,
  now,
}: {
  files: Array<{ name: string }>;
  activity: Array<{ at: number }>;
  lang: Lang;
  now: number;
}) {
  const locale = lang === "ar" ? "ar-u-nu-latn" : "fr";
  const byCategory = useMemo(() => countByCategory(files), [files]);
  const donut = FILE_CATEGORY_ORDER.filter((c) => byCategory[c] > 0).map((c) => ({
    key: c,
    name: t(lang, CATEGORY_LABEL[c]),
    value: byCategory[c],
    color: CATEGORY_COLOR[c],
  }));
  const weekly = useMemo(() => activityByDay(activity, 7, now), [activity, now]);
  const weeklyData = weekly.map((b) => ({
    label: new Date(b.day).toLocaleDateString(locale, { weekday: "short" }),
    count: b.count,
  }));
  const weeklyTotal = weekly.reduce((acc, b) => acc + b.count, 0);
  const pct = (n: number) => (files.length > 0 ? Math.round((n / files.length) * 100) : 0);

  return (
    <div className="grid lg:grid-cols-2 gap-5" data-testid="dashboard-charts">
      <div className="glass rounded-2xl p-5">
        <h3 className="font-semibold text-sm mb-3 flex items-center gap-2">
          <PieIcon size={16} className="text-accent-500" />
          {t(lang, "dashFilesByType")}
        </h3>
        {donut.length === 0 ? (
          <p className="text-sm text-surface-400 py-10 text-center">{t(lang, "dashNoData")}</p>
        ) : (
          <div className="flex items-center gap-4">
            <div className="relative h-40 w-40 shrink-0" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={donut}
                    dataKey="value"
                    nameKey="name"
                    innerRadius="62%"
                    outerRadius="92%"
                    paddingAngle={2}
                    stroke="none"
                  >
                    {donut.map((d) => (
                      <Cell key={d.key} fill={d.color} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                <span className="font-mono tabular-nums text-2xl font-extrabold">
                  {files.length}
                </span>
                <span className="text-[10px] text-surface-400">{t(lang, "totalFiles")}</span>
              </div>
            </div>
            <ul className="flex-1 space-y-1.5 min-w-0">
              {donut.map((d) => (
                <li key={d.key} className="flex items-center gap-2 text-xs">
                  <span
                    className="h-2.5 w-2.5 rounded-sm shrink-0"
                    style={{ backgroundColor: d.color }}
                  />
                  <span className="flex-1 truncate">{d.name}</span>
                  <span className="font-mono font-semibold tabular-nums" dir="ltr">
                    {d.value}
                  </span>
                  <span
                    className="w-9 text-end text-[10px] text-surface-400 font-mono tabular-nums"
                    dir="ltr"
                  >
                    {pct(d.value)}%
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="glass rounded-2xl p-5">
        <h3 className="font-semibold text-sm mb-1 flex items-center gap-2">
          <Activity size={16} className="text-accent-500" />
          {t(lang, "dashWeeklyActivity")}
        </h3>
        <p className="text-[11px] text-surface-400 mb-3">
          {t(lang, "dashTotalOps")}:{" "}
          <span className="font-mono font-semibold" dir="ltr">
            {weeklyTotal}
          </span>
        </p>
        {weeklyTotal === 0 ? (
          <p className="text-sm text-surface-400 py-10 text-center">{t(lang, "dashNoData")}</p>
        ) : (
          <div className="h-36" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={weeklyData} margin={{ top: 4, right: 4, left: 4, bottom: 0 }}>
                <XAxis
                  dataKey="label"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 10, fill: "#94a3b8" }}
                />
                <Tooltip
                  cursor={{ fill: "rgba(6,182,212,0.08)" }}
                  formatter={(v: number) => [`${v} ${t(lang, "dashOperations")}`, ""]}
                />
                <Bar dataKey="count" fill="#06b6d4" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </div>
  );
}
