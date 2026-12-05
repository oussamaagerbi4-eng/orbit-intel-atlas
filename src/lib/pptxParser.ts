import JSZip from 'jszip';
import { retrieveFileBlob } from '@/lib/fileService';

export interface ParsedSlides {
  slides: string[];
  count: number;
  legacy?: boolean;
}

const SLIDE_RE = /<p:sld(?:Kh|Show)?[\s>]|p:sldIdLst/;

async function blobTextSafe(zipfile: JSZip.JSZipObject): Promise<string> {
  return zipfile.async('string');
}

export async function parsePptx(fileId: string): Promise<ParsedSlides> {
  const blob = await retrieveFileBlob(fileId);
  if (!blob) throw new Error('file not found');
  const zip = await JSZip.loadAsync(blob);

  const slidePaths = Object.keys(zip.files)
    .filter((p) => /^ppt\/slides\/slide\d+\.xml$/.test(p))
    .sort((a, b) => {
      const na = parseInt(a.match(/slide(\d+)\.xml/)?.[1] ?? '0', 10);
      const nb = parseInt(b.match(/slide(\d+)\.xml/)?.[1] ?? '0', 10);
      return na - nb;
    });

  if (slidePaths.length === 0) {
    return { slides: [], count: 0 };
  }

  const mediaFiles = Object.keys(zip.files).filter((p) => /^ppt\/media\//.test(p));

  const slides: string[] = [];
  for (const path of slidePaths) {
    const xml = await blobTextSafe(zip.file(path)!);
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const texts = Array.from(doc.getElementsByTagName('a:t'))
      .map((n) => n.textContent || '')
      .filter((s) => s.trim().length > 0);
    const relPath = path.replace('ppt/slides/', 'ppt/slides/_rels/') + '.rels';
    let imageHtml = '';
    const relFile = zip.file(relPath);
    if (relFile && mediaFiles.length > 0) {
      const relXml = await blobTextSafe(relFile);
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
        if (imgFile) {
          const imgBlob = await imgFile.async('blob');
          const ext = imgPath.split('.').pop()?.toLowerCase() || 'png';
          const mime =
            ext === 'jpg' || ext === 'jpeg'
              ? 'image/jpeg'
              : ext === 'png'
                ? 'image/png'
                : ext === 'gif'
                  ? 'image/gif'
                  : 'image/webp';
          const b64 = await imgFile.async('base64');
          imageHtml = `<img src="data:${mime};base64,${b64}" style="max-width:100%;max-height:100%;object-fit:contain" alt=""/>`;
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
    void SLIDE_RE;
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
