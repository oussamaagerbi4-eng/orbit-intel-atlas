import { useEffect, useState } from "react";
import { peekMarkerPhotoUrl, resolveMarkerPhotoUrl } from "@/lib/markerPhotos";

/**
 * Resolves a marker photo blob to an object URL (cached module-wide).
 * Returns null while loading or when the blob is missing — callers fall
 * back to the standard glyph marker. The shared cache entry is revoked
 * explicitly by cleanup paths (photo replace/remove, screen unmount),
 * not per-hook, so sibling markers reusing the same photo stay valid.
 */
export function useMarkerPhotoUrl(photoId?: string): string | null {
  const [url, setUrl] = useState<string | null>(() =>
    photoId ? (peekMarkerPhotoUrl(photoId) ?? null) : null,
  );

  useEffect(() => {
    if (!photoId) {
      setUrl(null);
      return;
    }
    let cancelled = false;
    resolveMarkerPhotoUrl(photoId).then((resolved) => {
      if (!cancelled) setUrl(resolved);
    });
    return () => {
      cancelled = true;
    };
  }, [photoId]);

  return url;
}
