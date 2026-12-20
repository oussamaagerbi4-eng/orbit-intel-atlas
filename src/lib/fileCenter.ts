import type { AppData, Folder } from "./dataStore";
import { extOf, type StoredFile } from "./fileService";

export type FileCategory = "word" | "pdf" | "excel" | "powerpoint" | "image" | "text" | "other";

export type FileCategoryFilter = "all" | FileCategory;
export type FileSortKey = "name" | "date" | "size" | "type";

export const FILE_CATEGORIES: readonly FileCategory[] = [
  "word",
  "pdf",
  "excel",
  "powerpoint",
  "image",
  "text",
  "other",
];

const EXT_CATEGORY: Record<string, FileCategory> = {
  doc: "word",
  docx: "word",
  rtf: "word",
  odt: "word",
  pdf: "pdf",
  xls: "excel",
  xlsx: "excel",
  csv: "excel",
  ppt: "powerpoint",
  pptx: "powerpoint",
  png: "image",
  jpg: "image",
  jpeg: "image",
  webp: "image",
  svg: "image",
  gif: "image",
  avif: "image",
  bmp: "image",
  txt: "text",
  md: "text",
  json: "text",
  xml: "text",
  log: "text",
};

const CATEGORY_ORDER: Record<FileCategory, number> = {
  word: 0,
  pdf: 1,
  excel: 2,
  powerpoint: 3,
  image: 4,
  text: 5,
  other: 6,
};

/** Classifies by extension first (the stored source of truth for imports), then MIME. */
export function categoryOfFile(name: string, mime?: string): FileCategory {
  const ext = extOf(name);
  if (ext && EXT_CATEGORY[ext]) return EXT_CATEGORY[ext];

  const type = (mime || "").toLowerCase();
  if (
    type === "application/msword" ||
    type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    type === "application/rtf" ||
    type === "application/vnd.oasis.opendocument.text"
  ) {
    return "word";
  }
  if (type === "application/pdf") return "pdf";
  if (
    type === "application/vnd.ms-excel" ||
    type === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ||
    type === "text/csv"
  ) {
    return "excel";
  }
  if (
    type === "application/vnd.ms-powerpoint" ||
    type === "application/vnd.openxmlformats-officedocument.presentationml.presentation"
  ) {
    return "powerpoint";
  }
  if (type.startsWith("image/")) return "image";
  if (type.startsWith("text/") || type === "application/json" || type === "application/xml") {
    return "text";
  }
  return "other";
}

/** User-visible files only: marker-owned internal files never appear in File Center. */
export function isFileCenterFile(file: StoredFile): boolean {
  return !file.markerOwned;
}

export interface FileQueryOptions {
  folderId: string | null;
  category: FileCategoryFilter;
  query: string;
  sortKey: FileSortKey;
  favoriteOnly?: boolean;
}

export function queryCenterFiles(files: StoredFile[], opts: FileQueryOptions): StoredFile[] {
  const needle = opts.query.trim().toLowerCase();
  const filtered = files.filter((file) => {
    if (!isFileCenterFile(file)) return false;
    if ((file.centerFolderId ?? null) !== opts.folderId) return false;
    if (opts.category !== "all" && categoryOfFile(file.name, file.type) !== opts.category) {
      return false;
    }
    if (opts.favoriteOnly && !file.favorite) return false;
    if (needle && !file.name.toLowerCase().includes(needle)) return false;
    return true;
  });

  return [...filtered].sort((a, b) => {
    if (opts.sortKey === "name") return a.name.localeCompare(b.name);
    if (opts.sortKey === "size") return b.size - a.size || a.name.localeCompare(b.name);
    if (opts.sortKey === "type") {
      const ca = categoryOfFile(a.name, a.type);
      const cb = categoryOfFile(b.name, b.type);
      const byCategory = CATEGORY_ORDER[ca] - CATEGORY_ORDER[cb];
      if (byCategory !== 0) return byCategory;
      const byExt = extOf(a.name).localeCompare(extOf(b.name));
      if (byExt !== 0) return byExt;
      return a.name.localeCompare(b.name);
    }
    return b.updatedAt - a.updatedAt || a.name.localeCompare(b.name);
  });
}

export type FileReferenceKind = "marker" | "project" | "customMap";

type ReferenceData = Pick<AppData, "projects" | "customMaps" | "bookmarks">;

/**
 * Internal references that make a file protected: rename/move/delete in File
 * Center could break marker photos/attachments, project attachments or custom
 * map overlays. References are by file id; we conservatively lock every
 * referenced file from rename and move.
 */
