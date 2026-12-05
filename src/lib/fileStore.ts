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

export async function estimateStorageUsage(): Promise<{ usage: number; quota: number }> {
  if (navigator.storage && navigator.storage.estimate) {
    const est = await navigator.storage.estimate();
    return { usage: est.usage ?? 0, quota: est.quota ?? 0 };
  }
  return { usage: 0, quota: 0 };
}
