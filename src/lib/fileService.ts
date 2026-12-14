import {
  deleteFileBlob,
  estimateStorageUsage,
  getFileBlob,
  getData,
  listFileBlobRecords,
  putData,
  putFilesAndDataBulk,
  type FileBlobRecordInfo,
} from './fileStore';

export type FileModule = 'workspace' | 'presentation' | 'report' | 'project';

export interface StoredFile {
  id: string;
  name: string;
  size: number;
  type: string;
  hash: string;
  moduleId: FileModule;
  folderId: string | null;
  createdAt: number;
  updatedAt: number;
  favorite: boolean;
  notes: string;
  archived?: boolean;
  /**
   * True only for files created exclusively as marker photos. Cleanup may
   * delete these when no marker references them; user files (absent flag,
   * including marker photos linked before this field existed) are never
   * deleted by marker cleanup.
   */
  markerOwned?: boolean;
}

const MIME_BY_EXT: Record<string, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  doc: 'application/msword',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ppt: 'application/vnd.ms-powerpoint',
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel',
  txt: 'text/plain',
  csv: 'text/csv',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  svg: 'image/svg+xml',
};

export function extOf(name: string): string {
  const parts = name.split('.');
  return parts.length > 1 ? parts.pop()!.toLowerCase() : '';
}

export function mimeFor(name: string): string {
  const ext = extOf(name);
  return MIME_BY_EXT[ext] || 'application/octet-stream';
}

