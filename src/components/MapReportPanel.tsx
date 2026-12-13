import React, { useEffect, useRef, useState } from "react";
import { Download, FileText, Loader2 } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { t, type TranslationKey } from "@/lib/i18n";
import { tunisTodayKey } from "@/lib/weather";
import { Modal } from "./Modal";
import {
  MapCaptureError,
  canvasToPdfBlob,
  canvasToPngBlob,
  composeReportCanvas,
  downloadBlob,
  ensureReportFonts,
  sanitizeMapReportSettings,
  type MapReportSettings,
  type MapReportToggleKey,
  type ReportScene,
} from "@/lib/mapReport";
import type { OverlayToggles } from "@/lib/mapReportCapture";

const TOGGLE_ROWS: Array<{ key: MapReportToggleKey; labelKey: TranslationKey }> = [
  { key: "showTitle", labelKey: "mapReportShowTitle" },
  { key: "showAuthor", labelKey: "mapReportShowAuthor" },
  { key: "showDateTime", labelKey: "mapReportShowDateTime" },
  { key: "showClassification", labelKey: "mapReportShowClassification" },
  { key: "showMarkers", labelKey: "mapReportShowMarkers" },
  { key: "showRoutes", labelKey: "mapReportShowRoutes" },
  { key: "showZones", labelKey: "mapReportShowZones" },
  { key: "showPointsTable", labelKey: "mapReportShowPointsTable" },
  { key: "showCoordinates", labelKey: "mapReportShowCoordinates" },
  { key: "showNotes", labelKey: "mapReportShowNotes" },
  { key: "showDistancesAreas", labelKey: "mapReportShowDistancesAreas" },
  { key: "showScaleBar", labelKey: "mapReportShowScaleBar" },
  { key: "showNorthArrow", labelKey: "mapReportShowNorthArrow" },
  { key: "showLegend", labelKey: "mapReportShowLegend" },
];

const TEXT_FIELDS: Array<{
  key: "title" | "author" | "classification";
  toggleKey: MapReportToggleKey;
  labelKey: TranslationKey;
}> = [
  { key: "title", toggleKey: "showTitle", labelKey: "mapReportTitleLabel" },
  { key: "author", toggleKey: "showAuthor", labelKey: "mapReportAuthorLabel" },
  {
    key: "classification",
    toggleKey: "showClassification",
    labelKey: "mapReportClassificationLabel",
  },
];

/**
 * Map report dialog: element switches with a live canvas preview, choices
 * persisted for next time, PNG/PDF export generated locally. If the map
 * tiles cannot be captured, a clear error is shown instead of a blank file.
 */
