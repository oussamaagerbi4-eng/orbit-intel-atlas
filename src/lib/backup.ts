import { getAllData, putDataBulk, putFileBlob, listFileBlobIds, getFileBlob } from './fileStore';

export interface BackupPackage {
  version: 1;
  exportedAt: number;
  data: Array<{ id: string; value: unknown }>;
  files: Array<{ id: string; name: string; base64: string }>;
}

export async function exportBackup(): Promise<Blob> {
  const data = await getAllData();
  const fileIds = await listFileBlobIds();
  const files: BackupPackage['files'] = [];
  for (const id of fileIds) {
    const blob = await getFileBlob(id);
    if (!blob) continue;
    const base64 = await blobToBase64(blob);
    files.push({ id, name: id, base64 });
  }
  const pkg: BackupPackage = { version: 1, exportedAt: Date.now(), data, files };
  return new Blob([JSON.stringify(pkg)], { type: 'application/json' });
}

export async function importBackup(json: string): Promise<{ filesRestored: number }> {
  const pkg = JSON.parse(json) as BackupPackage;
  if (!pkg || pkg.version !== 1 || !Array.isArray(pkg.data)) {
    throw new Error('invalid backup file');
  }
  await putDataBulk(pkg.data);
  let restored = 0;
  for (const f of pkg.files || []) {
    const blob = base64ToBlob(f.base64);
    await putFileBlob(f.id, blob, f.name);
    restored += 1;
  }
  return { filesRestored: restored };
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

export function base64ToBlob(base64: string, type = 'application/octet-stream'): Blob {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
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