export function fileReferences(fileId: string, data: ReferenceData): FileReferenceKind[] {
  const refs: FileReferenceKind[] = [];
  const markerRef = data.bookmarks.some(
    (b) =>
      b.photoId === fileId ||
      (b.photoIds ?? []).includes(fileId) ||
      (b.attachmentIds ?? []).includes(fileId),
  );
  if (markerRef) refs.push("marker");
  if (data.projects.some((p) => p.attachmentIds.includes(fileId))) refs.push("project");
  if (data.customMaps.some((m) => m.fileId === fileId)) refs.push("customMap");
  return refs;
}

export function isFileProtected(fileId: string, data: ReferenceData): boolean {
  return fileReferences(fileId, data).length > 0;
}

export type FileNameError = "empty" | "too-long" | "invalid";

export function fileNameError(value: string): FileNameError | null {
  const trimmed = value.trim();
  if (!trimmed) return "empty";
  if (trimmed.length > 255) return "too-long";
  // eslint-disable-next-line no-control-regex
  if (/[\\/\u0000-\u001f\u007f]/.test(trimmed)) return "invalid";
  if (trimmed === "." || trimmed === "..") return "invalid";
  return null;
}

export interface FileSnapshotEntry {
  id: string;
  name: string;
  centerFolderId: string | null | undefined;
  updatedAt: number;
}

export function snapshotFiles(files: StoredFile[], ids: string[]): FileSnapshotEntry[] {
  const wanted = new Set(ids);
  return files
    .filter((f) => wanted.has(f.id))
    .map((f) => ({
      id: f.id,
      name: f.name,
      centerFolderId: f.centerFolderId,
      updatedAt: f.updatedAt,
    }));
}

/**
 * Metadata-only move inside File Center: touches centerFolderId/updatedAt and
 * never name, hash, size, moduleId, folderId or blob content.
 */
export function applyCenterFolderMove(
  files: StoredFile[],
  ids: string[],
  destination: string | null,
  now = Date.now(),
): StoredFile[] {
  const wanted = new Set(ids);
  const nextFolder = destination ?? null;
  return files.map((file) => {
    if (!wanted.has(file.id)) return file;
    if ((file.centerFolderId ?? null) === nextFolder) return file;
    return { ...file, centerFolderId: nextFolder, updatedAt: now };
  });
}

/** Metadata-only rename: touches name/updatedAt and never any content field. */
export function applyFileRename(
  files: StoredFile[],
  id: string,
  name: string,
  now = Date.now(),
): StoredFile[] {
  const trimmed = name.trim();
  return files.map((file) =>
    file.id === id && file.name !== trimmed ? { ...file, name: trimmed, updatedAt: now } : file,
  );
}

/** Metadata-only favorite toggle: content and sort timestamp stay untouched. */
export function applyFileFavorite(
  files: StoredFile[],
  id: string,
  favorite: boolean,
): StoredFile[] {
  return files.map((file) => (file.id === id ? { ...file, favorite } : file));
}

/** Restores only the metadata captured in a snapshot (used by the undo bar). */
export function restoreFileSnapshot(
  files: StoredFile[],
  snapshot: FileSnapshotEntry[],
): StoredFile[] {
  const byId = new Map(snapshot.map((entry) => [entry.id, entry]));
  return files.map((file) => {
    const prev = byId.get(file.id);
    if (!prev) return file;
    const next: StoredFile = {
      ...file,
      name: prev.name,
      updatedAt: prev.updatedAt,
    };
    if (prev.centerFolderId === undefined) delete next.centerFolderId;
    else next.centerFolderId = prev.centerFolderId;
    return next;
  });
}

export interface CenterFolderOption {
  folder: Folder;
  depth: number;
}

