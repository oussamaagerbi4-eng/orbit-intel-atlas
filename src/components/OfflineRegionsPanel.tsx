import React, { useCallback, useEffect, useRef, useState } from "react";
import { Eye, EyeOff, FileUp, Loader2, Map, Trash2 } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { t } from "@/lib/i18n";
import { formatByteSize } from "@/lib/offlineTiles";
import {
  REGION_ATTRIBUTION,
  RegionImportError,
  deleteRegion,
  forgetRegionPMTiles,
  importRegionFile,
  importSatelliteFile,
  isRasterRegion,
  listRegions,
  satelliteAttributionForRegion,
  setRegionOpacity,
  setRegionVisible,
  type OfflineRegionMeta,
} from "@/lib/offlineRegions";
import { ConfirmDialog } from "@/components/ConfirmDialog";

const chipCls =
  "flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium glass transition-colors";

/**
 * "Regions / Régions" list: imports local vector .pmtiles archives, shows
 * each with name, size and zoom range, and offers show/hide and delete.
 * Storage/rendering live in `offlineRegions*` libs; this panel only owns
 * the list UI and notifies the maps via `onChanged` after every mutation.
 */
export function OfflineRegionsPanel({
  lang,
  onChanged,
  zoom,
}: {
  lang: "ar" | "fr";
  onChanged?: () => void;
  /** Current map zoom (for the satellite overzoom notice), if known. */
  zoom?: number | null;
}) {
  const { showToast } = useApp();
  const [regions, setRegions] = useState<OfflineRegionMeta[]>([]);
  const [importing, setImporting] = useState(false);
  const [satelliteImporting, setSatelliteImporting] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<OfflineRegionMeta | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const satelliteInputRef = useRef<HTMLInputElement>(null);
  const vectorRegions = regions.filter((r) => !isRasterRegion(r));
  const satelliteRegions = regions.filter((r) => isRasterRegion(r));

  const refresh = useCallback(async () => {
    setRegions(await listRegions());
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function onFiles(files: FileList | null) {
    if (!files?.length || importing) return;
    setImporting(true);
    let imported = 0;
    for (const file of Array.from(files)) {
      try {
        await importRegionFile(file);
        imported += 1;
      } catch (err) {
        const key =
          err instanceof RegionImportError && err.reason === "raster"
            ? "regionImportRaster"
            : "regionImportFailed";
        showToast(`${t(lang, key)}: ${file.name}`);
      }
    }
    setImporting(false);
    await refresh();
    if (imported > 0) {
      showToast(`${t(lang, "regionImported")}: ${imported}`);
      onChanged?.();
    }
  }

  async function onSatelliteFiles(files: FileList | null) {
    if (!files?.length || satelliteImporting) return;
    setSatelliteImporting(true);
    let importedSatellite = 0;
    for (const file of Array.from(files)) {
      try {
        await importSatelliteFile(file);
        importedSatellite += 1;
      } catch {
        showToast(`${t(lang, "satelliteImportFailed")}: ${file.name}`);
      }
    }
    setSatelliteImporting(false);
    await refresh();
    if (importedSatellite > 0) {
      showToast(`${t(lang, "regionImported")}: ${importedSatellite}`);
      onChanged?.();
    }
  }

  async function commitSatelliteOpacity(region: OfflineRegionMeta, percent: number) {
    await setRegionOpacity(region.id, percent / 100);
    await refresh();
    onChanged?.();
  }

  async function toggleVisible(region: OfflineRegionMeta) {
    await setRegionVisible(region.id, !region.visible);
    await refresh();
    onChanged?.();
  }

  async function confirmDelete() {
    const region = pendingDelete;
    if (!region) return;
    setPendingDelete(null);
    forgetRegionPMTiles(region.id);
    await deleteRegion(region.id);
    await refresh();
    onChanged?.();
  }

  return (
    <section className="glass rounded-2xl p-4" data-testid="offline-regions-panel">
      <h3 className="text-sm font-semibold mb-1 flex items-center gap-2">
        <Map size={15} className="text-accent-500" />
        {t(lang, "regionsTitle")} ({vectorRegions.length})
      </h3>
      <p className="text-[11px] text-surface-400 mb-3">{t(lang, "regionsHint")}</p>

      {vectorRegions.length === 0 ? (
        <p className="text-xs text-surface-400 py-2 text-center">{t(lang, "regionsEmpty")}</p>
      ) : (
        <ul className="space-y-2">
          {vectorRegions.map((r) => (
            <li key={r.id} data-testid={`region-row-${r.id}`} className="glass rounded-xl p-3">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 items-start">
                <div className="min-w-0">
                  <p
                    className={`text-sm font-medium truncate ${r.visible ? "" : "text-surface-400"}`}
                  >
                    {r.name}
                  </p>
                  <p className="text-[11px] text-surface-400 mt-0.5">
                    <span dir="ltr">
                      Z{r.minZoom}–Z{r.maxZoom}
                    </span>{" "}
                    · {formatByteSize(r.sizeBytes)}
                  </p>
                </div>
                <div className="flex gap-1 shrink-0">
                  <button
                    onClick={() => void toggleVisible(r)}
                    aria-pressed={r.visible}
                    aria-label={t(lang, r.visible ? "hide" : "show")}
                    className="p-1.5 text-surface-400 hover:text-accent-500"
                  >
                    {r.visible ? <Eye size={14} /> : <EyeOff size={14} />}
                  </button>
                  <button
                    onClick={() => setPendingDelete(r)}
                    className="p-1.5 text-surface-400 hover:text-red-500"
                    aria-label={t(lang, "delete")}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      <button
        onClick={() => inputRef.current?.click()}
        disabled={importing}
        className={`${chipCls} w-full mt-3 disabled:opacity-50`}
      >
        {importing ? <Loader2 size={13} className="animate-spin" /> : <FileUp size={13} />}
        {t(lang, "importRegion")}
      </button>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept=".pmtiles"
        className="hidden"
        data-testid="region-input"
        onChange={(e) => {
          void onFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <p className="text-[10px] text-surface-400 mt-2">{REGION_ATTRIBUTION}</p>

      <h4 className="text-sm font-semibold mt-5 mb-1">
        {t(lang, "satelliteTitle")} ({satelliteRegions.length})
      </h4>
      <p className="text-[11px] text-surface-400 mb-3">{t(lang, "satelliteHint")}</p>
      {satelliteRegions.length === 0 ? (
        <p className="text-xs text-surface-400 py-2 text-center">{t(lang, "satelliteEmpty")}</p>
      ) : (
        <ul className="space-y-2">
          {satelliteRegions.map((r) => (
            <SatelliteRow
              key={r.id}
              region={r}
              lang={lang}
              zoom={zoom ?? null}
              onToggle={() => void toggleVisible(r)}
              onDelete={() => setPendingDelete(r)}
              onCommitOpacity={(percent) => void commitSatelliteOpacity(r, percent)}
            />
          ))}
        </ul>
      )}
      <button
        onClick={() => satelliteInputRef.current?.click()}
        disabled={satelliteImporting}
        className={`${chipCls} w-full mt-3 disabled:opacity-50`}
      >
        {satelliteImporting ? <Loader2 size={13} className="animate-spin" /> : <FileUp size={13} />}
        {t(lang, "importSatellite")}
      </button>
      <input
        ref={satelliteInputRef}
        type="file"
        multiple
        accept=".pmtiles"
        className="hidden"
        data-testid="satellite-input"
        onChange={(e) => {
          void onSatelliteFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <p className="text-[10px] text-amber-600 dark:text-amber-400 mt-2 font-medium">
        {t(lang, "satelliteLicenseNc")}
      </p>

      <ConfirmDialog
        open={pendingDelete !== null}
        title={t(lang, "confirmDelete")}
        message={t(lang, "confirmDeleteItem")}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setPendingDelete(null)}
      />
    </section>
  );
}

function SatelliteRow({
  region,
  lang,
  zoom,
  onToggle,
  onDelete,
  onCommitOpacity,
}: {
  region: OfflineRegionMeta;
  lang: "ar" | "fr";
  zoom: number | null;
  onToggle: () => void;
  onDelete: () => void;
  onCommitOpacity: (percent: number) => void;
}) {
  const [opacity, setOpacity] = useState(Math.round((region.opacity ?? 1) * 100));
  useEffect(() => {
    setOpacity(Math.round((region.opacity ?? 1) * 100));
  }, [region.opacity]);
  const commit = () => {
    if (opacity !== Math.round((region.opacity ?? 1) * 100)) onCommitOpacity(opacity);
  };
  const overzoomed = zoom !== null && zoom > region.maxZoom;
  return (
    <li data-testid={`satellite-row-${region.id}`} className="glass rounded-xl p-3 space-y-2">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 items-start">
        <div className="min-w-0">
          <p className={`text-sm font-medium truncate ${region.visible ? "" : "text-surface-400"}`}>
            {region.name}
          </p>
          <p className="text-[11px] text-surface-400 mt-0.5">
            <span dir="ltr">
              Z{region.minZoom}–Z{region.maxZoom}
            </span>{" "}
            · {formatByteSize(region.sizeBytes)}
            {region.year ? <span dir="ltr"> · {region.year}</span> : null}
            {region.license ? <span dir="ltr"> · {region.license}</span> : null}
          </p>
          <p className="text-[10px] text-surface-400 mt-0.5">
            {satelliteAttributionForRegion(region)}
          </p>
        </div>
        <div className="flex gap-1 shrink-0">
          <button
            onClick={onToggle}
            aria-pressed={region.visible}
            aria-label={t(lang, region.visible ? "hide" : "show")}
            className="p-1.5 text-surface-400 hover:text-accent-500"
          >
            {region.visible ? <Eye size={14} /> : <EyeOff size={14} />}
          </button>
          <button
            onClick={onDelete}
            aria-label={t(lang, "delete")}
            className="p-1.5 text-surface-400 hover:text-red-500"
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>
      <label className="flex items-center gap-2 text-[11px] text-surface-400">
        <span className="shrink-0">{t(lang, "satelliteOpacity")}</span>
        <input
          type="range"
          min={0}
          max={100}
          value={opacity}
          aria-label={`${t(lang, "satelliteOpacity")}: ${region.name}`}
          onChange={(e) => setOpacity(Number(e.target.value))}
          onMouseUp={commit}
          onTouchEnd={commit}
          onBlur={commit}
          className="flex-1 accent-accent-500"
        />
        <span dir="ltr" className="shrink-0">
          {opacity}%
        </span>
      </label>
      {overzoomed && (
        <p role="status" className="text-[11px] text-amber-500">
          {t(lang, "satelliteOverzoomNotice")}
        </p>
      )}
    </li>
  );
}
