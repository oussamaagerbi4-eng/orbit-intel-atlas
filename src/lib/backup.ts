import {
  estimateStorageUsage,
  getAllData,
  getFileBlob,
  listFileBlobIds,
  listFileBlobRecords,
  putFilesAndDataBulk,
} from './fileStore';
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

export type BackupExportProblem = 'missing' | 'orphan' | 'unreadable' | 'size-mismatch';

/** Export aborted before any file was produced: a stored file could not be read completely. */
export class BackupExportError extends Error {
  constructor(
    public readonly fileName: string,
    public readonly problem: BackupExportProblem = 'unreadable',
  ) {
    super(`backup export failed (${problem}): ${fileName}`);
    this.name = 'BackupExportError';
  }
}

/** Restore aborted before/without writing because storage cannot hold the backup. */
export class BackupStorageError extends Error {
  constructor(message = 'insufficient storage for restore') {
    super(message);
    this.name = 'BackupStorageError';
  }
}

/**
 * `merge` (default, historical behavior): overwrite records/blobs present in
 * the backup, keep everything else. `full`: the backup replaces local state —
 * local files/data absent from the backup are deleted in the same transaction.
 */
export type RestoreMode = 'merge' | 'full';

export interface PreparedRestore {
  pkg: BackupPackage;
  files: RestoreFile[];
}

export interface ApplyRestoreOptions {
  /** Best-effort safety snapshot hook. If it rejects, nothing is written. */
  beforeApply?: () => Promise<unknown>;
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
  if (
    !pkg ||
    pkg.version !== 1 ||
    !Array.isArray(pkg.data) ||
    (pkg.files !== undefined && !Array.isArray(pkg.files))
  ) {
    throw new Error('invalid backup file');
  }
  const seenDataIds = new Set<string>();
  for (const entry of pkg.data as Array<{ id?: unknown }>) {
    if (!entry || typeof entry.id !== 'string') throw new Error('invalid backup file');
    if (seenDataIds.has(entry.id)) throw new BackupIntegrityError(entry.id);
    seenDataIds.add(entry.id);
  }
  const metaById = new Map(storedFilesOf(pkg.data).map((f) => [f.id, f]));
  const files: RestoreFile[] = [];
  const seenFileIds = new Set<string>();
  for (const f of pkg.files || []) {
    const meta = metaById.get(f.id);
    const name = meta?.name ?? (typeof f.name === 'string' ? f.name : 'unknown');
    if (typeof f.id !== 'string' || typeof f.base64 !== 'string') {
      throw new BackupIntegrityError(name);
    }
    if (seenFileIds.has(f.id)) throw new BackupIntegrityError(name);
    seenFileIds.add(f.id);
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
  const blobIdSet = new Set(fileIds);
  // Never silently skip or invent files: every listed document must have its
  // blob, and every stored blob must belong to a listed document.
  for (const meta of metaById.values()) {
    if (!blobIdSet.has(meta.id)) throw new BackupExportError(meta.name, 'missing');
  }
  for (const id of fileIds) {
    if (!metaById.has(id)) throw new BackupExportError(id, 'orphan');
  }
  const files: BackupPackage['files'] = [];
  for (const id of fileIds) {
    const meta = metaById.get(id);
    const name = meta?.name ?? id;
    try {
      const blob = await getFileBlob(id);
      if (!blob) throw new BackupExportError(name, 'missing');
      const bytes = new Uint8Array(await blob.arrayBuffer());
      if (meta && bytes.byteLength !== meta.size) {
        throw new BackupExportError(name, 'size-mismatch');
      }
      files.push({
        id,
        name,
        type: meta?.type || blob.type || 'application/octet-stream',
        sha256: await sha256Hex(bytes),
        base64: await blobToBase64(blob),
      });
    } catch (err) {
      if (err instanceof BackupExportError) throw err;
      throw new BackupExportError(name, 'unreadable');
    }
  }
  const pkg: BackupPackage = { version: 1, exportedAt: Date.now(), data, files };
  return new Blob([JSON.stringify(pkg)], { type: 'application/json' });
}

async function assertEnoughStorage(files: RestoreFile[], mode: RestoreMode): Promise<void> {
  // Net new space needed, accounting for blobs this restore replaces (merge)
  // or replaces+deletes (full) in the same transaction — deletions run
  // before puts there, so their space is genuinely reusable.
  let existingSizes = new Map<string, number>();
  try {
    existingSizes = new Map((await listFileBlobRecords()).map((r) => [r.id, r.size]));
  } catch {
    existingSizes = new Map(); // Unknown existing sizes — fall back to gross size below.
  }
  let needed: number;
  if (mode === 'full' && existingSizes.size > 0) {
    const existingTotal = [...existingSizes.values()].reduce((s, n) => s + n, 0);
    needed = files.reduce((sum, f) => sum + f.bytes.byteLength, 0) - existingTotal;
  } else {
    needed = files.reduce(
      (sum, f) => sum + f.bytes.byteLength - (existingSizes.get(f.id) ?? 0),
      0,
    );
  }
  if (needed <= 0) return;
  let usage = 0;
  let quota = 0;
  try {
    ({ usage, quota } = await estimateStorageUsage());
  } catch {
    return; // Quota unknown here — the transaction itself will surface failures.
  }
  // quota === 0 means "unknown", so we proceed.
  if (quota > 0 && quota - usage < needed) {
    throw new BackupStorageError(
      `insufficient storage for restore: need ${needed} bytes, free ${Math.max(0, quota - usage)}`,
    );
  }
}

/**
 * Applies a validated backup in a single atomic transaction across the
 * `files` and `data` stores. On any failure (including quota or an aborted
 * tab) IndexedDB rolls the whole transaction back: existing data is intact.
 * When `opts.beforeApply` is given it runs first; if it rejects (e.g. the
 * pre-restore safety snapshot could not be exported) nothing is written.
 */
export async function applyRestore(
  prepared: PreparedRestore,
  mode: RestoreMode = 'merge',
  opts?: ApplyRestoreOptions,
): Promise<{ filesRestored: number }> {
  if (opts?.beforeApply) await opts.beforeApply();
  await assertEnoughStorage(prepared.files, mode);
  const blobs = prepared.files.map((f) => ({
    id: f.id,
    blob: new Blob([f.bytes], { type: f.type }),
    name: f.name,
  }));
  try {
    await putFilesAndDataBulk(blobs, prepared.pkg.data, { deleteMissing: mode === 'full' });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'QuotaExceededError') {
      throw new BackupStorageError('insufficient storage for restore: quota exceeded');
    }
    throw err;
  }
  return { filesRestored: prepared.files.length };
}

export async function importBackup(
  json: string,
  options?: RestoreMode | { mode?: RestoreMode; beforeApply?: () => Promise<unknown> },
): Promise<{ filesRestored: number }> {
  const mode: RestoreMode =
    typeof options === 'string' ? options : (options?.mode ?? 'merge');
  const beforeApply = typeof options === 'object' ? options.beforeApply : undefined;
  const prepared = await prepareRestore(json);
  return applyRestore(prepared, mode, beforeApply ? { beforeApply } : undefined);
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
  // Revoking synchronously can cancel the download in some browsers,
  // especially for large backups — defer it.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
