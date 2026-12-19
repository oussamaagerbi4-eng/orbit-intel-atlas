import { openDB, type DBSchema, type IDBPDatabase } from 'idb';

export interface StoredFileBlob {
  id: string;
  blob: Blob;
}

export interface AppDataRecord {
  id: string;
  value: unknown;
}

interface TIUDB extends DBSchema {
  files: {
    key: string;
    value: { id: string; blob: Blob; name: string; createdAt: number };
    indexes: { 'by-name': string };
  };
  data: {
    key: string;
    value: { id: string; value: unknown };
  };
}

const DB_NAME = 'tiu-db';
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<TIUDB>> | null = null;

export function getDB(): Promise<IDBPDatabase<TIUDB>> {
  if (!dbPromise) {
    dbPromise = openDB<TIUDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('files')) {
          const files = db.createObjectStore('files', { keyPath: 'id' });
          files.createIndex('by-name', 'name');
        }
        if (!db.objectStoreNames.contains('data')) {
          db.createObjectStore('data', { keyPath: 'id' });
        }
      },
    });
  }
  return dbPromise;
}

export async function putFileBlob(id: string, blob: Blob, name: string): Promise<void> {
  const db = await getDB();
  await db.put('files', { id, blob, name, createdAt: Date.now() });
}

export async function getFileBlob(id: string): Promise<Blob | null> {
  const db = await getDB();
  const rec = await db.get('files', id);
  return rec ? rec.blob : null;
}

export async function deleteFileBlob(id: string): Promise<void> {
  const db = await getDB();
  await db.delete('files', id);
}

export async function listFileBlobIds(): Promise<string[]> {
  const db = await getDB();
  const keys = await db.getAllKeys('files');
  return keys.map(String);
}

export interface FileBlobRecordInfo {
  id: string;
  name: string;
  createdAt: number;
  size: number;
}

/** Ids plus the descriptive fields stored with each blob (no blob bytes read). */
export async function listFileBlobRecords(): Promise<FileBlobRecordInfo[]> {
  const db = await getDB();
  const recs = await db.getAll('files');
  return recs.map((r) => ({ id: r.id, name: r.name, createdAt: r.createdAt, size: r.blob.size }));
}

export async function putData(key: string, value: unknown): Promise<void> {
  const db = await getDB();
  await db.put('data', { id: key, value });
}

export async function getData<T>(key: string): Promise<T | null> {
  const db = await getDB();
  const rec = await db.get('data', key);
  return rec ? (rec.value as T) : null;
}

export async function getAllData(): Promise<Array<{ id: string; value: unknown }>> {
  const db = await getDB();
  return db.getAll('data');
}

export async function putDataBulk(entries: Array<{ id: string; value: unknown }>): Promise<void> {
  const db = await getDB();
  const tx = db.transaction('data', 'readwrite');
  for (const entry of entries) {
    void tx.store.put(entry);
  }
  await tx.done;
}

export interface FileBlobPut {
  id: string;
  blob: Blob;
  name: string;
}

/**
 * Writes file blobs and data records in ONE transaction across both stores.
 * Either everything commits or IndexedDB aborts the transaction and nothing
 * changes, so a failed/interrupted restore can never leave a partial mix.
 * With `deleteMissing`, keys absent from the given sets are deleted in the
 * same transaction (full-replace restore).
 */
export async function putFilesAndDataBulk(
  files: FileBlobPut[],
  data: Array<{ id: string; value: unknown }>,
  opts?: { deleteMissing?: boolean },
): Promise<void> {
  const db = await getDB();
  let existingFileIds: string[] = [];
  let existingDataIds: string[] = [];
  if (opts?.deleteMissing) {
    const keepFiles = new Set(files.map((f) => f.id));
    const keepData = new Set(data.map((d) => d.id));
    existingFileIds = (await db.getAllKeys('files')).map(String).filter((id) => !keepFiles.has(id));
    existingDataIds = (await db.getAll('data'))
      .map((rec) => String(rec.id))
      .filter((id) => !keepData.has(id));
  }
  const tx = db.transaction(['files', 'data'], 'readwrite');
  const filesStore = tx.objectStore('files');
  const dataStore = tx.objectStore('data');
  const createdAt = Date.now();
  try {
    // Per-request rejections are swallowed here: `tx.done` below is the
    // authoritative outcome (it rejects if the transaction aborts).
    // In full-replace mode, deletions are queued BEFORE puts: they only
    // touch ids absent from the put sets, and freeing that space first
    // avoids transient quota failures. Rollback still restores everything.
    for (const id of existingFileIds) {
      void filesStore.delete(id).catch(() => undefined);
    }
    for (const id of existingDataIds) {
      void dataStore.delete(id).catch(() => undefined);
    }
    for (const f of files) {
      void filesStore
        .put({ id: f.id, blob: f.blob, name: f.name, createdAt })
        .catch(() => undefined);
    }
    for (const entry of data) {
      void dataStore.put(entry).catch(() => undefined);
    }
  } catch (err) {
    // A synchronous failure (e.g. uncloneable value) must not let queued
    // writes commit on their own — abort the transaction explicitly.
    try {
      tx.abort();
    } catch {
      /* transaction already finished */
    }
    await tx.done.catch(() => undefined);
    throw err;
  }
  await tx.done;
}

/**
 * Deletes file blobs and writes data records in ONE transaction across
 * both stores. Either everything commits or IndexedDB aborts the
 * transaction and nothing changes (no partial deletions).
 */
export async function deleteFilesAndDataBulk(
  fileIds: string[],
  data: Array<{ id: string; value: unknown }>,
): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(['files', 'data'], 'readwrite');
  const filesStore = tx.objectStore('files');
  const dataStore = tx.objectStore('data');
  try {
    for (const id of fileIds) {
      void filesStore.delete(id).catch(() => undefined);
    }
    for (const entry of data) {
      void dataStore.put(entry).catch(() => undefined);
    }
  } catch (err) {
    try {
      tx.abort();
    } catch {
      /* transaction already finished */
    }
    await tx.done.catch(() => undefined);
    throw err;
  }
  await tx.done;
}

export async function estimateStorageUsage(): Promise<{ usage: number; quota: number }> {
  try {
    if (navigator.storage && navigator.storage.estimate) {
      const est = await navigator.storage.estimate();
      return { usage: est.usage ?? 0, quota: est.quota ?? 0 };
    }
  } catch {
    // A failed estimate is indistinguishable from an unknown quota.
  }
  return { usage: 0, quota: 0 };
}
