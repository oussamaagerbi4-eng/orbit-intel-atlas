import React from "react";
import { Plus } from "lucide-react";
import { GEO_COLORS } from "@/lib/geo";
import { t, type Lang } from "@/lib/i18n";

/**
 * Shared color picker: the fixed tactical palette plus a native color
 * input for arbitrary colors, styled as one more swatch. Used by the
 * Geo2D marker/shape modals and the Geo3D inspector.
 */
export function ColorRow({
  lang,
  value,
  onChange,
}: {
  lang: Lang;
  value: string;
  onChange: (c: string) => void;
}) {
  const safeValue = /^#[0-9a-fA-F]{6}$/.test(value) ? value : "#22d3ee";
  return (
    <div>
      <p className="text-xs text-surface-400 mb-1">{t(lang, "geoColor")}</p>
      <div className="flex flex-wrap gap-2">
        {GEO_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => onChange(c)}
            aria-label={c}
            aria-pressed={value === c}
            className={`w-7 h-7 rounded-full border-2 ${
              value === c ? "border-accent-500 ring-2 ring-accent-500/40" : "border-transparent"
            }`}
            style={{ background: c }}
          />
        ))}
        <label
          className="relative w-7 h-7 rounded-full border-2 border-dashed border-surface-400 overflow-hidden cursor-pointer"
          style={{ background: safeValue }}
          title={t(lang, "customColor")}
        >
          <Plus
            size={12}
            className="absolute inset-0 m-auto text-white drop-shadow"
            aria-hidden="true"
          />
          <input
            type="color"
            value={safeValue}
            aria-label={t(lang, "customColor")}
            onChange={(e) => onChange(e.target.value)}
            className="absolute inset-0 opacity-0 cursor-pointer"
          />
        </label>
      </div>
    </div>
  );
}
