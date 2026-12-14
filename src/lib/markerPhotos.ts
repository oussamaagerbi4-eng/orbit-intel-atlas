import { deleteStoredFile, importFile, mimeFor, retrieveFileBlob } from "./fileService";
import type { MapBookmark } from "./dataStore";

/**
 * Marker photos: local-only image attachments stored as IndexedDB blobs via
 * the existing file service (never base64 in AppData, never network), linked
 * from a bookmark by `photoId`. Same photo content dedupes to one blob via
 * importFile's hash check, so several markers can safely share one photo —
 * cleanup only deletes the blob when no bookmark references it anymore.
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

export type StoreMarkerPhotoResult = { ok: true; photoId: string } | { ok: false; reason: MarkerPhotoError };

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

/** Stores a validated photo blob locally and returns its file id. */
export async function storeMarkerPhoto(file: File): Promise<StoreMarkerPhotoResult> {
  const invalid = validateMarkerPhotoFile(file);
  if (invalid) return { ok: false, reason: invalid };
  try {
    const res = await importFile(file, "workspace", null);
    if (!res.ok || !res.file) return { ok: false, reason: "failed" };
    return { ok: true, photoId: res.file.id };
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
