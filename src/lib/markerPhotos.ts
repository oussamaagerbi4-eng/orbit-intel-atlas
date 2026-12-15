import {
  deleteStoredFile,
  getStoredFile,
  hashBlob,
  listStoredFiles,
  mimeFor,
  retrieveFileBlob,
  saveStoredFiles,
  type StoredFile,
} from "./fileService";
import {
  deleteFileBlob,
  estimateStorageUsage,
  getFileBlob,
  putFilesAndDataBulk,
} from "./fileStore";
import type { MapBookmark } from "./dataStore";

/**
 * Marker photos: local-only image attachments stored as IndexedDB blobs via
 * the existing file service (never base64 in AppData, never network), linked
 * from a bookmark by `photoId`. Each stored photo gets its own marker-owned
 * file record (never deduped onto a user's existing file); cleanup deletes
 * the blob only when it is marker-owned and no bookmark references it.
 */

export const MAX_MARKER_PHOTO_BYTES = 8 * 1024 * 1024;

export const MARKER_PHOTO_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
] as const;

export type MarkerPhotoError = "too-large" | "unsupported-type" | "failed";

export type StoreMarkerPhotoResult =
  { ok: true; photoId: string } | { ok: false; reason: MarkerPhotoError };

/** Validates a picked/captured file before anything is stored. */
export function validateMarkerPhotoFile(file: {
  size: number;
  type: string;
  name?: string;
}): MarkerPhotoError | undefined {
  const mime = file.type || (file.name ? mimeFor(file.name) : "");
  if (!(MARKER_PHOTO_MIME_TYPES as readonly string[]).includes(mime)) {
    return "unsupported-type";
  }
  if (file.size > MAX_MARKER_PHOTO_BYTES) return "too-large";
  if (file.size === 0) return "failed";
  return undefined;
}

export const MAX_MARKER_ATTACHMENT_BYTES = 25 * 1024 * 1024;

export const MARKER_ATTACHMENT_MIME_TYPES = [
  ...MARKER_PHOTO_MIME_TYPES,
  "application/pdf",
  "text/plain",
  "text/csv",
  "application/json",
  "application/zip",
  "application/xml",
  "text/xml",
  "application/vnd.google-earth.kml+xml",
  "application/gpx+xml",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/msword",
  "application/vnd.ms-excel",
  "application/vnd.ms-powerpoint",
] as const;

/** Validates an attachment file (documents/data) before anything is stored. */
export function validateMarkerAttachmentFile(file: {
  size: number;
  type: string;
  name?: string;
}): MarkerPhotoError | undefined {
  const mime = file.type || (file.name ? mimeFor(file.name) : "");
  if (!(MARKER_ATTACHMENT_MIME_TYPES as readonly string[]).includes(mime)) {
    return "unsupported-type";
  }
  if (file.size > MAX_MARKER_ATTACHMENT_BYTES) return "too-large";
  if (file.size === 0) return "failed";
  return undefined;
}

/**
 * Stores a validated photo blob locally and returns its file id.
 *
 * Deliberately does NOT use importFile: that helper dedupes by content hash
 * and can return a pre-existing user file, which marker cleanup must never
 * delete. Every marker photo gets its own freshly-generated file record
 * (flagged `markerOwned`), written atomically (blob + metadata in one
 * transaction, mirroring importFile's rollback-on-failure safety), so
 * cleanup can delete it without ever touching user files — including
 * photos linked to markers before this ownership flag existed.
 */
export async function storeMarkerPhoto(file: File): Promise<StoreMarkerPhotoResult> {
  const invalid = validateMarkerPhotoFile(file);
  if (invalid) return { ok: false, reason: invalid };
  return storeOwnedFile(file);
}

/** Stores a validated attachment file as its own marker-owned blob. */
export async function storeMarkerAttachment(file: File): Promise<StoreMarkerPhotoResult> {
  const invalid = validateMarkerAttachmentFile(file);
  if (invalid) return { ok: false, reason: invalid };
  return storeOwnedFile(file);
}

