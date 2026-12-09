import React, { useMemo, useState } from "react";
import type { Lang } from "@/lib/i18n";
import { t } from "@/lib/i18n";
import { formatDistance } from "@/lib/geo";
import { profileStats, type ProfileSample } from "@/lib/elevation";
import type { DistanceUnitPreference } from "@/lib/dataStore";

const W = 320;
const H = 120;
const PAD = { l: 34, r: 8, t: 8, b: 16 };

/** Elevation chart (Google Earth style). Touch or move over it to track the point on the map. */
export function ElevationProfile({
  lang,
  samples,
  onHover,
  distanceUnit = "auto",
}: {
  lang: Lang;
  samples: ProfileSample[];
  onHover: (s: ProfileSample | null) => void;
  distanceUnit?: DistanceUnitPreference;
}) {
  const [active, setActive] = useState<number | null>(null);
  const known = useMemo(() => samples.filter((s) => s.ele !== null), [samples]);
  const stats = useMemo(() => profileStats(samples), [samples]);

  if (!stats || known.length < 2) {
    return <p className="text-xs text-red-500">{t(lang, "g3NoElevation")}</p>;
  }

  const total = samples[samples.length - 1]!.dist || 1;
  const span = Math.max(1, stats.max - stats.min);
  const x = (d: number) => PAD.l + (d / total) * (W - PAD.l - PAD.r);
  const y = (e: number) => PAD.t + (1 - (e - stats.min) / span) * (H - PAD.t - PAD.b);
  const pts = known.map((s) => `${x(s.dist).toFixed(1)},${y(s.ele!).toFixed(1)}`);
  const line = `M${pts.join("L")}`;
  const area = `${line}L${x(known[known.length - 1]!.dist).toFixed(1)},${H - PAD.b}L${x(known[0]!.dist).toFixed(1)},${H - PAD.b}Z`;
  const cur = active !== null ? samples[active] : null;

  function pick(clientX: number, rect: DOMRect) {
    const ratio = Math.min(
      1,
      Math.max(0, ((clientX - rect.left) / rect.width) * W - PAD.l) / (W - PAD.l - PAD.r),
    );
    const target = ratio * total;
    let best = 0;
    for (let i = 0; i < samples.length; i++) {
      if (Math.abs(samples[i]!.dist - target) < Math.abs(samples[best]!.dist - target)) best = i;
    }
    if (samples[best]!.ele === null) return;
    setActive(best);
    onHover(samples[best]!);
  }

  const m = (v: number) => `${Math.round(v)} m`;
  return (
    <div data-testid="elevation-profile" dir="ltr">
      <div className="grid grid-cols-5 gap-1 text-center mb-2" dir={lang === "ar" ? "rtl" : "ltr"}>
        {[
          [t(lang, "g3Length"), formatDistance(stats.length, lang, distanceUnit)],
          [t(lang, "g3Min"), m(stats.min)],
          [t(lang, "g3Max"), m(stats.max)],
          [t(lang, "g3Gain"), `+${Math.round(stats.gain)}`],
          [t(lang, "g3Loss"), `−${Math.round(stats.loss)}`],
        ].map(([label, value]) => (
          <div key={label} className="glass rounded-lg py-1.5 px-1">
            <p className="text-[9px] text-surface-400 leading-tight">{label}</p>
            <p className="text-[11px] font-semibold text-accent-500 leading-tight mt-0.5">
              {value}
            </p>
          </div>
        ))}
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full touch-none select-none"
        onPointerDown={(e) => pick(e.clientX, e.currentTarget.getBoundingClientRect())}
        onPointerMove={(e) =>
          (e.buttons || e.pointerType === "mouse") &&
          pick(e.clientX, e.currentTarget.getBoundingClientRect())
        }
        onPointerLeave={() => {
          setActive(null);
          onHover(null);
        }}
        role="img"
        aria-label={t(lang, "g3Profile")}
      >
        <path d={area} fill="#22d3ee" opacity="0.18" />
        <path d={line} fill="none" stroke="#22d3ee" strokeWidth="2" strokeLinejoin="round" />
        {[stats.min, stats.max].map((e) => (
          <g key={e}>
            <line
              x1={PAD.l}
              x2={W - PAD.r}
              y1={y(e)}
              y2={y(e)}
              stroke="currentColor"
              opacity="0.12"
              strokeDasharray="3 3"
            />
            <text
              x={PAD.l - 4}
              y={y(e) + 3}
              textAnchor="end"
              fontSize="9"
              fill="currentColor"
              opacity="0.6"
            >
              {Math.round(e)}
            </text>
          </g>
        ))}
        {cur && cur.ele !== null && (
          <g>
            <line
              x1={x(cur.dist)}
              x2={x(cur.dist)}
              y1={PAD.t}
              y2={H - PAD.b}
              stroke="#f59e0b"
              strokeWidth="1"
            />
            <circle
              cx={x(cur.dist)}
              cy={y(cur.ele)}
              r="4"
              fill="#f59e0b"
              stroke="#0b1220"
              strokeWidth="1.5"
            />
            <text
              x={Math.min(W - 60, Math.max(PAD.l, x(cur.dist) + 6))}
              y={PAD.t + 9}
              fontSize="10"
              fontWeight="600"
              fill="#f59e0b"
            >
              {`${Math.round(cur.ele)} m · ${formatDistance(cur.dist, lang, distanceUnit)}`}
            </text>
          </g>
        )}
      </svg>
    </div>
  );
}
