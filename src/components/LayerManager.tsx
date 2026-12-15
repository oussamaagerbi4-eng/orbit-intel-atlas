import React, { useMemo, useState } from "react";
import {
  ChevronRight,
  Crosshair,
  Eye,
  EyeOff,
  Folder,
  FolderInput,
  FolderPlus,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { useApp } from "@/context/AppContext";
import { t } from "@/lib/i18n";
import { uid, type GeoFolder } from "@/lib/dataStore";
import { CATEGORY_DEFAULTS } from "@/lib/geo";
import {
  canReparentFolder,
  childFolders,
  descendantFolderIds,
  folderById,
  isFolderChainHidden,
  planFolderDelete,
  reassignItemsOnFolderDelete,
} from "@/lib/geoFolders";
import { cleanupUnusedPhoto } from "@/lib/markerPhotos";
import { ConfirmDialog } from "./ConfirmDialog";
import { TimelineBar } from "./TimelineBar";
import { Sheet } from "./Sheet";

export type LayerItemKind = "marker" | "route" | "zone" | "circle";

export interface LayerItemRef {
  kind: LayerItemKind;
  id: string;
}

interface ItemRow {
  ref: LayerItemRef;
  name: string;
  color: string;
  folderId?: string | undefined;
  hidden?: boolean | undefined;
}

type MoveTarget = { type: "item"; ref: LayerItemRef } | { type: "folder"; id: string };

const iconBtnCls =
  "p-1.5 rounded-lg text-surface-400 hover:text-accent-500 hover:bg-surface-200/60 dark:hover:bg-surface-800/60 transition-colors shrink-0";

/**
 * Advanced layer manager shared by Geo2D and Geo3D: nested folders with
 * create/rename/move/delete, per-item and per-folder visibility (folder
 * state propagates to descendants), move-between-folders, and
 * select/zoom callbacks supplied by the host screen. All operations are
 * single batched `mutate` writes over the shared AppData collections, so
 * both screens stay in sync immediately. Deleting a folder never deletes
 * elements — children and items move to its parent (or ungrouped).
 */
export function LayerManager({
  onSelect,
  onZoom,
}: {
  onSelect?: (ref: LayerItemRef) => void;
  onZoom?: (ref: LayerItemRef) => void;
}) {
  const { data, mutate } = useApp();
  const lang = data.language;
  const folders = data.geoFolders;

  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [newFolderName, setNewFolderName] = useState("");
  const [editingFolderId, setEditingFolderId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [moveTarget, setMoveTarget] = useState<MoveTarget | null>(null);
  const [deleteFolderId, setDeleteFolderId] = useState<string | null>(null);
  const [deleteItemRef, setDeleteItemRef] = useState<LayerItemRef | null>(null);

  const items = useMemo<ItemRow[]>(() => {
    const rows: ItemRow[] = [];
    for (const b of data.bookmarks) {
      const cat = b.category ?? "general";
      rows.push({
        ref: { kind: "marker", id: b.id },
        name: b.name,
        color: b.color ?? CATEGORY_DEFAULTS[cat].color,
        folderId: b.folderId,
        hidden: b.hidden,
      });
    }
    for (const r of data.routes) {
      rows.push({
        ref: { kind: "route", id: r.id },
        name: r.name,
        color: r.color,
        folderId: r.folderId,
        hidden: r.hidden,
      });
    }
    for (const p of data.polygons) {
      rows.push({
        ref: { kind: "zone", id: p.id },
        name: p.name,
        color: p.color,
        folderId: p.folderId,
        hidden: p.hidden,
      });
    }
    for (const c of data.circles) {
      rows.push({
        ref: { kind: "circle", id: c.id },
        name: c.name,
        color: c.color,
        folderId: c.folderId,
        hidden: c.hidden,
      });
    }
    return rows;
  }, [data.bookmarks, data.routes, data.polygons, data.circles]);

  const folderIds = useMemo(() => new Set(folders.map((f) => f.id)), [folders]);
  const ungroupedItems = items.filter((i) => !i.folderId || !folderIds.has(i.folderId));

  function createFolder(parentId: string | undefined, name: string) {
    const trimmed = name.trim();
    if (!trimmed) return;
    const folder: GeoFolder = { id: uid("gf"), name: trimmed, createdAt: Date.now() };
    if (parentId) folder.parentId = parentId;
    void mutate((d) => ({ ...d, geoFolders: [...d.geoFolders, folder] }));
    return folder;
  }

  function commitRename(id: string) {
    const trimmed = editingName.trim();
    setEditingFolderId(null);
    if (!trimmed) return;
    void mutate((d) => ({
      ...d,
      geoFolders: d.geoFolders.map((f) => (f.id === id ? { ...f, name: trimmed } : f)),
    }));
  }

  function toggleFolderHidden(folder: GeoFolder) {
    void mutate((d) => ({
      ...d,
      geoFolders: d.geoFolders.map((f) => (f.id === folder.id ? { ...f, hidden: !f.hidden } : f)),
    }));
  }

  function toggleItemHidden(ref: LayerItemRef) {
    const key =
      ref.kind === "marker"
        ? "bookmarks"
        : ref.kind === "route"
          ? "routes"
          : ref.kind === "zone"
            ? "polygons"
            : "circles";
    void mutate((d) => ({
      ...d,
      [key]: d[key].map((item) => (item.id === ref.id ? { ...item, hidden: !item.hidden } : item)),
    }));
  }

  function deleteItem(ref: LayerItemRef) {
    const key =
      ref.kind === "marker"
        ? "bookmarks"
        : ref.kind === "route"
          ? "routes"
          : ref.kind === "zone"
            ? "polygons"
            : "circles";
    const removedPhotoId =
      ref.kind === "marker"
        ? data.bookmarks.find((x) => x.id === ref.id)?.photoId
        : undefined;
    void mutate((d) => ({ ...d, [key]: d[key].filter((item) => item.id !== ref.id) }));
    // Delete the photo blob only when no other marker still references it.
    if (removedPhotoId) void cleanupUnusedPhoto(removedPhotoId, data.bookmarks, ref.id);
  }

  function confirmDeleteFolder() {
    if (!deleteFolderId) return;
    const targetId = deleteFolderId;
    // Single batched write: child folders reparent to the deleted folder's
    // parent and its items move there too (or ungrouped) — atomically.
    void mutate((d) => {
      const plan = planFolderDelete(d.geoFolders, targetId);
      return {
        ...d,
        geoFolders: plan.folders,
        bookmarks: reassignItemsOnFolderDelete(d.bookmarks, targetId, plan.fallbackFolderId),
        routes: reassignItemsOnFolderDelete(d.routes, targetId, plan.fallbackFolderId),
        polygons: reassignItemsOnFolderDelete(d.polygons, targetId, plan.fallbackFolderId),
        circles: reassignItemsOnFolderDelete(d.circles, targetId, plan.fallbackFolderId),
      };
    });
    setDeleteFolderId(null);
  }

  function descendantItemCount(folderId: string): number {
    const ids = descendantFolderIds(folders, folderId);
    ids.add(folderId);
    return items.filter((i) => i.folderId !== undefined && ids.has(i.folderId)).length;
  }

  function flattenedFolders(): Array<{ folder: GeoFolder; depth: number }> {
    const out: Array<{ folder: GeoFolder; depth: number }> = [];
    const walk = (parentId: string | undefined, depth: number) => {
      for (const f of childFolders(folders, parentId)) {
        out.push({ folder: f, depth });
        walk(f.id, depth + 1);
      }
    };
    walk(undefined, 0);
    return out;
  }

  function moveChoices(): Array<{ id: string | undefined; label: string; depth: number }> {
    const choices: Array<{ id: string | undefined; label: string; depth: number }> = [
      { id: undefined, label: t(lang, "g3NoFolder"), depth: 0 },
    ];
    for (const { folder, depth } of flattenedFolders()) {
      if (moveTarget?.type === "folder") {
        if (folder.id === moveTarget.id) continue;
        if (!canReparentFolder(folders, moveTarget.id, folder.id)) continue;
      }
      choices.push({ id: folder.id, label: folder.name, depth });
    }
    return choices;
  }

  function applyMove(targetFolderId: string | undefined) {
    if (!moveTarget) return;
    if (moveTarget.type === "item") {
      const { ref } = moveTarget;
      const key =
        ref.kind === "marker"
          ? "bookmarks"
          : ref.kind === "route"
            ? "routes"
            : ref.kind === "zone"
              ? "polygons"
              : "circles";
      void mutate((d) => ({
        ...d,
        [key]: d[key].map((item) =>
          item.id === ref.id ? { ...item, folderId: targetFolderId } : item,
        ),
      }));
    } else {
      const { id } = moveTarget;
      if (!canReparentFolder(folders, id, targetFolderId)) {
        setMoveTarget(null);
        return;
      }
      void mutate((d) => ({
        ...d,
        geoFolders: d.geoFolders.map((f) => (f.id === id ? { ...f, parentId: targetFolderId } : f)),
      }));
    }
    setMoveTarget(null);
  }

  function currentFolderOfTarget(): string | undefined {
    if (!moveTarget) return undefined;
    if (moveTarget.type === "folder") return folderById(folders, moveTarget.id)?.parentId;
    return items.find((i) => i.ref.id === moveTarget.ref.id && i.ref.kind === moveTarget.ref.kind)
      ?.folderId;
  }

  function renderItemRow(item: ItemRow, depth: number) {
    const effectiveHidden =
      item.hidden === true ||
      (item.folderId !== undefined && isFolderChainHidden(folders, item.folderId));
    return (
      <div
        key={`${item.ref.kind}-${item.ref.id}`}
        className="flex items-center gap-1 py-0.5"
        style={{ paddingInlineStart: depth * 18 }}
      >
        <button
          type="button"
          aria-label={`${effectiveHidden ? t(lang, "show") : t(lang, "hide")} ${item.name}`}
          aria-pressed={!effectiveHidden}
          onClick={() => toggleItemHidden(item.ref)}
          className="p-1.5 rounded-lg text-surface-400 hover:text-accent-500 shrink-0"
        >
          {effectiveHidden ? <EyeOff size={14} /> : <Eye size={14} className="text-accent-500" />}
        </button>
        <span
          className="w-2.5 h-2.5 rounded-full shrink-0"
          style={{ background: item.color }}
          aria-hidden="true"
        />
        <button
          type="button"
          onClick={() => onSelect?.(item.ref)}
          className={`flex-1 min-w-0 text-start text-xs px-1.5 py-1.5 rounded-lg hover:bg-surface-100 dark:hover:bg-surface-800/60 transition-colors truncate ${
            effectiveHidden ? "text-surface-400 line-through" : "font-medium"
          }`}
        >
          {item.name}
        </button>
        <button
          type="button"
          aria-label={`${t(lang, "layerManagerZoom")} ${item.name}`}
          onClick={() => (onZoom ?? onSelect)?.(item.ref)}
          className={iconBtnCls}
        >
          <Crosshair size={13} />
        </button>
        <button
          type="button"
          aria-label={`${t(lang, "layerManagerMoveTo")} ${item.name}`}
          onClick={() => setMoveTarget({ type: "item", ref: item.ref })}
          className={iconBtnCls}
        >
          <FolderInput size={13} />
        </button>
        <button
          type="button"
          aria-label={`${t(lang, "delete")} ${item.name}`}
          onClick={() => setDeleteItemRef(item.ref)}
          className={`${iconBtnCls} hover:text-red-500`}
        >
          <Trash2 size={13} />
        </button>
      </div>
    );
  }

  function renderFolder(folder: GeoFolder, depth: number) {
    const children = childFolders(folders, folder.id);
    const ownItems = items.filter((i) => i.folderId === folder.id);
    const isCollapsed = collapsed.includes(folder.id);
    const chainHidden = isFolderChainHidden(folders, folder.id);
    const count = descendantItemCount(folder.id);
    return (
      <div key={folder.id}>
        <div className="flex items-center gap-1 py-0.5" style={{ paddingInlineStart: depth * 18 }}>
          {children.length > 0 || ownItems.length > 0 ? (
            <button
              type="button"
              aria-expanded={!isCollapsed}
              aria-label={folder.name}
              onClick={() =>
                setCollapsed((prev) =>
                  prev.includes(folder.id)
                    ? prev.filter((x) => x !== folder.id)
                    : [...prev, folder.id],
                )
              }
              className="p-1 rounded-lg text-surface-400 shrink-0"
            >
              <ChevronRight
                size={14}
                className={`transition-transform rtl:rotate-180 ${
                  isCollapsed ? "" : "rotate-90 rtl:-rotate-90"
                }`}
              />
            </button>
          ) : (
            <span className="w-6 shrink-0" />
          )}
          <button
            type="button"
            aria-label={`${chainHidden ? t(lang, "show") : t(lang, "hide")} ${folder.name}`}
            aria-pressed={!chainHidden}
            onClick={() => toggleFolderHidden(folder)}
            className="p-1.5 rounded-lg text-surface-400 hover:text-accent-500 shrink-0"
          >
            {chainHidden ? <EyeOff size={14} /> : <Eye size={14} className="text-accent-500" />}
          </button>
          <Folder size={14} className="text-accent-500 shrink-0" aria-hidden="true" />
          {editingFolderId === folder.id ? (
            <input
              autoFocus
              value={editingName}
              aria-label={t(lang, "layerManagerFolderName")}
              onChange={(e) => setEditingName(e.target.value)}
              onBlur={() => commitRename(folder.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitRename(folder.id);
                if (e.key === "Escape") setEditingFolderId(null);
              }}
              className="flex-1 min-w-0 glass rounded-lg px-2 py-1 text-xs outline-hidden focus:ring-2 focus:ring-accent-500/40"
            />
          ) : (
            <button
              type="button"
              onClick={() => {
                setEditingFolderId(folder.id);
                setEditingName(folder.name);
              }}
              className={`flex-1 min-w-0 text-start text-xs px-1.5 py-1.5 rounded-lg hover:bg-surface-100 dark:hover:bg-surface-800/60 transition-colors truncate ${
                chainHidden ? "text-surface-400" : "font-semibold"
              }`}
            >
              {folder.name}
            </button>
          )}
          <span className="text-[10px] text-surface-400 shrink-0" dir="ltr">
            {count}
          </span>
          <button
            type="button"
            aria-label={`${t(lang, "layerManagerAddSubfolder")} ${folder.name}`}
            onClick={() => {
              const created = createFolder(folder.id, t(lang, "newFolder"));
              if (created) {
                setEditingFolderId(created.id);
                setEditingName(created.name);
              }
            }}
            className={iconBtnCls}
          >
            <FolderPlus size={13} />
          </button>
          <button
            type="button"
            aria-label={`${t(lang, "layerManagerMoveTo")} ${folder.name}`}
            onClick={() => setMoveTarget({ type: "folder", id: folder.id })}
            className={iconBtnCls}
          >
            <FolderInput size={13} />
          </button>
          <button
            type="button"
            aria-label={`${t(lang, "edit")} ${folder.name}`}
            onClick={() => {
              setEditingFolderId(folder.id);
              setEditingName(folder.name);
            }}
            className={iconBtnCls}
          >
            <Pencil size={13} />
          </button>
          <button
            type="button"
            aria-label={`${t(lang, "delete")} ${folder.name}`}
            onClick={() => setDeleteFolderId(folder.id)}
            className={`${iconBtnCls} hover:text-red-500`}
          >
            <Trash2 size={13} />
          </button>
        </div>
        {!isCollapsed && (
          <div>
            {children.map((child) => renderFolder(child, depth + 1))}
            {ownItems.map((item) => renderItemRow(item, depth + 1))}
          </div>
        )}
      </div>
    );
  }

  const roots = childFolders(folders, undefined);
  const isEmpty = folders.length === 0 && items.length === 0;
  const deleteFolder = deleteFolderId ? folderById(folders, deleteFolderId) : undefined;
  const deleteTargetItem = deleteItemRef
    ? items.find((i) => i.ref.id === deleteItemRef.id && i.ref.kind === deleteItemRef.kind)
    : undefined;

  return (
    <section className="glass rounded-2xl p-4">
      <h3 className="text-sm font-semibold mb-3 flex items-center gap-2">
        <Folder size={15} className="text-accent-500" />
        {t(lang, "layerManager")}
      </h3>

      <TimelineBar />

      <form
        className="flex gap-2 mb-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (createFolder(undefined, newFolderName)) setNewFolderName("");
        }}
      >
        <input
          value={newFolderName}
          onChange={(e) => setNewFolderName(e.target.value)}
          placeholder={t(lang, "newFolder")}
          aria-label={t(lang, "layerManagerFolderName")}
          className="flex-1 min-w-0 glass rounded-xl px-3 py-2 text-sm outline-hidden focus:ring-2 focus:ring-accent-500/40"
        />
        <button
          type="submit"
          disabled={!newFolderName.trim()}
          aria-label={t(lang, "newFolder")}
          className="px-3 py-2 rounded-xl bg-accent-600 hover:bg-accent-700 text-white disabled:opacity-50 shrink-0"
        >
          <Plus size={15} />
        </button>
      </form>

      {isEmpty ? (
        <p className="text-xs text-surface-400 py-3 text-center">{t(lang, "layerManagerEmpty")}</p>
      ) : (
        <div>
          {roots.map((folder) => renderFolder(folder, 0))}
          {ungroupedItems.length > 0 && (
            <div>
              {roots.length > 0 && (
                <p className="text-[11px] font-semibold text-surface-400 mt-2 mb-1">
                  {t(lang, "layerManagerUngrouped")}
                </p>
              )}
              {ungroupedItems.map((item) => renderItemRow(item, roots.length > 0 ? 1 : 0))}
            </div>
          )}
        </div>
      )}

      <Sheet
        open={moveTarget !== null}
        onClose={() => setMoveTarget(null)}
        title={t(lang, "layerManagerMoveTo")}
        lang={lang}
      >
        <div className="space-y-1">
          {moveChoices().map((choice) => {
            const selected = (choice.id || undefined) === (currentFolderOfTarget() || undefined);
            return (
              <button
                key={choice.id ?? "__root__"}
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => applyMove(choice.id)}
                className={`w-full text-start text-sm px-3 py-2.5 rounded-xl transition-colors ${
                  selected
                    ? "bg-accent-500/15 text-accent-600 dark:text-accent-400 font-semibold ring-2 ring-accent-500/50"
                    : "hover:bg-surface-200/60 dark:hover:bg-surface-800/60"
                }`}
                style={{ paddingInlineStart: 12 + choice.depth * 18 }}
              >
                {choice.label}
              </button>
            );
          })}
        </div>
      </Sheet>

      <ConfirmDialog
        open={deleteFolderId !== null}
        title={t(lang, "confirmDelete")}
        message={`${t(lang, "layerManagerDeleteFolderMsg")} — ${deleteFolder?.name ?? ""}`}
        onConfirm={confirmDeleteFolder}
        onCancel={() => setDeleteFolderId(null)}
      />
      <ConfirmDialog
        open={deleteItemRef !== null}
        title={t(lang, "confirmDelete")}
        message={`${t(lang, "confirmDeleteItem")} — ${deleteTargetItem?.name ?? ""}`}
        onConfirm={() => {
          if (deleteItemRef) deleteItem(deleteItemRef);
          setDeleteItemRef(null);
        }}
        onCancel={() => setDeleteItemRef(null)}
      />
    </section>
  );
}