async function storeOwnedFile(file: File): Promise<StoreMarkerPhotoResult> {
  try {
    const existing = await listStoredFiles();
    try {
      const { usage, quota } = await estimateStorageUsage();
      if (quota > 0 && quota - usage < file.size + 1024 * 1024) {
        return { ok: false, reason: "failed" };
      }
    } catch {
      // Unknown quota: proceed (the atomic write is authoritative).
    }
    const hash = await hashBlob(file);
    const id = `f_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    const type = mimeFor(file.name) !== "application/octet-stream" ? mimeFor(file.name) : file.type;
    const blob = new Blob([file], { type });
    const rec: StoredFile = {
      id,
      name: file.name,
      size: file.size,
      type,
      hash,
      moduleId: "workspace",
      folderId: null,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      favorite: false,
      notes: "",
      markerOwned: true,
    };
    await putFilesAndDataBulk(
      [{ id, blob, name: file.name }],
      [{ id: "storedFiles", value: [rec, ...existing] }],
    );
    const stored = await getFileBlob(id);
    if (!stored || stored.size === 0) {
      try {
        await saveStoredFiles(existing);
      } catch {
        return { ok: false, reason: "failed" };
      }
      await deleteFileBlob(id).catch(() => undefined);
      return { ok: false, reason: "failed" };
    }
    return { ok: true, photoId: id };
  } catch {
    return { ok: false, reason: "failed" };
  }
}

type BookmarkFileRefs = Pick<MapBookmark, "id" | "photoId" | "photoIds" | "attachmentIds">;

/** Every file id a bookmark references (main photo + gallery + attachments). */
export function bookmarkFileIds(b: BookmarkFileRefs): string[] {
  return [b.photoId, ...(b.photoIds ?? []), ...(b.attachmentIds ?? [])].filter(
    (id): id is string => typeof id === "string" && id.length > 0,
  );
}

/** True when any bookmark other than `excludeId` references this file. */
export function photoUsedElsewhere(
  bookmarks: BookmarkFileRefs[],
  photoId: string,
  excludeId?: string,
): boolean {
  return bookmarks.some((b) => b.id !== excludeId && bookmarkFileIds(b).includes(photoId));
}

/** True when any bookmark other than `excludeId` references this file (any kind). */
export function fileUsedElsewhere(
  bookmarks: BookmarkFileRefs[],
  fileId: string,
  excludeId?: string,
): boolean {
  return photoUsedElsewhere(bookmarks, fileId, excludeId);
}

/**
 * Deletes marker-owned files that no bookmark references anymore (after the
 * caller's mutation / excluding the marker being changed). Unowned or
 * legacy files are never deleted — only their cached URL is released.
 */
export async function cleanupUnusedOwnedFiles(
  fileIds: string[],
  bookmarks: BookmarkFileRefs[],
  excludeId?: string,
): Promise<void> {
  for (const fileId of new Set(fileIds)) {
    if (!fileId || fileUsedElsewhere(bookmarks, fileId, excludeId)) continue;
    releaseMarkerPhotoUrl(fileId);
    const rec = await getStoredFile(fileId).catch(() => null);
    if (!rec?.markerOwned) continue;
    await deleteStoredFile(fileId).catch(() => undefined);
  }
}

/** Downloads a stored marker file (photo or attachment) via anchor save. */
export async function openOwnedFile(fileId: string): Promise<boolean> {
  const rec = await getStoredFile(fileId).catch(() => null);
  const url = await resolveMarkerPhotoUrl(fileId);
  if (!url) return false;
  const a = document.createElement("a");
  a.href = url;
  a.download = rec?.name || fileId;
  document.body.appendChild(a);
  a.click();
  a.remove();
  return true;
}

/**
 * Deletes the underlying blob only when no bookmark references it anymore
 * (after the caller's mutation has been applied / excluding the marker
 * being changed). Safe to call fire-and-forget.
 */
export async function cleanupUnusedPhoto(
  photoId: string | undefined,
  bookmarks: BookmarkFileRefs[],
  excludeId?: string,
): Promise<void> {
  if (!photoId) return;
  await cleanupUnusedOwnedFiles([photoId], bookmarks, excludeId);
}

// --- Object URL cache (shared by Geo2D/Geo3D; revoked on release/unmount) ---

const urlCache = new Map<string, string>();
const urlInflight = new Map<string, Promise<string | null>>();

export function peekMarkerPhotoUrl(photoId: string): string | undefined {
  return urlCache.get(photoId);
}

export function resolveMarkerPhotoUrl(photoId: string): Promise<string | null> {
  const cached = urlCache.get(photoId);
  if (cached) return Promise.resolve(cached);
  const inflight = urlInflight.get(photoId);
  if (inflight) return inflight;
  const pending = (async () => {
    try {
      const blob = await retrieveFileBlob(photoId);
      if (!blob) return null;
      const url = URL.createObjectURL(blob);
      urlCache.set(photoId, url);
      return url;
    } catch {
      return null;
    } finally {
      urlInflight.delete(photoId);
    }
  })();
  urlInflight.set(photoId, pending);
  return pending;
}

export function releaseMarkerPhotoUrl(photoId: string): void {
  const url = urlCache.get(photoId);
  if (url) {
    urlCache.delete(photoId);
    URL.revokeObjectURL(url);
  }
}

export function releaseAllMarkerPhotoUrls(): void {
  for (const photoId of Array.from(urlCache.keys())) releaseMarkerPhotoUrl(photoId);
}
