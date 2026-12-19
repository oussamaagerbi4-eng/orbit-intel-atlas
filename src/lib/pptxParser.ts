import JSZip from 'jszip';
import { retrieveFileBlob } from '@/lib/fileService';

export interface ParsedSlides {
  slides: string[];
  count: number;
  legacy?: boolean;
}

/** Safety limits for preview parsing (zip-bomb / memory protection). */
export const MAX_PPTX_ENTRIES = 2048;
export const MAX_PPTX_TOTAL_BYTES = 200 * 1024 * 1024;
export const MAX_SLIDE_XML_BYTES = 5 * 1024 * 1024;
export const MAX_SLIDE_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_PPTX_SLIDES = 500;

class PptxTooLargeError extends Error {
  constructor(detail: string) {
    super(`PPTX too large: ${detail}`);
    this.name = 'PptxTooLargeError';
  }
}

function declaredUncompressedSize(entry: JSZip.JSZipObject): number | undefined {
  const loose = entry as unknown as {
    uncompressedSize?: number;
    _data?: { uncompressedSize?: number };
  };
  const size = loose._data?.uncompressedSize ?? loose.uncompressedSize;
  return typeof size === 'number' && Number.isFinite(size) ? size : undefined;
}

interface ZipStreamHelper {
  on(event: 'data', cb: (chunk: Uint8Array) => void): ZipStreamHelper;
  on(event: 'end', cb: () => void): ZipStreamHelper;
  on(event: 'error', cb: (err: Error) => void): ZipStreamHelper;
  resume(): void;
  pause(): void;
}

/**
 * Streams one zip entry, counting real decompressed bytes and aborting as
 * soon as the per-entry limit or the shared budget is exceeded. Declared
 * central-directory sizes are never trusted for this.
 */
function readEntryLimited(
  entry: JSZip.JSZipObject,
  maxBytes: number,
  budget: { remaining: number },
): Promise<Uint8Array<ArrayBuffer>> {
  const loose = entry as unknown as { internalStream: (type: string) => ZipStreamHelper };
  const stream = loose.internalStream('uint8array');
  const chunks: Uint8Array[] = [];
  let total = 0;
  let settled = false;
  return new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
    stream.on('data', (chunk) => {
      if (settled) return;
      const bytes = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
      total += bytes.byteLength;
      budget.remaining -= bytes.byteLength;
      if (total > maxBytes || budget.remaining < 0) {
        settled = true;
        stream.pause();
        reject(new PptxTooLargeError(`entry exceeds ${maxBytes} bytes`));
        return;
      }
      chunks.push(bytes);
    });
    stream.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
    stream.on('end', () => {
      if (settled) return;
      settled = true;
      const out = new Uint8Array(total);
      let offset = 0;
      for (const c of chunks) {
        out.set(c, offset);
        offset += c.byteLength;
      }
      resolve(out);
    });
    stream.resume();
  });
}

async function readEntryTextLimited(
  entry: JSZip.JSZipObject,
  maxBytes: number,
  budget: { remaining: number },
): Promise<string> {
  const bytes = await readEntryLimited(entry, maxBytes, budget);
  return new TextDecoder().decode(bytes);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

/** Resolves a presentation.xml.rels target (relative to ppt/) to a zip path. */
function resolvePresentationTarget(target: string): string {
  if (target.startsWith('/')) return target.replace(/^\/+/, '');
  const parts = ['ppt'];
  for (const seg of target.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg !== '.' && seg !== '') parts.push(seg);
  }
  return parts.join('/');
}

function numericSlideSort(paths: string[]): string[] {
  return [...paths].sort((a, b) => {
    const na = parseInt(a.match(/slide(\d+)\.xml$/)?.[1] ?? '0', 10);
    const nb = parseInt(b.match(/slide(\d+)\.xml$/)?.[1] ?? '0', 10);
    return na - nb;
  });
}

/**
 * Orders slide paths by ppt/presentation.xml <p:sldIdLst> relationship
 * order (resolved through ppt/_rels/presentation.xml.rels), falling back
 * to numeric filename order when the presentation part is missing/broken.
 * Any slides not referenced stay appended in numeric order.
 */
async function orderSlidePaths(
  zip: JSZip,
  slidePaths: string[],
  budget: { remaining: number },
): Promise<string[]> {
  const fallback = numericSlideSort(slidePaths);
  const presEntry = zip.file('ppt/presentation.xml');
  const relsEntry = zip.file('ppt/_rels/presentation.xml.rels');
  if (!presEntry || !relsEntry) return fallback;
  try {
    const presXml = await readEntryTextLimited(presEntry, MAX_SLIDE_XML_BYTES, budget);
    const relsXml = await readEntryTextLimited(relsEntry, MAX_SLIDE_XML_BYTES, budget);
    const presDoc = new DOMParser().parseFromString(presXml, 'application/xml');
    const relsDoc = new DOMParser().parseFromString(relsXml, 'application/xml');
    if (presDoc.getElementsByTagName('parsererror')[0] || relsDoc.getElementsByTagName('parsererror')[0]) {
      return fallback;
    }
    const relTargetById = new Map<string, string>();
    for (const rel of Array.from(relsDoc.getElementsByTagName('Relationship'))) {
      const id = rel.getAttribute('Id');
      const target = rel.getAttribute('Target');
      if (id && target) relTargetById.set(id, resolvePresentationTarget(target));
    }
    const sldIdLst = presDoc.getElementsByTagName('p:sldIdLst')[0];
    if (!sldIdLst) return fallback;
    const available = new Set(slidePaths);
    const ordered: string[] = [];
    for (const sldId of Array.from(sldIdLst.getElementsByTagName('p:sldId'))) {
      const rid = sldId.getAttribute('r:id');
      const path = rid ? relTargetById.get(rid) : undefined;
      if (path && available.has(path) && !ordered.includes(path)) ordered.push(path);
    }
    if (ordered.length === 0) return fallback;
    for (const path of fallback) {
      if (!ordered.includes(path)) ordered.push(path);
    }
    return ordered;
  } catch (err) {
    if (err instanceof PptxTooLargeError) throw err;
    return fallback;
  }
}

