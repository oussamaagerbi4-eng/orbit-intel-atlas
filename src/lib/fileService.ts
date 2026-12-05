import { deleteFileBlob, getFileBlob, getData, putData, putFileBlob } from './fileStore';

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

export async function importFile(
  file: globalThis.File,
  moduleId: FileModule,
  folderId: string | null
): Promise<ImportResult> {
  try {
    const existing = await listStoredFiles();
    const hash = await hashBlob(file);
    const dup = existing.find((f) => f.hash === hash && f.size === file.size);
    if (dup) {
      return { ok: true, file: dup, duplicate: true };
    }
    const id = `f_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    const blob = new Blob([file], { type: mimeFor(file.name) });
    await putFileBlob(id, blob, file.name);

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
    await saveStoredFiles(next);

    const stored = await getFileBlob(id);
    if (!stored || stored.size === 0) {
      await deleteFileBlob(id);
      await saveStoredFiles(existing);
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
  URL.revokeObjectURL(url);
}
