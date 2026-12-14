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

/** True when any bookmark other than `excludeId` references this photo. */
export function photoUsedElsewhere(
  bookmarks: Array<Pick<MapBookmark, "id" | "photoId">>,
  photoId: string,
  excludeId?: string,
): boolean {
  return bookmarks.some((b) => b.id !== excludeId && b.photoId === photoId);
}

/**
 * Deletes the underlying blob only when no bookmark references it anymore
 * (after the caller's mutation has been applied / excluding the marker
 * being changed). Safe to call fire-and-forget.
 */
export async function cleanupUnusedPhoto(
  photoId: string | undefined,
  bookmarks: Array<Pick<MapBookmark, "id" | "photoId">>,
  excludeId?: string,
): Promise<void> {
  if (!photoId || photoUsedElsewhere(bookmarks, photoId, excludeId)) return;
  releaseMarkerPhotoUrl(photoId);
  // Only ever delete marker-owned files. A user file that an older build
  // linked to a marker via content dedupe (no markerOwned flag) — or any
  // other pre-existing file — must survive marker cleanup untouched.
  const rec = await getStoredFile(photoId).catch(() => null);
  if (!rec?.markerOwned) return;
  await deleteStoredFile(photoId).catch(() => undefined);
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
