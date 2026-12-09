import React from "react";
import { t, type Lang } from "@/lib/i18n";
import type { AreaUnitPreference, DistanceUnitPreference } from "@/lib/dataStore";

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
    "w-full glass rounded-xl px-3 py-2 text-sm outline-hidden focus:ring-2 focus:ring-accent-500/40 mt-1";
  return (
    <div className="space-y-2 border-t border-surface-200/40 dark:border-surface-700/40 pt-3">
      <p className="text-xs font-semibold text-surface-400">{t(lang, "measurementUnits")}</p>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs text-surface-400">
          {t(lang, "distanceUnit")}
          <select
            aria-label={t(lang, "distanceUnit")}
            className={selectCls}
            value={distanceUnit}
            onChange={(e) => onDistanceChange(e.target.value as DistanceUnitPreference)}
          >
            <option value="auto">{t(lang, "unitAuto")}</option>
            <option value="m">{t(lang, "unitMetres")}</option>
            <option value="km">{t(lang, "unitKilometres")}</option>
          </select>
        </label>
        <label className="text-xs text-surface-400">
          {t(lang, "areaUnit")}
          <select
            aria-label={t(lang, "areaUnit")}
            className={selectCls}
            value={areaUnit}
            onChange={(e) => onAreaChange(e.target.value as AreaUnitPreference)}
          >
            <option value="auto">{t(lang, "unitAuto")}</option>
            <option value="m2">{t(lang, "unitSquareMetres")}</option>
            <option value="ha">{t(lang, "unitHectares")}</option>
            <option value="km2">{t(lang, "unitSquareKilometres")}</option>
          </select>
        </label>
      </div>
    </div>
  );
}
