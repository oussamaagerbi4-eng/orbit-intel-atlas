import React, { useRef, useState } from "react";
import {
  CalendarDays,
  Camera,
  Download,
  Image as ImageIcon,
  Paperclip,
  Pencil,
  Plus,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { useApp } from "@/context/AppContext";
import { t, type Lang, type TranslationKey } from "@/lib/i18n";
import type { GeoCategory, MapBookmark, MarkerIconId } from "@/lib/dataStore";
import {
  CATEGORY_DEFAULTS,
  GEO_CATEGORIES,
  MARKER_ICONS,
  effectiveMarkerStyle,
  markerSvgHtml,
} from "@/lib/geo";
import { formatBytes } from "@/lib/fileService";
import {
  cleanupUnusedOwnedFiles,
  openOwnedFile,
  storeMarkerAttachment,
  storeMarkerPhoto,
  type MarkerPhotoError,
} from "@/lib/markerPhotos";
import { formatEventDateLabel } from "@/lib/mapReport";
import { ColorRow } from "./ColorRow";
import { CustomSelect } from "./CustomSelect";
import { DatePickerSheet } from "./DatePickerSheet";
import { MarkerSizeControl } from "./MarkerSizeControl";
import { Sheet } from "./Sheet";
import { ConfirmDialog } from "./ConfirmDialog";
import { useMarkerPhotoUrl } from "./useMarkerPhotoUrl";

const catKey = (c: GeoCategory) => `cat_${c}` as TranslationKey;

const ATTACHMENT_ERROR_KEYS: Record<MarkerPhotoError, TranslationKey> = {
  "too-large": "attachmentTooLarge",
  "unsupported-type": "attachmentUnsupportedType",
  failed: "attachmentSaveFailed",
};

function PhotoThumb({
  photoId,
  onClick,
  onRemove,
  isMain,
  onSetMain,
}: {
  photoId: string;
  onClick?: (() => void) | undefined;
  onRemove?: (() => void) | undefined;
  isMain?: boolean | undefined;
  onSetMain?: (() => void) | undefined;
}) {
  const url = useMarkerPhotoUrl(photoId);
  return (
    <div className="relative group">
      <button
        type="button"
        onClick={onClick}
        aria-label={isMain ? undefined : undefined}
        className="block w-full aspect-square rounded-xl overflow-hidden border border-surface-200 dark:border-surface-700"
      >
        {url ? (
          <img src={url} alt="" className="w-full h-full object-cover" />
        ) : (
          <span className="w-full h-full flex items-center justify-center bg-surface-100 dark:bg-surface-800">
            <ImageIcon size={18} className="text-surface-400" />
          </span>
        )}
      </button>
      {isMain && (
        <span className="absolute bottom-1 start-1 bg-accent-600 text-white rounded-full p-0.5">
          <Star size={10} fill="currentColor" />
        </span>
      )}
      {onSetMain && !isMain && (
        <button
          type="button"
          aria-label={undefined}
          onClick={onSetMain}
          className="absolute bottom-1 start-1 bg-black/55 text-white rounded-full p-1"
        >
          <Star size={11} />
        </button>
      )}
      {onRemove && (
        <button
          type="button"
          aria-label={undefined}
          onClick={onRemove}
          className="absolute top-1 end-1 bg-black/55 text-white rounded-full p-1"
        >
          <X size={11} />
        </button>
      )}
    </div>
  );
}

interface Draft {
  name: string;
  category: GeoCategory;
  icon: MarkerIconId;
  color: string;
  size: number;
  eventDate: string;
  note: string;
  gallery: string[];
  attachmentIds: string[];
}

/**
 * Point detail card shared by Geo2D and Geo3D: tapping a marker opens this
 * sheet with title, category, event date, notes, photo gallery and attached
 * files, plus view/edit/delete. Photos and attachments are marker-owned
 * local files (never shared with or deleted from the user's own files);
 * deleting the point cleans up only files no other marker references.
 * Remount with `key={bookmarkId}` so drafts never leak between points.
 */
export function PointDetailSheet({
  bookmarkId,
  onClose,
  lang: langProp,
}: {
  bookmarkId: string;
  onClose: () => void;
  lang?: Lang;
}) {
  const { data, mutate, files } = useApp();
  const ctxLang = langProp ?? data.language;
  const lang = ctxLang;
  const bookmark = data.bookmarks.find((b) => b.id === bookmarkId);

  const [mode, setMode] = useState<"view" | "edit">("view");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [lightboxId, setLightboxId] = useState<string | null>(null);
  const [photoErrorKey, setPhotoErrorKey] = useState<TranslationKey | null>(null);
  const [attachmentErrorKey, setAttachmentErrorKey] = useState<TranslationKey | null>(null);
  const galleryPhotoRef = useRef<HTMLInputElement>(null);
  const cameraPhotoRef = useRef<HTMLInputElement>(null);
  const attachmentRef = useRef<HTMLInputElement>(null);
  const addedDuringEdit = useRef<string[]>([]);

  if (!bookmark) return null;

  const gallery: string[] = [
    ...(bookmark.photoId ? [bookmark.photoId] : []),
    ...(bookmark.photoIds ?? []),
  ];
  const attachmentIds: string[] = bookmark.attachmentIds ?? [];
  const style = effectiveMarkerStyle(bookmark);

  function startEdit() {
    const b = bookmark!;
    const ms = effectiveMarkerStyle(b);
    addedDuringEdit.current = [];
    setDraft({
      name: b.name,
      category: b.category ?? "general",
      icon: ms.icon,
      color: ms.color,
      size: ms.size,
      eventDate: b.eventDate ?? "",
      note: b.note,
      gallery: [...gallery],
      attachmentIds: [...attachmentIds],
    });
    setMode("edit");
  }

  function cancelEdit() {
    // Files picked during this edit session exist as workspace files;
    // remove the ones that were only staged here and are referenced nowhere.
    void cleanupUnusedOwnedFiles(addedDuringEdit.current, data.bookmarks, bookmarkId);
    addedDuringEdit.current = [];
    setDraft(null);
    setMode("view");
  }

  async function handlePhotoFile(file: File | undefined) {
    if (!file || !draft) return;
    setPhotoErrorKey(null);
    const result = await storeMarkerPhoto(file);
    if (!result.ok) {
      setPhotoErrorKey(
        result.reason === "too-large"
          ? "photoTooLarge"
          : result.reason === "unsupported-type"
            ? "photoUnsupportedType"
            : "photoSaveFailed",
      );
      return;
    }
    addedDuringEdit.current.push(result.photoId);
    setDraft({ ...draft, gallery: [...draft.gallery, result.photoId] });
  }

  async function handleAttachmentFile(file: File | undefined) {
    if (!file || !draft) return;
    setAttachmentErrorKey(null);
    const result = await storeMarkerAttachment(file);
    if (!result.ok) {
      setAttachmentErrorKey(ATTACHMENT_ERROR_KEYS[result.reason]);
      return;
    }
    addedDuringEdit.current.push(result.photoId);
    setDraft({ ...draft, attachmentIds: [...draft.attachmentIds, result.photoId] });
  }

  async function saveEdit() {
    if (!draft || !draft.name.trim()) return;
    const removedIds = bookmarkFileIdsOf(bookmark!).filter(
      (id) => !draft.gallery.includes(id) && !draft.attachmentIds.includes(id),
    );
    const saved = await mutate((d) => ({
      ...d,
      bookmarks: d.bookmarks.map((b) =>
        b.id === bookmarkId
          ? {
              ...b,
              name: draft.name.trim(),
              category: draft.category,
              icon: draft.icon,
              color: draft.color,
              iconSize: draft.size,
              eventDate: draft.eventDate || undefined,
              note: draft.note,
              photoId: draft.gallery[0],
              photoIds: draft.gallery.length > 1 ? draft.gallery.slice(1) : undefined,
              attachmentIds: draft.attachmentIds.length > 0 ? draft.attachmentIds : undefined,
              updatedAt: Date.now(),
            }
          : b,
      ),
    }));
    if (!saved) return;
    addedDuringEdit.current = [];
    if (removedIds.length > 0) {
      void cleanupUnusedOwnedFiles(removedIds, data.bookmarks, bookmarkId);
    }
    setDraft(null);
    setMode("view");
  }

  function bookmarkFileIdsOf(b: MapBookmark): string[] {
    return [b.photoId, ...(b.photoIds ?? []), ...(b.attachmentIds ?? [])].filter(
      (id): id is string => typeof id === "string" && id.length > 0,
    );
  }

  async function doDelete() {
    const b = bookmark!;
    const removedIds = bookmarkFileIdsOf(b);
    setConfirmDelete(false);
    await mutate((d) => ({ ...d, bookmarks: d.bookmarks.filter((x) => x.id !== bookmarkId) }));
    await cleanupUnusedOwnedFiles(
      removedIds,
      data.bookmarks.filter((x) => x.id !== bookmarkId),
    );
    onClose();
  }

  const fieldCls =
    "w-full glass rounded-xl px-3 py-2 text-sm outline-hidden focus:ring-2 focus:ring-accent-500/40";

  return (
    <>
      <Sheet
        open
        onClose={onClose}
        lang={lang}
        title={mode === "edit" ? t(lang, "editMarker") : bookmark.name}
      >
        {mode === "view" ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span
                className="px-2 py-0.5 rounded-full text-white font-semibold"
                style={{ background: style.color }}
              >
                {t(lang, catKey(bookmark.category ?? "general"))}
              </span>
              <span className="flex items-center gap-1 text-surface-400">
                <CalendarDays size={13} />
                {bookmark.eventDate
                  ? formatEventDateLabel(bookmark.eventDate, lang)
                  : t(lang, "noEventDate")}
              </span>
            </div>

            {bookmark.note && (
              <p className="text-sm whitespace-pre-wrap leading-relaxed">{bookmark.note}</p>
            )}

            {gallery.length > 0 && (
              <div className="grid grid-cols-3 gap-2">
                {gallery.map((pid, i) => (
                  <PhotoThumb
                    key={pid}
                    photoId={pid}
                    isMain={i === 0}
                    onClick={() => setLightboxId(pid)}
                  />
                ))}
              </div>
            )}

            {attachmentIds.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-surface-400 mb-1.5 flex items-center gap-1.5">
                  <Paperclip size={13} />
                  {t(lang, "attachments")}
                </p>
                <ul className="space-y-1">
                  {attachmentIds.map((fid) => {
                    const rec = files.find((f) => f.id === fid);
                    return (
                      <li
                        key={fid}
                        className="flex items-center gap-2 glass rounded-xl px-3 py-2 text-xs"
                      >
                        <span className="flex-1 min-w-0 truncate">
                          {rec?.name ?? fid}
                          <span className="text-surface-400" dir="ltr">
                            {" "}
                            ({rec ? formatBytes(rec.size) : "—"})
                          </span>
                        </span>
                        <button
                          type="button"
                          aria-label={`${t(lang, "downloadFile")} ${rec?.name ?? fid}`}
                          onClick={() => void openOwnedFile(fid)}
                          className="p-1.5 rounded-lg text-surface-400 hover:text-accent-500 shrink-0"
                        >
                          <Download size={13} />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={startEdit}
                className="px-4 py-2 text-sm rounded-lg bg-accent-600 hover:bg-accent-700 text-white flex items-center gap-1.5"
              >
                <Pencil size={14} />
                {t(lang, "edit")}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="px-4 py-2 text-sm rounded-lg border border-red-500/40 text-red-500 hover:bg-red-500/10 flex items-center gap-1.5"
              >
                <Trash2 size={14} />
                {t(lang, "delete")}
              </button>
            </div>
          </div>
        ) : (
          draft && (
            <div className="space-y-3">
              <input
                autoFocus
                value={draft.name}
                aria-label={t(lang, "geoName")}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                placeholder={t(lang, "geoName")}
                className={fieldCls}
              />
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs text-surface-400 block">
                  {t(lang, "geoCategory")}
                  <CustomSelect
                    value={draft.category}
                    onChange={(v) => setDraft({ ...draft, category: v as GeoCategory })}
                    ariaLabel={t(lang, "geoCategory")}
                    lang={lang}
                    options={GEO_CATEGORIES.map((c) => ({
                      value: c,
                      label: t(lang, catKey(c)),
                    }))}
                    className={`${fieldCls} mt-1 flex items-center justify-between gap-2 cursor-pointer`}
                  />
                </label>
                <label className="text-xs text-surface-400 block">
                  {t(lang, "eventDate")}
                  <DatePickerSheet
                    value={draft.eventDate}
                    onChange={(v) => setDraft({ ...draft, eventDate: v })}
                    ariaLabel={t(lang, "eventDate")}
                    lang={lang}
                    className={`${fieldCls} mt-1 flex items-center justify-between gap-2 cursor-pointer`}
                  />
                </label>
              </div>
              <textarea
                value={draft.note}
                aria-label={t(lang, "geoNote")}
                onChange={(e) => setDraft({ ...draft, note: e.target.value })}
                placeholder={t(lang, "geoNote")}
                rows={3}
                className={fieldCls}
              />
              <div>
                <p className="text-xs text-surface-400 mb-1">{t(lang, "geoIcon")}</p>
                <div className="flex flex-wrap gap-1.5">
                  {MARKER_ICONS.map((ic) => (
                    <button
                      key={ic}
                      type="button"
                      onClick={() => setDraft({ ...draft, icon: ic })}
                      aria-label={ic}
                      aria-pressed={draft.icon === ic}
                      className={`p-1 rounded-full ${draft.icon === ic ? "ring-2 ring-accent-500" : ""}`}
                      dangerouslySetInnerHTML={{
                        __html: markerSvgHtml(ic, draft.color, false, draft.size),
                      }}
                    />
                  ))}
                </div>
              </div>
              <ColorRow
                lang={lang}
                value={draft.color}
                onChange={(c) => setDraft({ ...draft, color: c })}
              />
              <MarkerSizeControl
                key={`${bookmarkId}-${draft.size}`}
                label={t(lang, "markerSize")}
                value={draft.size}
                onCommit={(size) => setDraft({ ...draft, size })}
              />

              <div>
                <p className="text-xs text-surface-400 mb-1">{t(lang, "markerPhoto")}</p>
                {draft.gallery.length > 0 && (
                  <div className="grid grid-cols-3 gap-2 mb-2">
                    {draft.gallery.map((pid, i) => (
                      <PhotoThumb
                        key={pid}
                        photoId={pid}
                        isMain={i === 0}
                        onClick={() => setLightboxId(pid)}
                        onSetMain={
                          i > 0
                            ? () =>
                                setDraft({
                                  ...draft,
                                  gallery: [pid, ...draft.gallery.filter((x) => x !== pid)],
                                })
                            : undefined
                        }
                        onRemove={() =>
                          setDraft({
                            ...draft,
                            gallery: draft.gallery.filter((x) => x !== pid),
                          })
                        }
                      />
                    ))}
                  </div>
                )}
                <input
                  ref={galleryPhotoRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  aria-label={t(lang, "choosePhoto")}
                  onChange={(e) => {
                    void handlePhotoFile(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
                <input
                  ref={cameraPhotoRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  aria-label={t(lang, "takePhoto")}
                  onChange={(e) => {
                    void handlePhotoFile(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => galleryPhotoRef.current?.click()}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium glass"
                  >
                    <ImageIcon size={13} />
                    {t(lang, "choosePhoto")}
                  </button>
                  <button
                    type="button"
                    onClick={() => cameraPhotoRef.current?.click()}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium glass"
                  >
                    <Camera size={13} />
                    {t(lang, "takePhoto")}
                  </button>
                </div>
                {photoErrorKey && (
                  <p
                    role="alert"
                    className="mt-2 rounded-lg border border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-400 px-3 py-2 text-xs font-medium"
                  >
                    {t(lang, photoErrorKey)}
                  </p>
                )}
              </div>

              <div>
                <p className="text-xs text-surface-400 mb-1 flex items-center gap-1.5">
                  <Paperclip size={13} />
                  {t(lang, "attachments")}
                </p>
                {draft.attachmentIds.length > 0 && (
                  <ul className="space-y-1 mb-2">
                    {draft.attachmentIds.map((fid) => {
                      const rec = files.find((f) => f.id === fid);
                      return (
                        <li
                          key={fid}
                          className="flex items-center gap-2 glass rounded-xl px-3 py-2 text-xs"
                        >
                          <span className="flex-1 min-w-0 truncate">{rec?.name ?? fid}</span>
                          <button
                            type="button"
                            aria-label={`${t(lang, "removePhoto")} ${rec?.name ?? fid}`}
                            onClick={() =>
                              setDraft({
                                ...draft,
                                attachmentIds: draft.attachmentIds.filter((x) => x !== fid),
                              })
                            }
                            className="p-1.5 rounded-lg text-surface-400 hover:text-red-500 shrink-0"
                          >
                            <X size={13} />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
                <input
                  ref={attachmentRef}
                  type="file"
                  className="hidden"
                  aria-label={t(lang, "addAttachment")}
                  onChange={(e) => {
                    void handleAttachmentFile(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
                <button
                  type="button"
                  onClick={() => attachmentRef.current?.click()}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium glass"
                >
                  <Plus size={13} />
                  {t(lang, "addAttachment")}
                </button>
                {attachmentErrorKey && (
                  <p
                    role="alert"
                    className="mt-2 rounded-lg border border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-400 px-3 py-2 text-xs font-medium"
                  >
                    {t(lang, attachmentErrorKey)}
                  </p>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={cancelEdit}
                  className="px-4 py-2 text-sm rounded-lg border border-surface-300 dark:border-surface-700"
                >
                  {t(lang, "cancel")}
                </button>
                <button
                  type="button"
                  disabled={!draft.name.trim()}
                  onClick={() => void saveEdit()}
                  className="px-4 py-2 text-sm rounded-lg bg-accent-600 hover:bg-accent-700 text-white disabled:opacity-50"
                >
                  {t(lang, "save")}
                </button>
              </div>
            </div>
          )
        )}
      </Sheet>

      <Sheet
        open={lightboxId !== null}
        onClose={() => setLightboxId(null)}
        lang={lang}
        title={bookmark.name}
      >
        {lightboxId && <LightboxImage photoId={lightboxId} />}
        {mode === "edit" && draft && lightboxId && draft.gallery[0] !== lightboxId && (
          <button
            type="button"
            onClick={() => {
              setDraft({
                ...draft,
                gallery: [lightboxId, ...draft.gallery.filter((x) => x !== lightboxId)],
              });
              setLightboxId(null);
            }}
            className="mt-3 flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium glass"
          >
            <Star size={13} />
            {t(lang, "setMainPhoto")}
          </button>
        )}
      </Sheet>

      <ConfirmDialog
        open={confirmDelete}
        title={t(lang, "confirmDelete")}
        message={`${t(lang, "confirmDeleteItem")} — ${bookmark.name}`}
        onConfirm={() => void doDelete()}
        onCancel={() => setConfirmDelete(false)}
      />
    </>
  );
}

function LightboxImage({ photoId }: { photoId: string }) {
  const url = useMarkerPhotoUrl(photoId);
  if (!url) return null;
  return (
    <img
      src={url}
      alt=""
      className="w-full max-h-[65vh] object-contain rounded-xl bg-surface-900"
    />
  );
}
