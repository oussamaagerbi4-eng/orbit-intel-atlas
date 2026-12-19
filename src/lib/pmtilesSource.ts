import { PMTiles, type Source } from "pmtiles";

/**
 * PMTiles over a web Blob/File via byte-range slices (no full-file reads).
 * Shared by the offline-region import/display paths on web, Android and
 * Electron (all renderers of the same bundle).
 */
async function blobSliceArrayBuffer(
  blob: Blob,
  offset: number,
  length: number,
): Promise<ArrayBuffer> {
  const slice = blob.slice(offset, offset + length);
  if (typeof slice.arrayBuffer === "function") return slice.arrayBuffer();
  // Older jsdom-style Blobs lack arrayBuffer(); FileReader covers them.
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(slice);
  });
}

/** PMTiles reader over a local Blob/File (range reads only, never network). */
export function createBlobPMTiles(blob: Blob, key: string): PMTiles {
  const source: Source = {
    getKey: () => key,
    getBytes: async (offset, length) => ({
      data: await blobSliceArrayBuffer(blob, offset, length),
    }),
  };
  return new PMTiles(source);
}
