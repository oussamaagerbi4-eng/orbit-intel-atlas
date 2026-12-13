import React from "react";
import { t, type Lang } from "@/lib/i18n";
import type { AreaUnitPreference, DistanceUnitPreference } from "@/lib/dataStore";
import { CustomSelect } from "@/components/CustomSelect";

/**
 * Shared distance/area unit selectors for Geo2D and Geo3D. Preferences are
 * stored on GeoSettings (survives reload/backup) and read by both screens, so
 * formatting stays consistent everywhere.
 */
export function MeasurementUnitSettings({
  lang,
  distanceUnit,
  areaUnit,
  onDistanceChange,
  onAreaChange,
}: {
  lang: Lang;
  distanceUnit: DistanceUnitPreference;
  areaUnit: AreaUnitPreference;
  onDistanceChange: (v: DistanceUnitPreference) => void;
  onAreaChange: (v: AreaUnitPreference) => void;
}) {
  const selectCls =
    "w-full glass rounded-xl px-3 py-2 text-sm outline-hidden focus:ring-2 focus:ring-accent-500/40 mt-1 flex items-center justify-between gap-2 cursor-pointer";
  return (
    <div className="space-y-2 border-t border-surface-200/40 dark:border-surface-700/40 pt-3">
      <p className="text-xs font-semibold text-surface-400">{t(lang, "measurementUnits")}</p>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs text-surface-400">
          {t(lang, "distanceUnit")}
          <CustomSelect
            lang={lang}
            ariaLabel={t(lang, "distanceUnit")}
            className={selectCls}
            value={distanceUnit}
            onChange={(v) => onDistanceChange(v as DistanceUnitPreference)}
            options={[
              { value: "auto", label: t(lang, "unitAuto") },
              { value: "m", label: t(lang, "unitMetres") },
              { value: "km", label: t(lang, "unitKilometres") },
            ]}
          />
        </label>
        <label className="text-xs text-surface-400">
          {t(lang, "areaUnit")}
          <CustomSelect
            lang={lang}
            ariaLabel={t(lang, "areaUnit")}
            className={selectCls}
            value={areaUnit}
            onChange={(v) => onAreaChange(v as AreaUnitPreference)}
            options={[
              { value: "auto", label: t(lang, "unitAuto") },
              { value: "m2", label: t(lang, "unitSquareMetres") },
              { value: "ha", label: t(lang, "unitHectares") },
              { value: "km2", label: t(lang, "unitSquareKilometres") },
            ]}
          />
        </label>
      </div>
    </div>
  );
}