export async function parsePptx(fileId: string): Promise<ParsedSlides> {
  const blob = await retrieveFileBlob(fileId);
  if (!blob) throw new Error('file not found');
  const zip = await JSZip.loadAsync(blob);

  const entries = Object.values(zip.files).filter((f) => !f.dir);
  if (entries.length > MAX_PPTX_ENTRIES) {
    throw new PptxTooLargeError(`${entries.length} entries exceeds ${MAX_PPTX_ENTRIES}`);
  }
  let declaredTotal = 0;
  for (const entry of entries) {
    const size = declaredUncompressedSize(entry);
    if (size !== undefined) declaredTotal += size;
  }
  if (declaredTotal > MAX_PPTX_TOTAL_BYTES) {
    throw new PptxTooLargeError(`declared uncompressed size ${declaredTotal} bytes`);
  }

  const slidePaths = Object.keys(zip.files).filter((p) => /^ppt\/slides\/slide\d+\.xml$/.test(p));
  if (slidePaths.length > MAX_PPTX_SLIDES) {
    throw new PptxTooLargeError(`${slidePaths.length} slides exceeds ${MAX_PPTX_SLIDES}`);
  }
  for (const path of slidePaths) {
    const declared = declaredUncompressedSize(zip.file(path)!);
    if (declared !== undefined && declared > MAX_SLIDE_XML_BYTES) {
      throw new PptxTooLargeError(`slide ${path} declared ${declared} bytes`);
    }
  }

  if (slidePaths.length === 0) {
    return { slides: [], count: 0 };
  }

  const budget = { remaining: MAX_PPTX_TOTAL_BYTES };
  const orderedPaths = await orderSlidePaths(zip, slidePaths, budget);
  const mediaFiles = Object.keys(zip.files).filter((p) => /^ppt\/media\//.test(p));

  const slides: string[] = [];
  for (const path of orderedPaths) {
    const slideEntry = zip.file(path)!;
    const xml = await readEntryTextLimited(slideEntry, MAX_SLIDE_XML_BYTES, budget);
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const texts = Array.from(doc.getElementsByTagName('a:t'))
      .map((n) => n.textContent || '')
      .filter((s) => s.trim().length > 0);
    const relPath = path.replace('ppt/slides/', 'ppt/slides/_rels/') + '.rels';
    let imageHtml = '';
    const relFile = zip.file(relPath);
    if (relFile && mediaFiles.length > 0) {
      const relXml = await readEntryTextLimited(relFile, MAX_SLIDE_XML_BYTES, budget);
      const relDoc = new DOMParser().parseFromString(relXml, 'application/xml');
      const rels = Array.from(relDoc.getElementsByTagName('Relationship'));
      const imageRels = rels
        .filter((r) => (r.getAttribute('Target') || '').includes('media/'))
        .map((r) => {
          const clean = resolveSlideTarget(r.getAttribute('Target') || '');
          return clean;
        });
      const imgPath = imageRels[0];
      if (imgPath) {
        const imgFile = zip.file(imgPath);
        const declaredImg = imgFile ? declaredUncompressedSize(imgFile) : undefined;
        if (imgFile && (declaredImg === undefined || declaredImg <= MAX_SLIDE_IMAGE_BYTES)) {
          try {
            const imgBytes = await readEntryLimited(imgFile, MAX_SLIDE_IMAGE_BYTES, budget);
            const ext = imgPath.split('.').pop()?.toLowerCase() || 'png';
            const mime =
              ext === 'jpg' || ext === 'jpeg'
                ? 'image/jpeg'
                : ext === 'png'
                  ? 'image/png'
                  : ext === 'gif'
                    ? 'image/gif'
                    : 'image/webp';
            const b64 = bytesToBase64(imgBytes);
            imageHtml = `<img src="data:${mime};base64,${b64}" style="max-width:100%;max-height:100%;object-fit:contain" alt=""/>`;
          } catch (err) {
            if (err instanceof PptxTooLargeError) throw err;
            imageHtml = '';
          }
        }
      }
    }
    const title = texts.slice(0, 6).join(' · ');
    slides.push(
      JSON.stringify({
        html: imageHtml || '',
        text: title || '—',
      })
    );
  }
  return { slides, count: slides.length };
}

export async function isLegacyPpt(fileId: string): Promise<boolean> {
  const blob = await retrieveFileBlob(fileId);
  if (!blob) return false;
  const head = new Uint8Array(await blob.slice(0, 8).arrayBuffer());
  return head[0] === 0xd0 && head[1] === 0xcf;
}

/** Turns a slide's link to a picture (e.g. "../media/image1.png") into its path inside the file. */
export function resolveSlideTarget(target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = 'ppt/slides'.split('/');
  for (const seg of target.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg !== '.' && seg !== '') parts.push(seg);
  }
  return parts.join('/');
}
