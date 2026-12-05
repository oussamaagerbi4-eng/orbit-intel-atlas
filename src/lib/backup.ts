import { getAllData, putDataBulk, putFileBlob, listFileBlobIds, getFileBlob } from './fileStore';
import { mimeFor, type StoredFile } from './fileService';

export interface BackupFileEntry {
  id: string;
  name: string;
  base64: string;
  /** Added after the first release; older backups do not carry these. */
  type?: string;
  sha256?: string;
}

export interface BackupPackage {
  version: 1;
  exportedAt: number;
  data: Array<{ id: string; value: unknown }>;
  files: BackupFileEntry[];
}

export interface RestoreFile {
  id: string;
  name: string;
  type: string;
  bytes: Uint8Array<ArrayBuffer>;
}

export class BackupIntegrityError extends Error {
  constructor(public readonly fileName: string) {
    super(`backup file is damaged: ${fileName}`);
    this.name = 'BackupIntegrityError';
  }
}

export async function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function isRealHash(hash: string | undefined): hash is string {
  return !!hash && /^[0-9a-f]{64}$/.test(hash);
}

function storedFilesOf(data: BackupPackage['data']): StoredFile[] {
  const entry = data.find((d) => d.id === 'storedFiles');
  return Array.isArray(entry?.value) ? (entry.value as StoredFile[]) : [];
}

/**
 * Checks a whole backup before anything is written: every file must decode and match the
 * fingerprint recorded when it was imported. Throws on the first damaged file.
 */
export async function prepareRestore(json: string): Promise<{ pkg: BackupPackage; files: RestoreFile[] }> {
  const pkg = JSON.parse(json) as BackupPackage;
  if (!pkg || pkg.version !== 1 || !Array.isArray(pkg.data)) {
    throw new Error('invalid backup file');
  }
  const metaById = new Map(storedFilesOf(pkg.data).map((f) => [f.id, f]));
  const files: RestoreFile[] = [];
  for (const f of pkg.files || []) {
    const meta = metaById.get(f.id);
    const name = meta?.name ?? f.name;
    let bytes: Uint8Array<ArrayBuffer>;
    try {
      bytes = base64ToBytes(f.base64);
    } catch {
      throw new BackupIntegrityError(name);
    }
    const expected = [f.sha256, meta?.hash].filter(isRealHash);
    if (expected.length > 0) {
      const actual = await sha256Hex(bytes);
      if (expected.some((h) => h !== actual)) throw new BackupIntegrityError(name);
    }
    if (meta && meta.size !== bytes.byteLength) throw new BackupIntegrityError(name);
    // Old backups saved no file type, so take it from the file's record or its name.
    const type = f.type || meta?.type || mimeFor(name);
    files.push({ id: f.id, name, type, bytes });
  }
  // Every listed document must have its content in the backup.
  const present = new Set(files.map((f) => f.id));
  for (const meta of metaById.values()) {
    if (!present.has(meta.id)) throw new BackupIntegrityError(meta.name);
  }
  return { pkg, files };
}

export async function exportBackup(): Promise<Blob> {
  const data = await getAllData();
  const metaById = new Map(storedFilesOf(data).map((f) => [f.id, f]));
  const fileIds = await listFileBlobIds();
  const files: BackupPackage['files'] = [];
  for (const id of fileIds) {
    const blob = await getFileBlob(id);
    if (!blob) continue;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const meta = metaById.get(id);
    files.push({
      id,
      name: meta?.name ?? id,
      type: meta?.type || blob.type || 'application/octet-stream',
      sha256: await sha256Hex(bytes),
      base64: await blobToBase64(blob),
    });
  }
  const pkg: BackupPackage = { version: 1, exportedAt: Date.now(), data, files };
  return new Blob([JSON.stringify(pkg)], { type: 'application/json' });
}

export async function importBackup(json: string): Promise<{ filesRestored: number }> {
  const { pkg, files } = await prepareRestore(json);
  // Contents first, then the lists that point at them, so a list never names a missing file.
  for (const f of files) {
    await putFileBlob(f.id, new Blob([f.bytes], { type: f.type }), f.name);
    const saved = await getFileBlob(f.id);
    if (!saved || saved.size !== f.bytes.byteLength) throw new BackupIntegrityError(f.name);
  }
  await putDataBulk(pkg.data);
  return { filesRestored: files.length };
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      resolve(result.split(',')[1] || '');
    };
    reader.onerror = () => reject(new Error('read failed'));
    reader.readAsDataURL(blob);
  });
}

export function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export function base64ToBlob(base64: string, type = 'application/octet-stream'): Blob {
  return new Blob([base64ToBytes(base64)], { type });
}

export function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
