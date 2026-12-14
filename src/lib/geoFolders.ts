import type { GeoFolder } from "./dataStore";

/**
 * Nested geo-folder tree helpers. Folders were historically flat; `parentId`
 * is additive (absent = root), so older records/backups load as today's
 * flat list. All helpers are defensive against corrupt data: orphan parents
 * are dropped and parent cycles are broken at load time.
 */

export function sanitizeGeoFolders(raw: unknown): GeoFolder[] {
  if (!Array.isArray(raw)) return [];
  const folders: GeoFolder[] = [];
  const ids = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const id = rec["id"];
    const name = rec["name"];
    if (typeof id !== "string" || !id || typeof name !== "string" || !name || ids.has(id)) {
      continue;
    }
    ids.add(id);
    const folder: GeoFolder = {
      id,
      name,
      createdAt:
        typeof rec["createdAt"] === "number" && Number.isFinite(rec["createdAt"])
          ? (rec["createdAt"] as number)
          : 0,
    };
    if (typeof rec["hidden"] === "boolean") folder.hidden = rec["hidden"];
    if (typeof rec["parentId"] === "string" && rec["parentId"]) folder.parentId = rec["parentId"];
    folders.push(folder);
  }

  const byId = new Map(folders.map((f) => [f.id, f]));
  // Drop self/orphan parents.
  for (const f of folders) {
    if (f.parentId && (f.parentId === f.id || !byId.has(f.parentId))) delete f.parentId;
  }
  // Break parent cycles deterministically (walk each chain; a repeat means
  // this folder's parent link closes the loop, so drop it -> becomes root).
  for (const f of folders) {
    const seen = new Set<string>();
    let cur: GeoFolder | undefined = f;
    while (cur?.parentId) {
      if (seen.has(cur.id)) {
        delete f.parentId;
        break;
      }
      seen.add(cur.id);
      cur = byId.get(cur.parentId);
    }
  }
  return folders;
}

export function folderById(folders: GeoFolder[], id: string): GeoFolder | undefined {
  return folders.find((f) => f.id === id);
}

/** Direct child folders of a parent (undefined/null parent = roots). */
export function childFolders(folders: GeoFolder[], parentId?: string | null): GeoFolder[] {
  const want = parentId || undefined;
  return folders.filter((f) => (f.parentId || undefined) === want);
}

/** Ancestor chain (parent, grandparent, …), cycle-safe. */
export function folderAncestors(folders: GeoFolder[], id: string): GeoFolder[] {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const out: GeoFolder[] = [];
  const seen = new Set<string>([id]);
  let cur = byId.get(id)?.parentId ? byId.get(byId.get(id)!.parentId!) : undefined;
  while (cur && !seen.has(cur.id)) {
    out.push(cur);
    seen.add(cur.id);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return out;
}

/** True when the folder itself or any ancestor is hidden. */
export function isFolderChainHidden(folders: GeoFolder[], id: string): boolean {
  const self = folderById(folders, id);
  if (!self) return false;
  if (self.hidden) return true;
  return folderAncestors(folders, id).some((f) => f.hidden);
}

/** All descendant folder ids (children, grandchildren, …), excluding self. */
export function descendantFolderIds(folders: GeoFolder[], id: string): Set<string> {
  const out = new Set<string>();
  const queue = [id];
  while (queue.length > 0) {
    const cur = queue.pop()!;
    for (const f of folders) {
      if ((f.parentId || undefined) === cur && !out.has(f.id)) {
        out.add(f.id);
        queue.push(f.id);
      }
    }
  }
  return out;
}

/**
 * A folder may move to a new parent only if that parent exists (or is root),
 * is not the folder itself, and is not one of its descendants (no cycles).
 */
export function canReparentFolder(
  folders: GeoFolder[],
  id: string,
  newParentId?: string | null,
): boolean {
  if (!newParentId) return true;
  if (newParentId === id) return false;
  if (!folderById(folders, newParentId)) return false;
  return !descendantFolderIds(folders, id).has(newParentId);
}

/**
 * Plans a folder deletion: child folders are reparented to the deleted
 * folder's parent, and items inside the deleted folder are reassigned to
 * that same parent (or ungrouped when there is none). Nothing is deleted
 * except the folder record itself.
 */
export function planFolderDelete(
  folders: GeoFolder[],
  folderId: string,
): { folders: GeoFolder[]; fallbackFolderId: string | undefined } {
  const target = folderById(folders, folderId);
  const fallbackFolderId = target?.parentId || undefined;
  const remaining = folders
    .filter((f) => f.id !== folderId)
    .map((f) =>
      (f.parentId || undefined) === folderId ? { ...f, parentId: fallbackFolderId } : f,
    );
  return { folders: remaining, fallbackFolderId };
}

/** Reassigns items whose folderId is the deleted folder to the fallback. */
export function reassignItemsOnFolderDelete<T extends { folderId?: string }>(
  items: T[],
  folderId: string,
  fallbackFolderId: string | undefined,
): T[] {
  return items.map((item) =>
    item.folderId === folderId ? { ...item, folderId: fallbackFolderId } : item,
  );
}