export function MapReportPanel({
  open,
  onClose,
  getScene,
}: {
  open: boolean;
  onClose: () => void;
  getScene: (toggles: OverlayToggles) => Promise<ReportScene>;
}) {
  const { data, mutate } = useApp();
  const lang = data.language;
  const locale = lang === "ar" ? "ar-TN" : "fr-FR";
  const [settings, setSettings] = useState<MapReportSettings>(() =>
    sanitizeMapReportSettings(data.mapReportSettings),
  );
  const [scene, setScene] = useState<ReportScene | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [errorKey, setErrorKey] = useState<TranslationKey | null>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const persistTimer = useRef<number | undefined>(undefined);
  const dirtyRef = useRef(false);

  // Sync from persisted settings on open (and when they finish loading while
  // open), unless the user has already edited them in this session.
  useEffect(() => {
    if (!open) {
      dirtyRef.current = false;
      return;
    }
    if (!dirtyRef.current) {
      setSettings(sanitizeMapReportSettings(data.mapReportSettings));
    }
  }, [open, data.mapReportSettings]);

  // Capture (or re-capture when the drawn-element toggles change).
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const toggles: OverlayToggles = {
      markers: settings.showMarkers,
      routes: settings.showRoutes,
      zones: settings.showZones,
    };
    const id = window.setTimeout(() => {
      setCapturing(true);
      setErrorKey(null);
      void getScene(toggles)
        .then((s) => {
          if (!cancelled) setScene(s);
        })
        .catch((err) => {
          if (!cancelled) {
            setScene(null);
            setErrorKey(err instanceof MapCaptureError ? "mapReportTilesError" : "mapReportFailed");
          }
        })
        .finally(() => {
          if (!cancelled) setCapturing(false);
        });
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, settings.showMarkers, settings.showRoutes, settings.showZones]);

  function persist(next: MapReportSettings, debounce = false) {
    const run = () =>
      void mutate((d) => ({ ...d, mapReportSettings: sanitizeMapReportSettings(next) }));
    if (!debounce) {
      run();
      return;
    }
    window.clearTimeout(persistTimer.current);
    persistTimer.current = window.setTimeout(run, 500);
  }

  function updateSettings(patch: Partial<MapReportSettings>, debounce = false) {
    dirtyRef.current = true;
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      persist(next, debounce);
      return next;
    });
  }

  function headerFor(s: MapReportSettings) {
    return {
      title: s.title.trim() || t(lang, "mapReport"),
      author: s.author,
      classification: s.classification,
      dateTime: new Intl.DateTimeFormat(locale, {
        dateStyle: "full",
        timeStyle: "short",
        timeZone: "Africa/Tunis",
      }).format(new Date()),
    };
  }

  // Live preview: recompose whenever settings or the captured scene change.
  // Redraws once bundled fonts arrive so canvas text uses Cairo/Inter.
  useEffect(() => {
    const canvas = previewRef.current;
    if (!open || !scene || !canvas) return;
    const draw = () => {
      try {
        composeReportCanvas(
          scene,
          {
            lang,
            settings,
            header: headerFor(settings),
            scale: Math.min(1, 760 / Math.max(1, scene.width)),
            tableTitle: t(lang, "mapReportPoints"),
            tableMoreLabel: t(lang, "mapReportMore"),
          },
          canvas,
        );
      } catch {
        /* preview is best-effort; export surfaces real errors */
      }
    };
    draw();
    void ensureReportFonts().then(draw);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, scene, settings, lang]);

  async function exportAs(kind: "png" | "pdf") {
    if (!scene) return;
    setExporting(true);
    setErrorKey(null);
    try {
      await ensureReportFonts();
      const canvas = composeReportCanvas(scene, {
        lang,
        settings,
        header: headerFor(settings),
        tableTitle: t(lang, "mapReportPoints"),
        tableMoreLabel: t(lang, "mapReportMore"),
      });
      const blob = kind === "png" ? await canvasToPngBlob(canvas) : await canvasToPdfBlob(canvas);
      await downloadBlob(blob, `map-report-${tunisTodayKey()}.${kind}`);
    } catch (err) {
      setErrorKey(err instanceof MapCaptureError ? "mapReportTilesError" : "mapReportFailed");
    } finally {
      setExporting(false);
    }
  }

  const textInputCls =
    "w-full glass rounded-xl px-3 py-2 text-sm outline-hidden focus:ring-2 focus:ring-accent-500/40";

  return (
    <Modal open={open} onClose={onClose} title={t(lang, "mapReport")} width="max-w-2xl">
      <div className="space-y-4">
        <div className="relative glass rounded-2xl overflow-hidden">
          {scene ? (
            <canvas
              ref={previewRef}
              className="w-full h-auto block"
              aria-label={t(lang, "mapReport")}
            />
          ) : (
            <div className="flex items-center justify-center gap-2 py-16 text-sm text-surface-400">
              {capturing && <Loader2 size={16} className="animate-spin" />}
              {t(lang, "mapReportPreparing")}
            </div>
          )}
          {capturing && scene && (
            <div className="absolute top-2 end-2">
              <Loader2 size={16} className="animate-spin text-accent-500" />
            </div>
          )}
        </div>

        {errorKey && (
          <p
            role="alert"
            className="rounded-xl border border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-400 px-3 py-2.5 text-xs font-medium"
          >
            {t(lang, errorKey)}
          </p>
        )}

        <div className="grid sm:grid-cols-2 gap-x-4 gap-y-1.5">
          {TOGGLE_ROWS.map(({ key, labelKey }) => {
            const on = settings[key];
            return (
              <div key={key} className="flex items-center justify-between gap-3 py-1">
                <span className="text-sm">{t(lang, labelKey)}</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={on}
                  aria-label={t(lang, labelKey)}
                  onClick={() => updateSettings({ [key]: !on } as Partial<MapReportSettings>)}
                  className={`relative w-11 h-6 rounded-full shrink-0 transition-colors ${
                    on ? "bg-accent-500" : "bg-surface-300 dark:bg-surface-700"
                  }`}
                >
                  <span
                    className={`absolute top-0.5 start-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                      on ? "translate-x-5 rtl:-translate-x-5" : "translate-x-0"
                    }`}
                  />
                </button>
              </div>
            );
          })}
        </div>

        <div className="grid sm:grid-cols-3 gap-2">
          {TEXT_FIELDS.filter((f) => settings[f.toggleKey]).map(({ key, labelKey }) => (
            <label key={key} className="text-xs text-surface-400 block">
              {t(lang, labelKey)}
              <input
                value={settings[key]}
                onChange={(e) =>
                  updateSettings({ [key]: e.target.value } as Partial<MapReportSettings>, true)
                }
                aria-label={t(lang, labelKey)}
                className={`${textInputCls} mt-1`}
              />
            </label>
          ))}
        </div>

        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm rounded-lg border border-surface-300 dark:border-surface-700 hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors"
          >
            {t(lang, "cancel")}
          </button>
          <button
            type="button"
            disabled={!scene || exporting}
            onClick={() => void exportAs("png")}
            className="px-4 py-2 text-sm rounded-lg bg-accent-600 hover:bg-accent-700 text-white disabled:opacity-50 flex items-center gap-1.5"
          >
            <Download size={15} />
            {t(lang, "mapReportPng")}
          </button>
          <button
            type="button"
            disabled={!scene || exporting}
            onClick={() => void exportAs("pdf")}
            className="px-4 py-2 text-sm rounded-lg bg-red-600 hover:bg-red-700 text-white disabled:opacity-50 flex items-center gap-1.5"
          >
            <FileText size={15} />
            {t(lang, "mapReportPdf")}
          </button>
        </div>
      </div>
    </Modal>
  );
}
