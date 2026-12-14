import React, { useRef, useState } from "react";
import { Camera, Image as ImageIcon, Loader2, Trash2 } from "lucide-react";
import { useAppOptional } from "@/context/AppContext";
import { t, type Lang, type TranslationKey } from "@/lib/i18n";
import { storeMarkerPhoto, type MarkerPhotoError } from "@/lib/markerPhotos";
import { useMarkerPhotoUrl } from "./useMarkerPhotoUrl";

const ERROR_KEYS: Record<MarkerPhotoError, TranslationKey> = {
  "too-large": "photoTooLarge",
  "unsupported-type": "photoUnsupportedType",
  failed: "photoSaveFailed",
};

const btnCls =
  "flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium glass transition-colors";

/**
 * Photo attachment control for a marker: gallery picker + camera capture,
 * current-photo preview, change (re-pick) and remove. Storage is delegated
 * to storeMarkerPhoto (local IndexedDB only, 8MB cap, MIME-validated);
 * the parent owns persisting the resulting photoId on the bookmark and
 * cleaning up the previous blob when it becomes unused.
 */
export function MarkerPhotoPicker({
  photoId,
  onChange,
  lang: langProp,
}: {
  photoId?: string | undefined;
  onChange: (photoId: string | undefined) => void;
  lang?: Lang;
}) {
  const ctx = useAppOptional();
  const lang = langProp ?? ctx?.data.language ?? "ar";
  const previewUrl = useMarkerPhotoUrl(photoId);
  const galleryRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [errorKey, setErrorKey] = useState<TranslationKey | null>(null);

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setErrorKey(null);
    const result = await storeMarkerPhoto(file);
    setBusy(false);
    if (!result.ok) {
      setErrorKey(ERROR_KEYS[result.reason]);
      return;
    }
    onChange(result.photoId);
  }

  return (
    <div>
      <p className="text-xs text-surface-400 mb-1">{t(lang, "markerPhoto")}</p>
      {photoId &&
        (previewUrl ? (
          <img
            src={previewUrl}
            alt=""
            className="w-full max-h-44 object-cover rounded-xl border border-surface-200 dark:border-surface-700 mb-2"
          />
        ) : (
          <div className="w-full h-20 rounded-xl border border-dashed border-surface-300 dark:border-surface-700 flex items-center justify-center mb-2">
            <Loader2 size={16} className="animate-spin text-surface-400" />
          </div>
        ))}
      <input
        ref={galleryRef}
        type="file"
        accept="image/*"
        className="hidden"
        aria-label={t(lang, "choosePhoto")}
        onChange={(e) => {
          void handleFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        aria-label={t(lang, "takePhoto")}
        onChange={(e) => {
          void handleFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => galleryRef.current?.click()}
          className={btnCls}
        >
          <ImageIcon size={13} />
          {t(lang, "choosePhoto")}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => cameraRef.current?.click()}
          className={btnCls}
        >
          <Camera size={13} />
          {t(lang, "takePhoto")}
        </button>
        {photoId && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setErrorKey(null);
              onChange(undefined);
            }}
            className={`${btnCls} hover:text-red-500`}
          >
            <Trash2 size={13} />
            {t(lang, "removePhoto")}
          </button>
        )}
      </div>
      {errorKey && (
        <p
          role="alert"
          className="mt-2 rounded-lg border border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-400 px-3 py-2 text-xs font-medium"
        >
          {t(lang, errorKey)}
        </p>
      )}
    </div>
  );
}