export async function hashBlob(blob: Blob): Promise<string> {
  if (window.crypto?.subtle) {
    const buf = await blob.arrayBuffer();
    const digest = await window.crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return `fallback-${blob.size}-${Date.now()}`;
}

const KEY = 'storedFiles';

export async function listStoredFiles(): Promise<StoredFile[]> {
  const files = (await getData<StoredFile[]>(KEY)) || [];
  return files.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getStoredFile(id: string): Promise<StoredFile | null> {
  const files = await listStoredFiles();
  return files.find((f) => f.id === id) || null;
}

export async function saveStoredFiles(files: StoredFile[]): Promise<void> {
  await putData(KEY, files);
}

export interface ImportResult {
  ok: boolean;
  file?: StoredFile;
  duplicate?: boolean;
  error?: string;
}

/** Slack left unallocated by the import preflight, on top of the file size. */
const QUOTA_SAFETY_MARGIN_BYTES = 1024 * 1024;

// Same-tab imports run one at a time: each import is a read-modify-write
// cycle over the stored-files list, so concurrent calls could lose a
// record. (Cross-tab races remain a known, separate limitation.)
let importQueue: Promise<unknown> = Promise.resolve();

export function importFile(
  file: globalThis.File,
  moduleId: FileModule,
  folderId: string | null
): Promise<ImportResult> {
  const run = importQueue.then(() => importFileInternal(file, moduleId, folderId));
  importQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

async function importFileInternal(
  file: globalThis.File,
  moduleId: FileModule,
  folderId: string | null
): Promise<ImportResult> {
  try {
    // Free-space preflight BEFORE hashing (which loads the whole file into
    // memory): advisory only — an unknown quota (0) never blocks, and the
    // atomic transaction below stays the authoritative outcome. A failed
    // estimate is treated exactly like an unknown quota: import proceeds.
    let usage = 0;
    let quota = 0;
    try {
      ({ usage, quota } = await estimateStorageUsage());
    } catch {
      usage = 0;
      quota = 0;
    }
    if (quota > 0 && quota - usage < file.size + QUOTA_SAFETY_MARGIN_BYTES) {
      return { ok: false, error: 'Insufficient storage space for this file.' };
    }
    const existing = await listStoredFiles();
    const hash = await hashBlob(file);
    const dup = existing.find((f) => f.hash === hash && f.size === file.size);
    if (dup) {
      return { ok: true, file: dup, duplicate: true };
    }
    const id = `f_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    const blob = new Blob([file], { type: mimeFor(file.name) });

    const rec: StoredFile = {
      id,
      name: file.name,
      size: file.size,
      type: mimeFor(file.name),
      hash,
      moduleId,
      folderId,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      favorite: false,
      notes: '',
    };
    const next = [rec, ...existing];
    // Blob + metadata commit in ONE transaction or not at all: a failed
    // import can no longer leave an orphan blob behind.
    await putFilesAndDataBulk([{ id, blob, name: file.name }], [{ id: KEY, value: next }]);

    const stored = await getFileBlob(id);
    if (!stored || stored.size === 0) {
      // Restore the old metadata FIRST and only delete the new blob once
      // that succeeds: if restoring fails, keep the blob (a recoverable
      // orphan) rather than leave a record pointing at missing content.
      try {
        await saveStoredFiles(existing);
      } catch {
        return { ok: false, error: 'File could not be stored safely. Import aborted.' };
      }
      // Best-effort: a failed delete leaves a recoverable orphan blob;
      // the import has already been rolled back and reported as failed.
      await deleteFileBlob(id).catch(() => undefined);
      return { ok: false, error: 'File could not be stored safely. Import aborted.' };
    }
    return { ok: true, file: rec };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Unknown import error' };
  }
}

export async function retrieveFileBlob(id: string): Promise<Blob | null> {
  return getFileBlob(id);
}

export async function deleteStoredFile(id: string): Promise<void> {
  const files = await listStoredFiles();
  await saveStoredFiles(files.filter((f) => f.id !== id));
  await deleteFileBlob(id);
}

export async function updateStoredFile(id: string, patch: Partial<StoredFile>): Promise<void> {
  const files = await listStoredFiles();
  const next = files.map((f) => (f.id === id ? { ...f, ...patch, updatedAt: Date.now() } : f));
  await saveStoredFiles(next);
}

export interface FileIntegrityReport {
  /** Listed files whose blob content is gone. Their content cannot be recovered. */
  missing: StoredFile[];
  /** Stored blobs with no file record (content intact, invisible in the UI). */
  orphans: FileBlobRecordInfo[];
}

/**
 * Compares file metadata against stored blobs. Orphan blobs are created by
 * historical non-atomic operations (e.g. a delete that removed the record
 * but not the blob); they block strict backup export until recovered or
 * removed, so they must never be silently ignored or discarded.
 */
export async function getFileIntegrityReport(): Promise<FileIntegrityReport> {
  const [files, records] = await Promise.all([listStoredFiles(), listFileBlobRecords()]);
  const recordIds = new Set(records.map((r) => r.id));
  const fileIds = new Set(files.map((f) => f.id));
  return {
    missing: files.filter((f) => !recordIds.has(f.id)),
    orphans: records
      .filter((r) => !fileIds.has(r.id))
      .sort((a, b) => a.createdAt - b.createdAt),
  };
}

/**
 * Recreates a metadata record for every orphan blob (using the name kept
 * with the blob itself), making the file visible/downloadable again.
 * No blob content is touched. Returns how many files were recovered.
 */
export async function recoverOrphanFiles(): Promise<number> {
  const { orphans } = await getFileIntegrityReport();
  if (orphans.length === 0) return 0;
  const existing = await listStoredFiles();
  const recovered: StoredFile[] = [];
  for (const orphan of orphans) {
    const blob = await getFileBlob(orphan.id);
    if (!blob) continue; // Vanished between report and recovery — skip, report stays honest.
    const name = orphan.name || orphan.id;
    recovered.push({
      id: orphan.id,
      name,
      size: blob.size,
      type: mimeFor(name),
      hash: await hashBlob(blob),
      moduleId: 'workspace',
      folderId: null,
      createdAt: orphan.createdAt || Date.now(),
      updatedAt: Date.now(),
      favorite: false,
      notes: '',
    });
  }
  if (recovered.length > 0) {
    await saveStoredFiles([...recovered, ...existing]);
  }
  return recovered.length;
}

/**
 * Removes metadata records whose blob content is already gone. Explicit
 * user action only: those entries are broken (undownloadable) and block
 * strict backup export, but no surviving file is touched.
 */
export async function removeMissingFileRecords(): Promise<number> {
  const { missing } = await getFileIntegrityReport();
  if (missing.length === 0) return 0;
  const missingIds = new Set(missing.map((f) => f.id));
  const files = await listStoredFiles();
  await saveStoredFiles(files.filter((f) => !missingIds.has(f.id)));
  return missing.length;
}

export async function findDuplicates(): Promise<StoredFile[][]> {
  const files = await listStoredFiles();
  const byHash = new Map<string, StoredFile[]>();
  for (const f of files) {
    const group = byHash.get(f.hash) || [];
    group.push(f);
    byHash.set(f.hash, group);
  }
  return Array.from(byHash.values()).filter((g) => g.length > 1);
}

export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(i > 0 ? 1 : 0)} ${units[i]}`;
}

export async function downloadStoredFile(id: string): Promise<void> {
  const rec = await getStoredFile(id);
  if (!rec) return;
  const blob = await getFileBlob(id);
  if (!blob) return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = rec.name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