/** Flattens center-scope folders in display order (roots first, then children). */
export function centerFolderOptions(folders: Folder[]): CenterFolderOption[] {
  const center = folders.filter((f) => f.scope === "center");
  const byParent = new Map<string | null, Folder[]>();
  for (const folder of center) {
    const key =
      folder.parentId && center.some((f) => f.id === folder.parentId) ? folder.parentId : null;
    const list = byParent.get(key) ?? [];
    list.push(folder);
    byParent.set(key, list);
  }
  for (const list of byParent.values()) {
    list.sort((a, b) => a.name.localeCompare(b.name) || a.createdAt - b.createdAt);
  }
  const out: CenterFolderOption[] = [];
  const visited = new Set<string>();
  const walk = (parentId: string | null, depth: number) => {
    for (const folder of byParent.get(parentId) ?? []) {
      if (visited.has(folder.id)) continue; // guard against malformed cycles
      visited.add(folder.id);
      out.push({ folder, depth });
      walk(folder.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

export function centerFolderAncestors(folders: Folder[], targetId: string | null): Folder[] {
  if (!targetId) return [];
  const byId = new Map(folders.filter((f) => f.scope === "center").map((f) => [f.id, f]));
  const chain: Folder[] = [];
  const seen = new Set<string>();
  let cur = byId.get(targetId);
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    chain.unshift(cur);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return chain;
}

/**
 * Unified PowerPoint discovery rule (Presentations screen, FileBrowser and
 * Dashboard counts): a supported macro-free presentation file that is not
 * a File-Center-only import. Module ownership does not matter here — a
 * PPT/PPTX saved from Workspace is still a presentation — while
 * centerOnly imports stay exclusive to the unified library.
 */
export function isPresentationFile(file: StoredFile): boolean {
  if (file.centerOnly) return false;
  const ext = extOf(file.name);
  return ext === "ppt" || ext === "pptx";
}

/**
 * Unified Reports discovery rule for dashboard counts: user-visible
 * (non-marker-owned) Word/PDF files — the same population the unified
 * Reports library lists (centerOnly imports included).
 */
export function isReportFile(file: StoredFile): boolean {
  if (!isFileCenterFile(file)) return false;
  const category = categoryOfFile(file.name, file.type);
  return category === "word" || category === "pdf";
}

export type CenterFolderNameError = "empty" | "invalid" | "duplicate";

/**
 * Folder-name validation for any folder scope: non-empty, no invalid
 * characters, and unique among siblings under the same parent in that
 * scope (trimmed, case-insensitive).
 */
export function moduleFolderNameError(
  name: string,
  folders: Folder[],
  scope: Folder["scope"],
  parentId: string | null,
  excludeFolderId?: string,
): CenterFolderNameError | null {
  const trimmed = name.trim();
  if (!trimmed) return "empty";
  if (fileNameError(trimmed)) return "invalid";
  const wanted = trimmed.toLowerCase();
  const duplicate = folders.some(
    (f) =>
      f.scope === scope &&
      f.id !== excludeFolderId &&
      (f.parentId ?? null) === parentId &&
      f.name.trim().toLowerCase() === wanted,
  );
  return duplicate ? "duplicate" : null;
}

/**
 * Validates a center-folder name for create/rename: non-empty, no invalid
 * characters (same rules as file names), and unique among sibling center
 * folders under the same parent (compared case-insensitively, trimmed).
 */
export function centerFolderNameError(
  name: string,
  folders: Folder[],
  parentId: string | null,
  excludeFolderId?: string,
): CenterFolderNameError | null {
  const trimmed = name.trim();
  if (!trimmed) return "empty";
  if (fileNameError(trimmed)) return "invalid";
  const wanted = trimmed.toLowerCase();
  const duplicate = folders.some(
    (f) =>
      f.scope === "center" &&
      f.id !== excludeFolderId &&
      (f.parentId ?? null) === parentId &&
      f.name.trim().toLowerCase() === wanted,
  );
  return duplicate ? "duplicate" : null;
}

export interface CenterFolderDeletePlan {
  folderId: string;
  /** Destination for moved items: the deleted folder's parent, or root. */
  destinationId: string | null;
  /** User-visible files stored directly in the deleted folder. */
  directFileIds: string[];
  /** Center folders stored directly under the deleted folder. */
  directSubfolderIds: string[];
  /** Items that will be moved (direct files + direct subfolders). */
  movedCount: number;
}

/**
 * Plans a metadata-only center-folder deletion: the folder record is
 * removed, its direct files and direct subfolders move to its parent (or
 * root), and no file content/hash/blob is ever touched. Files inside
 * subfolders stay in those subfolders.
 */
export function centerFolderDeletePlan(
  folders: Folder[],
  files: StoredFile[],
  folderId: string,
): CenterFolderDeletePlan | null {
  const center = folders.filter((f) => f.scope === "center");
  const folder = center.find((f) => f.id === folderId);
  if (!folder) return null;
  const wantedParent = folder.parentId ?? null;
  const destinationId =
    wantedParent && center.some((f) => f.id === wantedParent) ? wantedParent : null;
  const directFileIds = files
    .filter((f) => isFileCenterFile(f) && (f.centerFolderId ?? null) === folderId)
    .map((f) => f.id);
  const directSubfolderIds = center.filter((f) => f.parentId === folderId).map((f) => f.id);
  return {
    folderId,
    destinationId,
    directFileIds,
    directSubfolderIds,
    movedCount: directFileIds.length + directSubfolderIds.length,
  };
}

/**
 * Removes only the target folder record: direct subfolders are reparented
 * to the deleted folder's parent (or root). Files are handled separately
 * via applyCenterFolderMove; nothing else changes.
 */
export function applyCenterFolderRemoval(folders: Folder[], folderId: string): Folder[] {
  const folder = folders.find((f) => f.scope === "center" && f.id === folderId);
  if (!folder) return folders;
  const destination = folder.parentId ?? null;
  return folders
    .filter((f) => f.id !== folderId)
    .map((f) =>
      f.scope === "center" && f.parentId === folderId ? { ...f, parentId: destination } : f,
    );
}
