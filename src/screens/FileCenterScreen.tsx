import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Upload,
  FolderPlus,
  Search,
  Folder,
  FolderOpen,
  ChevronLeft,
  ChevronRight,
  MoreVertical,
  Eye,
  Pencil,
  FolderInput,
  Info,
  Lock,
  Download,
  ExternalLink,
  RefreshCw,
  X,
  CheckSquare,
  Square,
  LayoutGrid,
  List,
  RotateCcw,
  Files,
  Star,
  Trash2,
  Copy,
  StickyNote,
} from "lucide-react";
import { useApp } from "@/context/AppContext";
import { t, type TranslationKey } from "@/lib/i18n";
import {
  applyCenterFolderMove,
  applyCenterFolderRemoval,
  applyFileFavorite,
  applyFileRename,
  categoryOfFile,
  centerFolderAncestors,
  centerFolderDeletePlan,
  centerFolderNameError,
  centerFolderOptions,
  fileNameError,
  fileReferences,
  queryCenterFiles,
  restoreFileSnapshot,
  snapshotFiles,
  type FileCategory,
  type FileCategoryFilter,
  type FileReferenceKind,
  type FileSortKey,
  type FileSnapshotEntry,
} from "@/lib/fileCenter";
import {
  deleteStoredFile,
  deleteStoredFilesBulk,
  moveStoredFilesBulk,
  editedFileError,
  extOf,
  importFile,
  listStoredFiles,
  downloadStoredFile,
  formatBytes,
  replaceStoredFileContent,
  retrieveFileBlob,
  updateStoredFile,
  type FileModule,
  type StoredFile,
} from "@/lib/fileService";
import { openFileExternally, type ExternalOpenStatus } from "@/lib/externalOpen";
import { uid, type Folder as FolderType } from "@/lib/dataStore";
import { FileTypeIcon } from "@/components/FileTypeIcon";
import { EmptyState } from "@/components/EmptyState";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { CustomSelect } from "@/components/CustomSelect";
import { Modal } from "@/components/Modal";
import { PreviewModal } from "@/components/PreviewModal";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const CATEGORY_FILTERS: Array<{ value: FileCategoryFilter; key: TranslationKey }> = [
  { value: "all", key: "all" },
  { value: "word", key: "catWord" },
  { value: "pdf", key: "catPdf" },
  { value: "excel", key: "catExcel" },
  { value: "powerpoint", key: "catPowerpoint" },
  { value: "image", key: "catImages" },
  { value: "text", key: "catText" },
  { value: "other", key: "catOther" },
];

const CATEGORY_LABEL_KEYS: Record<FileCategory, TranslationKey> = {
  word: "catWord",
  pdf: "catPdf",
  excel: "catExcel",
  powerpoint: "catPowerpoint",
  image: "catImages",
  text: "catText",
  other: "catOther",
};

const MODULE_LABEL_KEYS: Record<FileModule, TranslationKey> = {
  workspace: "workspace",
  presentation: "presentations",
  report: "reports",
  project: "projects",
};

const EXTERNAL_OPEN_TOAST_KEYS: Record<ExternalOpenStatus, TranslationKey> = {
  opened: "externalOpenLaunched",
  shared: "externalOpenShared",
  downloaded: "externalOpenDownloaded",
  cancelled: "externalOpenCancelled",
  "no-app": "externalOpenNoApp",
  missing: "externalOpenMissing",
  unsupported: "externalOpenUnsupported",
  failed: "externalOpenFailed",
};

function replaceErrorKey(error: string | undefined): TranslationKey {
  if (error === "changed") return "replaceEditedChanged";
  if (error === "empty") return "replaceEditedEmpty";
  if (error === "extension") return "replaceEditedExtMismatch";
  return "replaceEditedFailed";
}

function referenceLabelKey(ref: FileReferenceKind): TranslationKey {
  if (ref === "marker") return "refMarker";
  if (ref === "project") return "refProject";
  return "refCustomMap";
}

const REPORTS_ACCEPT =
  ".doc,.docx,.rtf,.odt,.pdf,.xls,.xlsx,.csv,.ppt,.pptx,.txt,.md,.json,.xml,.log,.png,.jpg,.jpeg,.webp,.svg,.gif,.avif,.bmp,.zip,.rar,.7z";

/** Native-first action label per file kind (Word/Excel/PowerPoint/PDF/images). */
function externalOpenLabelKey(file: StoredFile): TranslationKey {
  const category = categoryOfFile(file.name, file.type);
  if (category === "word") return "openInWord";
  if (category === "excel") return "openInExcel";
  if (category === "powerpoint") return "openInPowerPoint";
  if (category === "pdf") return "openInPdf";
  if (category === "image") return "openInImages";
  return "openExternal";
}

export function FileCenterPage({
  variant = "center",
}: {
  variant?: "center" | "reports";
} = {}) {
  const { data, files, setFiles, mutate, logActivity, showToast } = useApp();
  const lang = data.language;
  const isReports = variant === "reports";

  const [rawFolderId, setRawFolderId] = useState<string | null>(null);
  const [category, setCategory] = useState<FileCategoryFilter>("all");
  const [query, setQuery] = useState("");
  const [sortKey, setSortKey] = useState<FileSortKey>("date");
  const [view, setView] = useState<"grid" | "list">("grid");
  const [favOnly, setFavOnly] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [folderName, setFolderName] = useState("");
  const [renameTarget, setRenameTarget] = useState<StoredFile | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [renameError, setRenameError] = useState<string | null>(null);
  const [moveRequest, setMoveRequest] = useState<{ ids: string[]; batch: boolean } | null>(null);
  const [infoTarget, setInfoTarget] = useState<StoredFile | null>(null);
  const [previewTarget, setPreviewTarget] = useState<StoredFile | null>(null);
  const [busyImport, setBusyImport] = useState(false);
  const [replaceCheck, setReplaceCheck] = useState<{
    target: StoredFile;
    edited: File;
  } | null>(null);
  const [replaceBusy, setReplaceBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<StoredFile | null>(null);
  const [notesTarget, setNotesTarget] = useState<StoredFile | null>(null);
  const [notesValue, setNotesValue] = useState("");
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [openNotice, setOpenNotice] = useState<{
    file: StoredFile;
    status: ExternalOpenStatus;
  } | null>(null);
  const [undo, setUndo] = useState<
    | { kind: "files"; snapshot: FileSnapshotEntry[]; labelKey: TranslationKey }
    | { kind: "folderRename"; folderId: string; previousName: string; labelKey: TranslationKey }
    | {
        kind: "folderDelete";
        folder: FolderType;
        snapshot: FileSnapshotEntry[];
        subfolderParents: Array<{ id: string; parentId: string | null }>;
        labelKey: TranslationKey;
      }
    | null
  >(() => {
    // Restore a persisted folder undo (rename/delete) after a reload.
    const pending = data.pendingCenterUndo;
    if (!pending) return null;
    return pending.kind === "folderRename"
      ? { ...pending }
      : { ...pending, snapshot: pending.snapshot as FileSnapshotEntry[] };
  });
  // Restore a persisted folder undo when app data finishes loading (or when
  // it appears) and no session undo is currently showing.
  const pendingCenterUndo = data.pendingCenterUndo;
  useEffect(() => {
    if (undo || !pendingCenterUndo) return;
    setUndo(
      pendingCenterUndo.kind === "folderRename"
        ? { ...pendingCenterUndo }
        : { ...pendingCenterUndo, snapshot: pendingCenterUndo.snapshot as FileSnapshotEntry[] },
    );
  }, [undo, pendingCenterUndo]);
  const [folderRenameTarget, setFolderRenameTarget] = useState<FolderType | null>(null);
  const [folderRenameValue, setFolderRenameValue] = useState("");
  const [folderRenameError, setFolderRenameError] = useState<string | null>(null);
  const [folderDeleteTarget, setFolderDeleteTarget] = useState<FolderType | null>(null);
  const [folderDeleting, setFolderDeleting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const replaceTargetRef = useRef<StoredFile | null>(null);

  const centerFolders = useMemo(
    () => data.folders.filter((f) => f.scope === "center"),
    [data.folders],
  );
  const folderId =
    rawFolderId && centerFolders.some((f) => f.id === rawFolderId) ? rawFolderId : null;
  const subFolders = useMemo(
    () =>
      centerFolders
        .filter((f) => f.parentId === folderId)
        .sort((a, b) => a.name.localeCompare(b.name) || a.createdAt - b.createdAt),
    [centerFolders, folderId],
  );
  const crumbs = useMemo(
    () => centerFolderAncestors(centerFolders, folderId),
    [centerFolders, folderId],
  );
  const moveFolderOptions = useMemo(() => centerFolderOptions(data.folders), [data.folders]);

  const visible = useMemo(
    () =>
      queryCenterFiles(files, {
        folderId,
        category,
        query,
        sortKey,
        favoriteOnly: isReports && favOnly,
      }),
    [files, folderId, category, query, sortKey, isReports, favOnly],
  );

  const protectionById = useMemo(() => {
    const map = new Map<string, FileReferenceKind[]>();
    for (const file of files) {
      if (file.markerOwned) continue;
      const refs = fileReferences(file.id, data);
      if (refs.length > 0) map.set(file.id, refs);
    }
    return map;
  }, [files, data]);

  const selectableVisible = useMemo(
    () => visible.filter((f) => !protectionById.has(f.id)),
    [visible, protectionById],
  );
  const selectedVisibleIds = useMemo(
    () => visible.filter((f) => selected.has(f.id) && !protectionById.has(f.id)).map((f) => f.id),
    [visible, selected, protectionById],
  );
  const allSelectableSelected =
    selectableVisible.length > 0 && selectableVisible.every((f) => selected.has(f.id));

  function navigateToFolder(id: string | null) {
    setRawFolderId(id);
    setSelected(new Set());
  }

  function toggleSelect(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAll() {
    if (allSelectableSelected) {
      setSelected(new Set());
      return;
    }
    setSelected(new Set(selectableVisible.map((f) => f.id)));
  }

  async function handleImport(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setBusyImport(true);
    let imported = 0;
    let dupes = 0;
    let failed = 0;
    try {
      for (const file of Array.from(fileList)) {
        // User-picked files only; imported as a TIU copy (never moves or
        // alters the device original). Center folder is metadata-only and
        // centerOnly keeps the import out of module file browsers.
        const res = await importFile(
          file,
          "workspace",
          null,
          folderId ? folderId : undefined,
          true,
        );
        if (res.ok && !res.duplicate) imported += 1;
        else if (res.duplicate) dupes += 1;
        else failed += 1;
      }
      const fresh = await listStoredFiles();
      await setFiles(() => fresh);
      if (imported > 0) {
        void logActivity("import", t(lang, "importSuccess"), `${imported} ${t(lang, "files")}`);
        showToast(t(lang, "importSuccess"));
      }
      if (dupes > 0) showToast(t(lang, "importDup"));
      if (failed > 0) showToast(t(lang, "importFail"));
    } catch {
      showToast(t(lang, "importFail"));
    } finally {
      setBusyImport(false);
    }
  }

  async function createFolder() {
    const name = folderName.trim();
    if (!name) return;
    const folder: FolderType = {
      id: uid("fold"),
      name,
      parentId: folderId,
      scope: "center",
      createdAt: Date.now(),
    };
    const saved = await mutate((d) => ({ ...d, folders: [...d.folders, folder] }));
    if (!saved) return;
    showToast(t(lang, "folderCreated"));
    setFolderName("");
    setNewFolderOpen(false);
  }

  function openFolderRename(folder: FolderType) {
    setFolderRenameTarget(folder);
    setFolderRenameValue(folder.name);
    setFolderRenameError(null);
  }

  async function handleFolderRename() {
    const target = folderRenameTarget
      ? (centerFolders.find((f) => f.id === folderRenameTarget.id) ?? null)
      : null;
    if (!target) return;
    const error = centerFolderNameError(
      folderRenameValue,
      data.folders,
      target.parentId ?? null,
      target.id,
    );
    if (error === "duplicate") {
      setFolderRenameError(t(lang, "folderNameDuplicate"));
      return;
    }
    if (error) {
      setFolderRenameError(t(lang, "invalidFolderName"));
      return;
    }
    const trimmed = folderRenameValue.trim();
    if (trimmed === target.name) {
      setFolderRenameTarget(null);
      setFolderRenameError(null);
      return;
    }
    const previousName = target.name;
    const saved = await mutate((d) => ({
      ...d,
      folders: d.folders.map((f) => (f.id === target.id ? { ...f, name: trimmed } : f)),
      pendingCenterUndo: {
        kind: "folderRename",
        folderId: target.id,
        previousName,
        labelKey: "renamedUndo",
      },
    }));
    if (!saved) {
      showToast(t(lang, "saveFailed"));
      return;
    }
    setUndo({ kind: "folderRename", folderId: target.id, previousName, labelKey: "renamedUndo" });
    void logActivity("rename", previousName, t(lang, "folderRenamed"));
    showToast(t(lang, "folderRenamed"));
    setFolderRenameTarget(null);
    setFolderRenameError(null);
  }

  function folderHasProtectedDirectFiles(folderIdToCheck: string): boolean {
    return files.some(
      (f) =>
        !f.markerOwned &&
        (f.centerFolderId ?? null) === folderIdToCheck &&
        protectionById.has(f.id),
    );
  }

  function openDeleteFolder(folder: FolderType) {
    // Linked (protected) files are never moved by folder deletion.
    if (folderHasProtectedDirectFiles(folder.id)) {
      showToast(t(lang, "deleteProtected"));
      return;
    }
    setFolderDeleteTarget(folder);
  }

  async function handleDeleteFolder() {
    if (!folderDeleteTarget || folderDeleting) return;
    const target = centerFolders.find((f) => f.id === folderDeleteTarget.id);
    if (!target) {
      setFolderDeleteTarget(null);
      return;
    }
    if (folderHasProtectedDirectFiles(target.id)) {
      setFolderDeleteTarget(null);
      showToast(t(lang, "deleteProtected"));
      return;
    }
    const plan = centerFolderDeletePlan(data.folders, files, target.id);
    if (!plan) {
      setFolderDeleteTarget(null);
      return;
    }
    const subfolderParents = plan.directSubfolderIds.flatMap((id) => {
      const sub = centerFolders.find((f) => f.id === id);
      return sub ? [{ id, parentId: sub.parentId ?? null }] : [];
    });
    const snapshot = snapshotFiles(files, plan.directFileIds);
    setFolderDeleting(true);
    try {
      // 1) Move the folder's direct files to the parent/root first and only
      // proceed when that metadata write is confirmed. No file record or
      // blob is ever deleted here.
      if (plan.directFileIds.length > 0) {
        const nextFiles = applyCenterFolderMove(files, plan.directFileIds, plan.destinationId);
        const filesSaved = await setFiles(() => nextFiles);
        if (!filesSaved) {
          showToast(t(lang, "saveFailed"));
          return;
        }
      }
      // 2) Remove only the folder record and reparent its direct
      // subfolders in the same write. If this save fails, the (now empty)
      // folder still exists with its items safely moved out.
      const saved = await mutate((d) => ({
        ...d,
        folders: applyCenterFolderRemoval(d.folders, target.id),
        pendingCenterUndo: {
          kind: "folderDelete",
          folder: target,
          snapshot,
          subfolderParents,
          labelKey: "folderDeletedUndo",
        },
      }));
      if (!saved) {
        showToast(t(lang, "saveFailed"));
        return;
      }
      setUndo({
        kind: "folderDelete",
        folder: target,
        snapshot,
        subfolderParents,
        labelKey: "folderDeletedUndo",
      });
      void logActivity("delete", target.name, t(lang, "folderDeleted"));
      showToast(t(lang, "folderDeleted"));
    } catch {
      showToast(t(lang, "saveFailed"));
    } finally {
      setFolderDeleting(false);
      setFolderDeleteTarget(null);
    }
  }

  function openRename(file: StoredFile) {
    if (protectionById.has(file.id)) return;
    setRenameTarget(file);
    setRenameValue(file.name);
    setRenameError(null);
  }

  async function handleRename() {
    if (!renameTarget || protectionById.has(renameTarget.id)) return;
    if (fileNameError(renameValue)) {
      setRenameError(t(lang, "invalidFileName"));
      return;
    }
    const trimmed = renameValue.trim();
    if (trimmed === renameTarget.name) {
      setRenameTarget(null);
      setRenameError(null);
      return;
    }
    if (extOf(trimmed) !== extOf(renameTarget.name)) {
      setRenameError(t(lang, "renameExtensionMismatch"));
      return;
    }
    const wanted = trimmed.toLowerCase();
    const duplicate = files.some(
      (f) =>
        f.id !== renameTarget.id &&
        (f.centerFolderId ?? null) === (renameTarget.centerFolderId ?? null) &&
        f.name.trim().toLowerCase() === wanted,
    );
    if (duplicate) {
      setRenameError(t(lang, "fileNameDuplicate"));
      return;
    }
    // Keep the original extension's exact casing in the saved name.
    const originalExt =
      renameTarget.name.split(".").length > 1 ? renameTarget.name.split(".").pop()! : "";
    const finalName = originalExt
      ? `${trimmed.slice(0, trimmed.length - originalExt.length - 1)}.${originalExt}`
      : trimmed;
    const snapshot = snapshotFiles(files, [renameTarget.id]);
    try {
      await updateStoredFile(renameTarget.id, { name: finalName });
    } catch {
      showToast(t(lang, "saveFailed"));
      return;
    }
    const next = applyFileRename(files, renameTarget.id, finalName);
    setFiles(() => next);
    setUndo({ kind: "files", snapshot, labelKey: "renamedUndo" });
    void logActivity("rename", renameTarget.name, t(lang, "fileRenamed"));
    showToast(t(lang, "fileRenamed"));
    setRenameTarget(null);
    setRenameError(null);
  }

  async function handleDuplicate(file: StoredFile) {
    let blob: Blob | null = null;
    try {
      blob = await retrieveFileBlob(file.id);
    } catch {
      blob = null;
    }
    if (!blob) {
      showToast(t(lang, "saveFailed"));
      return;
    }
    const copyName = /(\.[^.]+)$/.test(file.name)
      ? file.name.replace(/(\.[^.]+)$/, " (copy)$1")
      : `${file.name} (copy)`;
    const copyFile = new File([blob], copyName, { type: file.type });
    let res;
    try {
      res = await importFile(
        copyFile,
        file.moduleId,
        file.folderId ?? null,
        file.centerFolderId,
        file.centerOnly,
        { allowDuplicate: true },
      );
    } catch {
      showToast(t(lang, "importFail"));
      return;
    }
    if (!res.ok || res.duplicate) {
      showToast(t(lang, "importFail"));
      return;
    }
    const fresh = await listStoredFiles();
    await setFiles(() => fresh);
    void logActivity("import", t(lang, "importSuccess"), copyName);
    showToast(t(lang, "importSuccess"));
  }

  function openNotes(file: StoredFile) {
    setNotesTarget(file);
    setNotesValue(file.notes ?? "");
  }

  async function handleSaveNotes() {
    if (!notesTarget) return;
    try {
      await updateStoredFile(notesTarget.id, { notes: notesValue });
    } catch {
      showToast(t(lang, "saveFailed"));
      return;
    }
    setFiles((prev) =>
      prev.map((f) =>
        f.id === notesTarget.id ? { ...f, notes: notesValue, updatedAt: Date.now() } : f,
      ),
    );
    showToast(t(lang, "notesSaved"));
    setNotesTarget(null);
  }

  function openMove(ids: string[]) {
    const movable = ids.filter((id) => {
      const file = files.find((f) => f.id === id);
      return !!file && !protectionById.has(id);
    });
    if (movable.length === 0) return;
    setMoveRequest({ ids: movable, batch: movable.length > 1 });
  }

  async function handleMoveTo(destination: string | null) {
    if (!moveRequest) return;
    if (destination !== null && !centerFolders.some((f) => f.id === destination)) {
      showToast(t(lang, "saveFailed"));
      return;
    }
    const ids = moveRequest.ids.filter((id) => {
      const file = files.find((f) => f.id === id);
      return !!file && !protectionById.has(id) && (file.centerFolderId ?? null) !== destination;
    });
    if (ids.length === 0) {
      setMoveRequest(null);
      return;
    }
    const snapshot = snapshotFiles(files, ids);
    let next: StoredFile[];
    try {
      next = await moveStoredFilesBulk(ids, destination, { centerFolder: true });
    } catch {
      showToast(t(lang, "saveFailed"));
      return;
    }
    setFiles(() => next);
    setUndo({ kind: "files", snapshot, labelKey: "movedUndo" });
    const first = files.find((f) => f.id === ids[0]);
    const detail = ids.length > 1 ? `${ids.length} ${t(lang, "files")}` : (first?.name ?? "");
    void logActivity("move", detail, t(lang, "fileMoved"));
    showToast(t(lang, "fileMoved"));
    setMoveRequest(null);
    setSelected((prev) => {
      if (prev.size === 0) return prev;
      const nextSelected = new Set(prev);
      for (const id of ids) nextSelected.delete(id);
      return nextSelected;
    });
  }

  function dismissUndo() {
    // A dismissed undo must not resurrect after a reload: clear the
    // persisted snapshot first, then hide the bar.
    if (!data.pendingCenterUndo) {
      setUndo(null);
      return;
    }
    void mutate((d) => ({ ...d, pendingCenterUndo: null })).then((saved) => {
      if (saved) setUndo(null);
    });
  }

  async function handleUndo() {
    if (!undo) return;
    if (undo.kind === "folderRename") {
      const saved = await mutate((d) => ({
        ...d,
        folders: d.folders.map((f) =>
          f.id === undo.folderId ? { ...f, name: undo.previousName } : f,
        ),
        pendingCenterUndo: null,
      }));
      if (!saved) return;
      setUndo(null);
      showToast(t(lang, "undoApplied"));
      return;
    }
    if (undo.kind === "folderDelete") {
      const filesSaved = await setFiles((prev) => restoreFileSnapshot(prev, undo.snapshot));
      if (!filesSaved) return;
      const previousParentById = new Map(undo.subfolderParents.map((s) => [s.id, s.parentId]));
      const saved = await mutate((d) => {
        const restored = d.folders.some((f) => f.id === undo.folder.id)
          ? d.folders
          : [...d.folders, undo.folder];
        return {
          ...d,
          pendingCenterUndo: null,
          folders: restored.map((f) =>
            previousParentById.has(f.id)
              ? { ...f, parentId: previousParentById.get(f.id) ?? null }
              : f,
          ),
        };
      });
      if (!saved) return;
      setUndo(null);
      showToast(t(lang, "undoApplied"));
      return;
    }
    const next = restoreFileSnapshot(files, undo.snapshot);
    const saved = await setFiles(() => next);
    if (!saved) return;
    setUndo(null);
    showToast(t(lang, "undoApplied"));
  }

  async function handleOpenExternal(file: StoredFile) {
    setOpenNotice(null);
    try {
      const result = await openFileExternally(file);
      showToast(t(lang, EXTERNAL_OPEN_TOAST_KEYS[result.status]));
      if (isReports && (result.status === "no-app" || result.status === "failed")) {
        setOpenNotice({ file, status: result.status });
      }
    } catch {
      showToast(t(lang, "externalOpenFailed"));
      if (isReports) setOpenNotice({ file, status: "failed" });
    }
  }

  async function handleToggleFavorite(file: StoredFile) {
    if (!isReports) return;
    const saved = await setFiles((prev) => {
      const current = prev.find((f) => f.id === file.id);
      if (!current) return prev;
      return applyFileFavorite(prev, file.id, !current.favorite);
    });
    if (!saved) return;
  }

  async function handleBulkDelete() {
    const targetIds = selectedVisibleIds.filter((id) => !protectionById.has(id));
    if (targetIds.length === 0) {
      setBulkDeleteOpen(false);
      return;
    }
    try {
      await deleteStoredFilesBulk(targetIds);
    } catch {
      // Atomic operation failed: nothing was deleted, selection and the
      // confirmation dialog stay as they were.
      showToast(t(lang, "saveFailed"));
      return;
    }
    setBulkDeleteOpen(false);
    const fresh = await listStoredFiles();
    setFiles(() => fresh);
    setSelected(new Set());
    void logActivity("delete", `${targetIds.length} ${t(lang, "files")}`, t(lang, "fileDeleted"));
    showToast(t(lang, "fileDeleted"));
  }

  async function handleDeleteFile() {
    if (!deleteTarget || deleting) return;
    const target = deleteTarget;
    if (target.markerOwned || fileReferences(target.id, data).length > 0) {
      setDeleteTarget(null);
      showToast(t(lang, "deleteProtected"));
      return;
    }
    setDeleting(true);
    try {
      await deleteStoredFile(target.id);
      await setFiles((prev) => prev.filter((f) => f.id !== target.id));
      if (openNotice?.file.id === target.id) setOpenNotice(null);
      void logActivity("delete", target.name, t(lang, "fileDeleted"));
      showToast(t(lang, "fileDeleted"));
      setDeleteTarget(null);
    } catch {
      showToast(t(lang, "deleteFileFailed"));
    } finally {
      setDeleting(false);
    }
  }

  function requestReplace(file: StoredFile) {
    replaceTargetRef.current = file;
    if (replaceInputRef.current) {
      replaceInputRef.current.value = "";
      replaceInputRef.current.click();
    }
  }

  function handleEditedFileSelected(fileList: FileList | null) {
    const edited = fileList?.[0];
    const target = replaceTargetRef.current;
    replaceTargetRef.current = null;
    if (!edited || !target) return;
    const error = editedFileError(target.name, edited.name, edited.size);
    if (error === "empty") {
      showToast(t(lang, "replaceEditedEmpty"));
      return;
    }
    if (error === "extension") {
      showToast(t(lang, "replaceEditedExtMismatch"));
      return;
    }
    setReplaceCheck({ target, edited });
  }

  async function handleConfirmReplace() {
    if (!replaceCheck || replaceBusy) return;
    const { target, edited } = replaceCheck;
    setReplaceBusy(true);
    try {
      const result = await replaceStoredFileContent(target.id, edited, edited.name, {
        expectedHash: target.hash,
      });
      if (!result.ok) {
        showToast(t(lang, replaceErrorKey(result.error)));
        setReplaceCheck(null);
        return;
      }
      if (result.unchanged) {
        showToast(t(lang, "replaceEditedNoChange"));
        setReplaceCheck(null);
        return;
      }
      let fresh: StoredFile[];
      try {
        fresh = await listStoredFiles();
      } catch {
        fresh = files.map((f) => (f.id === target.id && result.file ? result.file : f));
      }
      await setFiles(() => fresh);
      setReplaceCheck(null);
      void logActivity("update", target.name, t(lang, "replaceEditedSuccess"));
      showToast(t(lang, "replaceEditedSuccess"));
    } catch {
      showToast(t(lang, "replaceEditedFailed"));
      setReplaceCheck(null);
    } finally {
      setReplaceBusy(false);
    }
  }

  const infoFile = infoTarget ? (files.find((f) => f.id === infoTarget.id) ?? infoTarget) : null;
  const infoRefs = infoFile ? (protectionById.get(infoFile.id) ?? []) : [];

  return (
    <div className="space-y-5 max-w-7xl mx-auto">
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={isReports ? REPORTS_ACCEPT : undefined}
        aria-label={t(lang, "importFromDevice")}
        className="hidden"
        onChange={(e) => {
          void handleImport(e.target.files);
          e.target.value = "";
        }}
      />
      {!isReports && (
        <input
          ref={replaceInputRef}
          type="file"
          aria-label={t(lang, "updateFromEdited")}
          className="hidden"
          onChange={(e) => {
            handleEditedFileSelected(e.target.files);
            e.target.value = "";
          }}
        />
      )}

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={busyImport}
          className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-accent-600 hover:bg-accent-700 disabled:opacity-50 text-white text-sm font-medium transition-colors"
        >
          <Upload size={16} />
          {busyImport ? t(lang, "importing") : t(lang, "importFromDevice")}
        </button>
        <button
          type="button"
          onClick={() => setNewFolderOpen(true)}
          className="flex items-center gap-2 px-4 py-2.5 rounded-xl glass text-sm font-medium hover:border-accent-500/40 transition-all"
        >
          <FolderPlus size={16} className="text-accent-500" />
          {t(lang, "newFolder")}
        </button>
        <div className="relative flex-1 min-w-40">
          <Search
            size={15}
            className="absolute start-3 top-1/2 -translate-y-1/2 text-surface-400"
          />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t(lang, "searchPlaceholder")}
            aria-label={t(lang, "searchPlaceholder")}
            className="w-full glass rounded-xl py-2.5 ps-9 pe-3 text-sm outline-hidden focus:ring-2 focus:ring-accent-500/40"
          />
        </div>
        <CustomSelect
          value={sortKey}
          onChange={(v) => setSortKey(v as FileSortKey)}
          ariaLabel={t(lang, "sort")}
          options={[
            { value: "date", label: t(lang, "sortDate") },
            { value: "name", label: t(lang, "sortName") },
            { value: "size", label: t(lang, "sortSize") },
            { value: "type", label: t(lang, "sortType") },
          ]}
          className="glass rounded-xl px-3 py-2.5 text-sm cursor-pointer bg-transparent flex items-center gap-2 shrink-0"
        />
        {isReports && (
          <button
            type="button"
            onClick={() => setFavOnly((value) => !value)}
            aria-label={t(lang, "favoritesOnly")}
            title={t(lang, "favoritesOnly")}
            aria-pressed={favOnly}
            className={`p-2.5 rounded-xl glass transition-all ${
              favOnly ? "text-amber-400 border-amber-400/40" : "text-surface-400"
            }`}
          >
            <Star size={16} className={favOnly ? "fill-amber-400" : ""} />
          </button>
        )}
        <button
          type="button"
          onClick={toggleSelectAll}
          disabled={selectableVisible.length === 0}
          aria-label={t(lang, "selectAllVisible")}
          title={t(lang, "selectAllVisible")}
          aria-pressed={allSelectableSelected}
          className={`p-2.5 rounded-xl glass transition-all disabled:opacity-40 ${
            allSelectableSelected ? "text-accent-500 border-accent-500/40" : ""
          }`}
        >
          {allSelectableSelected ? <CheckSquare size={16} /> : <Square size={16} />}
        </button>
        <div className="flex glass rounded-xl overflow-hidden">
          <button
            type="button"
            onClick={() => setView("grid")}
            className={`p-2.5 ${view === "grid" ? "text-accent-500 bg-accent-500/10" : "text-surface-400"}`}
            aria-label={t(lang, "grid")}
          >
            <LayoutGrid size={16} />
          </button>
          <button
            type="button"
            onClick={() => setView("list")}
            className={`p-2.5 ${view === "list" ? "text-accent-500 bg-accent-500/10" : "text-surface-400"}`}
            aria-label={t(lang, "list")}
          >
            <List size={16} />
          </button>
        </div>
      </div>

      {/* Open fallback notice (Reports): explain and offer download */}
      {isReports && openNotice && (
        <div
          role="alert"
          className="glass rounded-xl px-3 py-2.5 flex flex-wrap items-center gap-2 border border-amber-500/30 text-sm"
        >
          <span className="flex-1 min-w-40">
            {t(lang, openNotice.status === "failed" ? "externalOpenFailed" : "externalOpenNoApp")} —{" "}
            {openNotice.file.name}
          </span>
          <button
            type="button"
            onClick={() => void downloadStoredFile(openNotice.file.id)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent-600 hover:bg-accent-700 text-white text-xs font-medium"
          >
            <Download size={13} />
            {t(lang, "download")}
          </button>
          <button
            type="button"
            onClick={() => setOpenNotice(null)}
            aria-label={t(lang, "close")}
            className="p-1.5 rounded-lg text-surface-400 hover:text-accent-500"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Type filters */}
      <div
        className="flex flex-wrap items-center gap-2"
        role="group"
        aria-label={t(lang, "filter")}
      >
        {CATEGORY_FILTERS.map((item) => {
          const active = category === item.value;
          return (
            <button
              key={item.value}
              type="button"
              aria-pressed={active}
              onClick={() => setCategory(item.value)}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-all border ${
                active
                  ? "bg-accent-500/15 text-accent-600 dark:text-accent-400 border-accent-500/40"
                  : "glass border-transparent hover:border-accent-500/30 text-surface-600 dark:text-surface-300"
              }`}
            >
              {t(lang, item.key)}
            </button>
          );
        })}
      </div>

      {/* Undo bar */}
      {undo && (
        <div
          role="status"
          className="glass rounded-xl px-3 py-2.5 flex flex-wrap items-center gap-2 border border-accent-500/30 text-sm"
        >
          <span className="flex-1 min-w-40">{t(lang, undo.labelKey)}</span>
          <button
            type="button"
            onClick={() => void handleUndo()}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent-600 hover:bg-accent-700 text-white text-xs font-medium"
          >
            <RotateCcw size={13} />
            {t(lang, "undo")}
          </button>
          <button
            type="button"
            onClick={() => dismissUndo()}
            aria-label={t(lang, "close")}
            className="p-1.5 rounded-lg text-surface-400 hover:text-accent-500"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Multi-select bar */}
      {selectedVisibleIds.length > 0 && (
        <div className="glass rounded-xl px-3 py-2.5 flex flex-wrap items-center gap-2 border border-accent-500/30 text-sm">
          <span className="flex-1 min-w-32">
            {selectedVisibleIds.length} {t(lang, "files")}
          </span>
          <button
            type="button"
            onClick={() => openMove(selectedVisibleIds)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent-600 hover:bg-accent-700 text-white text-xs font-medium"
          >
            <FolderInput size={13} />
            {t(lang, "moveSelected")}
          </button>
          <button
            type="button"
            onClick={() => setBulkDeleteOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-medium"
          >
            <Trash2 size={13} />
            {t(lang, "delete")}
          </button>
          <button
            type="button"
            onClick={() => setSelected(new Set())}
            className="px-3 py-1.5 rounded-lg glass text-xs font-medium"
          >
            {t(lang, "clearSelection")}
          </button>
        </div>
      )}

      {/* Breadcrumb */}
      <div className="flex items-center gap-1.5 text-sm text-surface-500 dark:text-surface-400">
        <button
          type="button"
          onClick={() => navigateToFolder(null)}
          className={`hover:text-accent-500 transition-colors ${
            folderId === null ? "text-accent-500 font-medium" : ""
          }`}
        >
          {t(lang, "root")}
        </button>
        {crumbs.map((c) => (
          <React.Fragment key={c.id}>
            {lang === "ar" ? <ChevronLeft size={13} /> : <ChevronRight size={13} />}
            <button
              type="button"
              onClick={() => navigateToFolder(c.id)}
              className={`hover:text-accent-500 transition-colors ${
                c.id === folderId ? "text-accent-500 font-medium" : ""
              }`}
            >
              {c.name}
            </button>
          </React.Fragment>
        ))}
      </div>

      {/* Center folders */}
      {subFolders.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {subFolders.map((f) => (
            <div
              key={f.id}
              className="glass rounded-xl flex items-center hover:border-accent-500/40 transition-all group"
            >
              <button
                type="button"
                onClick={() => navigateToFolder(f.id)}
                className="flex-1 min-w-0 p-4 flex items-center gap-3 text-start"
              >
                <Folder size={20} className="text-amber-400 shrink-0" />
                <span className="text-sm font-medium truncate flex-1">{f.name}</span>
              </button>
              <div className="pe-2 shrink-0">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label={`${t(lang, "folderActions")}: ${f.name}`}
                      className="p-1.5 rounded-lg hover:bg-surface-200 dark:hover:bg-surface-700"
                    >
                      <MoreVertical size={16} />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    side="bottom"
                    sideOffset={4}
                    collisionPadding={12}
                    className="glass w-64 max-w-[calc(100vw-24px)] rounded-xl p-1.5 shadow-lg"
                  >
                    <ActionItem
                      icon={Pencil}
                      label={t(lang, "renameFolder")}
                      onClick={() => openFolderRename(f)}
                    />
                    <ActionItem
                      icon={Trash2}
                      label={t(lang, "deleteFolder")}
                      danger
                      onClick={() => openDeleteFolder(f)}
                    />
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Files */}
      {visible.length === 0 && subFolders.length === 0 ? (
        <EmptyState
          title={t(lang, "emptyTitle")}
          message={
            folderId || query.trim() || category !== "all" || (isReports && favOnly)
              ? t(lang, "noMatchingFiles")
              : t(lang, isReports ? "emptyReports" : "emptyFileCenter")
          }
          icon={<Files size={28} />}
        />
      ) : visible.length === 0 ? (
        <p className="text-sm text-surface-400 text-center py-10">{t(lang, "noMatchingFiles")}</p>
      ) : view === "grid" ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
          {visible.map((f) => {
            const refs = protectionById.get(f.id) ?? [];
            const protectedFile = refs.length > 0;
            const referenceHint = protectedFile
              ? `${t(lang, "protectedFileHint")} (${refs
                  .map((r) => t(lang, referenceLabelKey(r)))
                  .join(" · ")})`
              : undefined;
            return (
              <FileCard
                key={f.id}
                file={f}
                lang={lang}
                selected={selected.has(f.id)}
                protectedFile={protectedFile}
                referenceHint={referenceHint}
                reportsMode={isReports}
                onToggleSelect={() => {
                  if (!protectedFile) toggleSelect(f.id);
                }}
                onPreview={() => setPreviewTarget(f)}
                onDownload={() => void downloadStoredFile(f.id)}
                onOpenExternal={() => void handleOpenExternal(f)}
                onReplaceEdited={() => requestReplace(f)}
                onRename={() => openRename(f)}
                onMove={() => openMove([f.id])}
                onInfo={() => setInfoTarget(f)}
                onToggleFavorite={() => void handleToggleFavorite(f)}
                onDelete={() => setDeleteTarget(f)}
                {...(isReports
                  ? {
                      onDuplicate: () => void handleDuplicate(f),
                      onNotes: () => openNotes(f),
                    }
                  : {})}
              />
            );
          })}
        </div>
      ) : (
        <div className="glass rounded-2xl overflow-hidden">
          <ul className="divide-y divide-surface-100 dark:divide-surface-800/60">
            {visible.map((f) => {
              const refs = protectionById.get(f.id) ?? [];
              const protectedFile = refs.length > 0;
              const referenceHint = protectedFile
                ? `${t(lang, "protectedFileHint")} (${refs
                    .map((r) => t(lang, referenceLabelKey(r)))
                    .join(" · ")})`
                : undefined;
              return (
                <li
                  key={f.id}
                  className="flex items-center gap-3 px-4 py-3 hover:bg-surface-100/50 dark:hover:bg-surface-800/40 transition-colors"
                >
                  <input
                    type="checkbox"
                    checked={selected.has(f.id)}
                    disabled={protectedFile}
                    onChange={() => toggleSelect(f.id)}
                    aria-label={`${t(lang, "selectFile")}: ${f.name}`}
                    title={referenceHint}
                    className="h-4 w-4 accent-accent-500 cursor-pointer disabled:cursor-not-allowed"
                  />
                  <FileTypeIcon name={f.name} size={20} />
                  <button
                    type="button"
                    onClick={() => setPreviewTarget(f)}
                    className="text-sm flex-1 min-w-0 truncate text-start hover:text-accent-500 transition-colors"
                  >
                    {f.name}
                  </button>
                  {protectedFile && (
                    <span
                      title={referenceHint}
                      className="hidden sm:inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 shrink-0"
                    >
                      <Lock size={10} />
                      {t(lang, "locked")}
                    </span>
                  )}
                  <span className="text-[11px] text-surface-400 hidden sm:block">
                    {formatBytes(f.size)}
                  </span>
                  {isReports && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleToggleFavorite(f)}
                        aria-label={t(lang, f.favorite ? "removeFavorite" : "addFavorite")}
                        aria-pressed={f.favorite}
                        title={t(lang, f.favorite ? "removeFavorite" : "addFavorite")}
                        className="p-1.5 rounded-lg hover:bg-surface-200/70 dark:hover:bg-surface-700/70 shrink-0"
                      >
                        <Star
                          size={15}
                          className={
                            f.favorite ? "fill-amber-400 text-amber-400" : "text-surface-400"
                          }
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleOpenExternal(f)}
                        className="shrink-0 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-accent-500/15 hover:bg-accent-500/25 text-accent-600 dark:text-accent-400 text-[11px] font-medium border border-accent-500/30 transition-colors"
                      >
                        <ExternalLink size={12} />
                        {t(lang, externalOpenLabelKey(f))}
                      </button>
                    </>
                  )}
                  <FileActions
                    lang={lang}
                    protectedFile={protectedFile}
                    reportsMode={isReports}
                    isFavorite={f.favorite}
                    openLabel={isReports ? t(lang, externalOpenLabelKey(f)) : undefined}
                    onPreview={() => setPreviewTarget(f)}
                    onDownload={() => void downloadStoredFile(f.id)}
                    onOpenExternal={() => void handleOpenExternal(f)}
                    onReplaceEdited={() => requestReplace(f)}
                    onRename={() => openRename(f)}
                    onMove={() => openMove([f.id])}
                    onInfo={() => setInfoTarget(f)}
                    onToggleFavorite={() => void handleToggleFavorite(f)}
                    onDelete={() => setDeleteTarget(f)}
                    {...(isReports
                      ? {
                          onDuplicate: () => void handleDuplicate(f),
                          onNotes: () => openNotes(f),
                        }
                      : {})}
                  />
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* New folder modal */}
      <Modal
        open={newFolderOpen}
        onClose={() => setNewFolderOpen(false)}
        title={t(lang, "createFolder")}
        width="max-w-sm"
      >
        <input
          autoFocus
          value={folderName}
          onChange={(e) => setFolderName(e.target.value)}
          placeholder={t(lang, "folderName")}
          aria-label={t(lang, "folderName")}
          className="w-full glass rounded-xl px-4 py-2.5 text-sm outline-hidden focus:ring-2 focus:ring-accent-500/40"
          onKeyDown={(e) => e.key === "Enter" && void createFolder()}
        />
        <div className="flex justify-end gap-2 mt-4">
          <button
            type="button"
            onClick={() => setNewFolderOpen(false)}
            className="px-4 py-2 text-sm rounded-lg border border-surface-300 dark:border-surface-700"
          >
            {t(lang, "cancel")}
          </button>
          <button
            type="button"
            disabled={!folderName.trim()}
            onClick={() => void createFolder()}
            className="px-4 py-2 text-sm rounded-lg bg-accent-600 hover:bg-accent-700 disabled:opacity-50 text-white"
          >
            {t(lang, "createFolder")}
          </button>
        </div>
      </Modal>

      {/* Rename modal */}
      <Modal
        open={!!renameTarget}
        onClose={() => {
          setRenameTarget(null);
          setRenameError(null);
        }}
        title={t(lang, "rename")}
        width="max-w-sm"
      >
        <input
          autoFocus
          value={renameValue}
          onChange={(e) => {
            setRenameValue(e.target.value);
            setRenameError(null);
          }}
          aria-label={t(lang, "rename")}
          aria-invalid={!!renameError}
          className="w-full glass rounded-xl px-4 py-2.5 text-sm outline-hidden focus:ring-2 focus:ring-accent-500/40"
          onKeyDown={(e) => e.key === "Enter" && void handleRename()}
        />
        {renameError && (
          <p role="alert" className="mt-2 text-xs text-red-500">
            {renameError}
          </p>
        )}
        <div className="flex justify-end gap-2 mt-4">
          <button
            type="button"
            onClick={() => {
              setRenameTarget(null);
              setRenameError(null);
            }}
            className="px-4 py-2 text-sm rounded-lg border border-surface-300 dark:border-surface-700"
          >
            {t(lang, "cancel")}
          </button>
          <button
            type="button"
            onClick={() => void handleRename()}
            className="px-4 py-2 text-sm rounded-lg bg-accent-600 hover:bg-accent-700 text-white"
          >
            {t(lang, "save")}
          </button>
        </div>
      </Modal>

      {/* Folder rename modal */}
      <Modal
        open={!!folderRenameTarget}
        onClose={() => {
          setFolderRenameTarget(null);
          setFolderRenameError(null);
        }}
        title={t(lang, "renameFolder")}
        width="max-w-sm"
      >
        <input
          autoFocus
          value={folderRenameValue}
          onChange={(e) => {
            setFolderRenameValue(e.target.value);
            setFolderRenameError(null);
          }}
          aria-label={t(lang, "folderName")}
          aria-invalid={!!folderRenameError}
          className="w-full glass rounded-xl px-4 py-2.5 text-sm outline-hidden focus:ring-2 focus:ring-accent-500/40"
          onKeyDown={(e) => e.key === "Enter" && void handleFolderRename()}
        />
        {folderRenameError && (
          <p role="alert" className="mt-2 text-xs text-red-500">
            {folderRenameError}
          </p>
        )}
        <div className="flex justify-end gap-2 mt-4">
          <button
            type="button"
            onClick={() => {
              setFolderRenameTarget(null);
              setFolderRenameError(null);
            }}
            className="px-4 py-2 text-sm rounded-lg border border-surface-300 dark:border-surface-700"
          >
            {t(lang, "cancel")}
          </button>
          <button
            type="button"
            onClick={() => void handleFolderRename()}
            className="px-4 py-2 text-sm rounded-lg bg-accent-600 hover:bg-accent-700 text-white"
          >
            {t(lang, "save")}
          </button>
        </div>
      </Modal>

      {/* Folder delete confirmation (metadata-only: items move, nothing is deleted) */}
      <ConfirmDialog
        open={!!folderDeleteTarget}
        title={t(lang, "deleteFolder")}
        message={`${folderDeleteTarget?.name ?? ""} — ${t(lang, "deleteFolderConfirm")} ${t(
          lang,
          "deleteFolderMovedItems",
        ).replace(
          "{count}",
          String(
            folderDeleteTarget
              ? (centerFolderDeletePlan(data.folders, files, folderDeleteTarget.id)?.movedCount ??
                  0)
              : 0,
          ),
        )}`}
        onConfirm={() => void handleDeleteFolder()}
        onCancel={() => {
          if (!folderDeleting) setFolderDeleteTarget(null);
        }}
      />

      {/* Move modal */}
      <Modal
        open={!!moveRequest}
        onClose={() => setMoveRequest(null)}
        title={moveRequest?.batch ? t(lang, "moveSelected") : t(lang, "moveToFolder")}
        width="max-w-sm"
      >
        <div className="space-y-1 max-h-72 overflow-y-auto scrollbar-thin">
          <button
            type="button"
            onClick={() => void handleMoveTo(null)}
            className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl text-sm hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors"
          >
            <FolderOpen size={16} className="text-accent-500" />
            {t(lang, "root")}
          </button>
          {moveFolderOptions.map(({ folder, depth }) => (
            <button
              key={folder.id}
              type="button"
              onClick={() => void handleMoveTo(folder.id)}
              style={{ paddingInlineStart: `${12 + depth * 16}px` }}
              className="w-full flex items-center gap-2 pe-3 py-2.5 rounded-xl text-sm hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors text-start"
            >
              <Folder size={16} className="text-amber-400 shrink-0" />
              <span className="truncate">{folder.name}</span>
            </button>
          ))}
        </div>
      </Modal>

      {/* Notes modal (Reports) */}
      <Modal
        open={!!notesTarget}
        onClose={() => setNotesTarget(null)}
        title={`${t(lang, "notes")} — ${notesTarget?.name ?? ""}`}
        width="max-w-sm"
      >
        <textarea
          autoFocus
          value={notesValue}
          onChange={(e) => setNotesValue(e.target.value)}
          rows={5}
          placeholder={t(lang, "addNotes")}
          aria-label={t(lang, "notes")}
          className="w-full glass rounded-xl px-3 py-2.5 text-sm outline-hidden focus:ring-2 focus:ring-accent-500/40 resize-none"
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void handleSaveNotes();
          }}
        />
        <div className="flex justify-end gap-2 mt-4">
          <button
            type="button"
            onClick={() => setNotesTarget(null)}
            className="px-4 py-2 text-sm rounded-lg border border-surface-300 dark:border-surface-300"
          >
            {t(lang, "cancel")}
          </button>
          <button
            type="button"
            onClick={() => void handleSaveNotes()}
            className="px-4 py-2 text-sm rounded-lg bg-accent-600 hover:bg-accent-700 text-white"
          >
            {t(lang, "save")}
          </button>
        </div>
      </Modal>

      {/* Info modal */}
      <Modal
        open={!!infoFile}
        onClose={() => setInfoTarget(null)}
        title={t(lang, "info")}
        width="max-w-sm"
      >
        {infoFile && (
          <dl className="space-y-3 text-sm">
            <InfoRow label={t(lang, "rename")} value={infoFile.name} />
            <InfoRow
              label={t(lang, "category")}
              value={t(lang, CATEGORY_LABEL_KEYS[categoryOfFile(infoFile.name, infoFile.type)])}
            />
            <InfoRow label={t(lang, "type")} value={infoFile.type} />
            <InfoRow label={t(lang, "size")} value={formatBytes(infoFile.size)} />
            <InfoRow
              label={t(lang, "source")}
              value={t(
                lang,
                infoFile.centerOnly
                  ? "fileCenter"
                  : MODULE_LABEL_KEYS[infoFile.moduleId] || "workspace",
              )}
            />
            <InfoRow
              label={t(lang, "created")}
              value={new Date(infoFile.createdAt).toLocaleString(lang === "ar" ? "ar" : "fr")}
            />
            <InfoRow
              label={t(lang, "modified")}
              value={new Date(infoFile.updatedAt).toLocaleString(lang === "ar" ? "ar" : "fr")}
            />
            <InfoRow label="ID" value={infoFile.hash.slice(0, 16) + "…"} />
            {infoRefs.length > 0 && (
              <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 text-xs text-amber-700 dark:text-amber-400">
                <div className="flex items-center gap-1.5 font-medium mb-1">
                  <Lock size={12} />
                  {t(lang, "locked")}
                </div>
                <p>{t(lang, "protectedFileHint")}</p>
                <p className="mt-1">
                  {infoRefs.map((r) => t(lang, referenceLabelKey(r))).join(" · ")}
                </p>
              </div>
            )}
          </dl>
        )}
      </Modal>

      {/* Replace content from edited file modal (File Center only) */}
      {!isReports && (
        <Modal
          open={!!replaceCheck}
          onClose={() => {
            if (!replaceBusy) setReplaceCheck(null);
          }}
          title={t(lang, "replaceEditedTitle")}
          width="max-w-sm"
        >
          {replaceCheck && (
            <div className="space-y-4 text-sm">
              <p>{t(lang, "replaceEditedMsg")}</p>
              <div className="rounded-xl bg-surface-100 dark:bg-surface-800/70 p-3 text-xs space-y-1.5">
                <div className="flex justify-between gap-3">
                  <span className="truncate">{replaceCheck.target.name}</span>
                  <span className="shrink-0 text-surface-400">
                    {formatBytes(replaceCheck.target.size)}
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="truncate">{replaceCheck.edited.name}</span>
                  <span className="shrink-0 text-surface-400">
                    {formatBytes(replaceCheck.edited.size)}
                  </span>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={replaceBusy}
                  onClick={() => setReplaceCheck(null)}
                  className="px-4 py-2 text-sm rounded-lg border border-surface-300 dark:border-surface-700 disabled:opacity-50"
                >
                  {t(lang, "cancel")}
                </button>
                <button
                  type="button"
                  disabled={replaceBusy}
                  onClick={() => void handleConfirmReplace()}
                  className="px-4 py-2 text-sm rounded-lg bg-accent-600 hover:bg-accent-700 disabled:opacity-50 text-white"
                >
                  {t(lang, "replaceEditedConfirm")}
                </button>
              </div>
            </div>
          )}
        </Modal>
      )}

      {isReports && (
        <ConfirmDialog
          open={!!deleteTarget}
          title={t(lang, "confirmDelete")}
          message={`${t(lang, "confirmDeleteMsg")} — ${deleteTarget?.name ?? ""}`}
          onConfirm={() => void handleDeleteFile()}
          onCancel={() => {
            if (!deleting) setDeleteTarget(null);
          }}
        />
      )}

      <ConfirmDialog
        open={bulkDeleteOpen}
        title={t(lang, "confirmDelete")}
        message={`${t(lang, "confirmDeleteMsg")} (${selectedVisibleIds.length})`}
        onConfirm={() => void handleBulkDelete()}
        onCancel={() => setBulkDeleteOpen(false)}
      />

      <PreviewModal file={previewTarget} onClose={() => setPreviewTarget(null)} />
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-surface-400 shrink-0">{label}</dt>
      <dd className="truncate text-end font-medium">{value}</dd>
    </div>
  );
}

function FileCard({
  file,
  lang,
  selected,
  protectedFile,
  referenceHint,
  reportsMode = false,
  onToggleSelect,
  onPreview,
  onDownload,
  onOpenExternal,
  onReplaceEdited,
  onRename,
  onMove,
  onInfo,
  onToggleFavorite,
  onDelete,
  onDuplicate,
  onNotes,
}: {
  file: StoredFile;
  lang: "ar" | "fr";
  selected: boolean;
  protectedFile: boolean;
  referenceHint?: string | undefined;
  reportsMode?: boolean;
  onToggleSelect: () => void;
  onPreview: () => void;
  onDownload: () => void;
  onOpenExternal: () => void;
  onReplaceEdited: () => void;
  onRename: () => void;
  onMove: () => void;
  onInfo: () => void;
  onToggleFavorite?: (() => void) | undefined;
  onDelete?: (() => void) | undefined;
  onDuplicate?: (() => void) | undefined;
  onNotes?: (() => void) | undefined;
}) {
  return (
    <div className="glass rounded-2xl p-4 pt-10 flex flex-col items-center text-center gap-2 hover:-translate-y-0.5 hover:shadow-lg transition-all duration-200 group relative">
      <div className="absolute top-2.5 start-2.5">
        <input
          type="checkbox"
          checked={selected}
          disabled={protectedFile}
          onChange={onToggleSelect}
          aria-label={`${t(lang, "selectFile")}: ${file.name}`}
          title={referenceHint}
          className="h-4 w-4 accent-accent-500 cursor-pointer disabled:cursor-not-allowed"
        />
      </div>
      <div className="absolute top-2.5 end-2.5 flex items-center gap-1">
        {protectedFile && (
          <span
            title={referenceHint}
            className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400"
          >
            <Lock size={10} />
            {t(lang, "locked")}
          </span>
        )}
        {reportsMode && onToggleFavorite && (
          <button
            type="button"
            onClick={onToggleFavorite}
            aria-label={t(lang, file.favorite ? "removeFavorite" : "addFavorite")}
            aria-pressed={file.favorite}
            title={t(lang, file.favorite ? "removeFavorite" : "addFavorite")}
            className="p-1.5 rounded-lg hover:bg-surface-200/70 dark:hover:bg-surface-700/70"
          >
            <Star
              size={15}
              className={file.favorite ? "fill-amber-400 text-amber-400" : "text-surface-400"}
            />
          </button>
        )}
        <FileActions
          lang={lang}
          protectedFile={protectedFile}
          reportsMode={reportsMode}
          isFavorite={file.favorite}
          openLabel={reportsMode ? t(lang, externalOpenLabelKey(file)) : undefined}
          onPreview={onPreview}
          onDownload={onDownload}
          onOpenExternal={onOpenExternal}
          onReplaceEdited={onReplaceEdited}
          onRename={onRename}
          onMove={onMove}
          onInfo={onInfo}
          onToggleFavorite={onToggleFavorite}
          onDelete={onDelete}
          {...(onDuplicate ? { onDuplicate } : {})}
          {...(onNotes ? { onNotes } : {})}
        />
      </div>
      <button type="button" onClick={onPreview} className="flex flex-col items-center gap-2 w-full">
        <div className="w-14 h-14 rounded-2xl bg-surface-100 dark:bg-surface-800/80 flex items-center justify-center">
          <FileTypeIcon name={file.name} size={26} />
        </div>
        <span className="text-xs font-medium w-full truncate px-1" title={file.name}>
          {file.name}
        </span>
        <span className="text-[10px] text-surface-400">{formatBytes(file.size)}</span>
      </button>
      {reportsMode && (
        <button
          type="button"
          onClick={onOpenExternal}
          className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-accent-500/15 hover:bg-accent-500/25 text-accent-600 dark:text-accent-400 text-[11px] font-medium border border-accent-500/30 transition-colors"
        >
          <ExternalLink size={12} />
          {t(lang, externalOpenLabelKey(file))}
        </button>
      )}
    </div>
  );
}

function FileActions({
  lang,
  protectedFile,
  reportsMode = false,
  isFavorite = false,
  openLabel,
  onPreview,
  onDownload,
  onOpenExternal,
  onReplaceEdited,
  onRename,
  onMove,
  onInfo,
  onToggleFavorite,
  onDelete,
  onDuplicate,
  onNotes,
}: {
  lang: "ar" | "fr";
  protectedFile: boolean;
  reportsMode?: boolean;
  isFavorite?: boolean;
  openLabel?: string | undefined;
  onPreview: () => void;
  onDownload: () => void;
  onOpenExternal: () => void;
  onReplaceEdited: () => void;
  onRename: () => void;
  onMove: () => void;
  onInfo: () => void;
  onToggleFavorite?: (() => void) | undefined;
  onDelete?: (() => void) | undefined;
  onDuplicate?: (() => void) | undefined;
  onNotes?: (() => void) | undefined;
}) {
  const [open, setOpen] = useState(false);
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Actions"
          className="p-1.5 rounded-lg hover:bg-surface-200 dark:hover:bg-surface-700"
        >
          <MoreVertical size={16} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        side="bottom"
        sideOffset={4}
        collisionPadding={12}
        className="glass w-64 max-w-[calc(100vw-24px)] rounded-xl p-1.5 shadow-lg"
      >
        <ActionItem
          icon={Eye}
          label={t(lang, "preview")}
          onClick={() => {
            onPreview();
            setOpen(false);
          }}
        />
        <ActionItem
          icon={ExternalLink}
          label={openLabel ?? t(lang, "openExternal")}
          onClick={() => {
            onOpenExternal();
            setOpen(false);
          }}
        />
        <ActionItem
          icon={Download}
          label={t(lang, "download")}
          onClick={() => {
            onDownload();
            setOpen(false);
          }}
        />
        {reportsMode && onDuplicate && (
          <ActionItem
            icon={Copy}
            label={t(lang, "duplicate")}
            onClick={() => {
              onDuplicate();
              setOpen(false);
            }}
          />
        )}
        {reportsMode && onNotes && (
          <ActionItem
            icon={StickyNote}
            label={t(lang, "notes")}
            onClick={() => {
              onNotes();
              setOpen(false);
            }}
          />
        )}
        {reportsMode && onToggleFavorite && (
          <ActionItem
            icon={Star}
            label={t(lang, isFavorite ? "removeFavorite" : "addFavorite")}
            onClick={() => {
              onToggleFavorite();
              setOpen(false);
            }}
          />
        )}
        {!reportsMode && (
          <ActionItem
            icon={RefreshCw}
            label={t(lang, "updateFromEdited")}
            onClick={() => {
              onReplaceEdited();
              setOpen(false);
            }}
          />
        )}
        <ActionItem
          icon={Pencil}
          label={t(lang, "rename")}
          disabled={protectedFile}
          onClick={() => {
            onRename();
            setOpen(false);
          }}
        />
        <ActionItem
          icon={FolderInput}
          label={t(lang, "move")}
          disabled={protectedFile}
          onClick={() => {
            onMove();
            setOpen(false);
          }}
        />
        <ActionItem
          icon={Info}
          label={t(lang, "info")}
          onClick={() => {
            onInfo();
            setOpen(false);
          }}
        />
        {reportsMode && onDelete && (
          <ActionItem
            icon={Trash2}
            label={t(lang, "delete")}
            disabled={protectedFile}
            danger
            onClick={() => {
              onDelete();
              setOpen(false);
            }}
          />
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ActionItem({
  icon: Icon,
  label,
  onClick,
  disabled,
  danger = false,
}: {
  icon: React.ElementType;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <DropdownMenuItem
      disabled={disabled}
      onSelect={() => {
        if (!disabled) onClick();
      }}
      className={`w-full gap-2.5 px-3.5 py-2 text-sm transition-colors cursor-pointer rounded-none [&>svg]:size-[15px] ${
        danger
          ? "text-red-500 hover:bg-red-500/10 focus:bg-red-500/10 focus:text-red-500"
          : "hover:bg-surface-100 dark:hover:bg-surface-800 focus:bg-surface-100 dark:focus:bg-surface-800"
      }`}
    >
      <Icon size={15} />
      {label}
    </DropdownMenuItem>
  );
}
