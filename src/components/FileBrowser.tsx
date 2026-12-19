import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Upload,
  FolderPlus,
  Search,
  Star,
  MoreVertical,
  Folder,
  ChevronLeft,
  ChevronRight,
  Info,
  Trash2,
  Pencil,
  FolderInput,
  Eye,
  LayoutGrid,
  List,
  FolderOpen,
  Copy,
  StickyNote,
  Archive,
  ArchiveRestore,
  ExternalLink,
  CheckSquare,
  Square,
  Lock,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { t, type TranslationKey } from '@/lib/i18n';
import { openFileExternally, type ExternalOpenStatus } from '@/lib/externalOpen';
import {
  importFile,
  deleteStoredFile,
  deleteStoredFilesBulk,
  moveStoredFilesBulk,
  updateStoredFile,
  extOf,
  formatBytes,
  listStoredFiles,
  retrieveFileBlob,
  type FileModule,
  type StoredFile,
} from '@/lib/fileService';
import { uid, type Folder as FolderType } from '@/lib/dataStore';
import {
  fileNameError,
  fileReferences,
  isPresentationFile,
  moduleFolderNameError,
} from '@/lib/fileCenter';
import { FileTypeIcon } from '@/components/FileTypeIcon';
import { EmptyState } from '@/components/EmptyState';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { CustomSelect } from '@/components/CustomSelect';
import { Modal } from '@/components/Modal';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { PreviewModal } from '@/components/PreviewModal';

type SortKey = 'name' | 'date' | 'size';

const EXTERNAL_OPEN_TOAST_KEYS: Record<ExternalOpenStatus, TranslationKey> = {
  opened: 'externalOpenLaunched',
  shared: 'externalOpenShared',
  downloaded: 'externalOpenDownloaded',
  cancelled: 'externalOpenCancelled',
  'no-app': 'externalOpenNoApp',
  missing: 'externalOpenMissing',
  unsupported: 'externalOpenUnsupported',
  failed: 'externalOpenFailed',
};

export function FileBrowser({
  module,
  accept,
  emptyKey,
  icon,
  renderPreview,
  allowArchive = false,
  showExternalOpen = false,
}: {
  module: FileModule;
  accept: string;
  emptyKey: 'emptyWorkspace' | 'emptyPresentations' | 'emptyReports';
  icon: React.ReactNode;
  renderPreview?: (file: StoredFile | null, onClose: () => void) => React.ReactNode;
  allowArchive?: boolean;
  /** Shows a native PowerPoint/external-open action (Presentations only). */
  showExternalOpen?: boolean;
}) {
  const { data, files, setFiles, mutate, logActivity, showToast } = useApp();
  const lang = data.language;
  const [folderId, setFolderId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('date');
  const [favOnly, setFavOnly] = useState(false);
  const [view, setView] = useState<'grid' | 'list'>('grid');
  const [deleteTarget, setDeleteTarget] = useState<StoredFile | null>(null);
  const [folderDeleteTarget, setFolderDeleteTarget] = useState<{ id: string; parentId: string | null } | null>(null);
  const [previewTarget, setPreviewTarget] = useState<StoredFile | null>(null);
  const [renameTarget, setRenameTarget] = useState<StoredFile | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [infoTarget, setInfoTarget] = useState<StoredFile | null>(null);
  const [moveTarget, setMoveTarget] = useState<StoredFile | null>(null);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [folderName, setFolderName] = useState('');
  const [busy, setBusy] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [notesTarget, setNotesTarget] = useState<StoredFile | null>(null);
  const [notesValue, setNotesValue] = useState('');
  const [renameError, setRenameError] = useState<string | null>(null);
  const [newFolderError, setNewFolderError] = useState<string | null>(null);
  const [folderRenameTarget, setFolderRenameTarget] = useState<FolderType | null>(null);
  const [folderRenameValue, setFolderRenameValue] = useState('');
  const [folderRenameError, setFolderRenameError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkMoveOpen, setBulkMoveOpen] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setSelectedIds(new Set());
  }, [folderId]);

  const folders = data.folders.filter((f) => f.scope === module);
  const subFolders = folders.filter((f) => f.parentId === folderId);

  const presentationFolderIds = useMemo(
    () => new Set(folders.map((f) => f.id)),
    [folders],
  );
  // In Presentations, discovery is by unified presentation classification
  // (any module's macro-free PPT/PPTX, never centerOnly) so Workspace-saved
  // decks also appear here; files whose folder belongs to another module
  // count as root items in this view.
  const effectiveFolderId = (f: StoredFile): string | null =>
    module === 'presentation'
      ? f.folderId && presentationFolderIds.has(f.folderId)
        ? f.folderId
        : null
      : (f.folderId ?? null);
  const isProtectedFile = (f: StoredFile): boolean =>
    !!f.markerOwned || fileReferences(f.id, data).length > 0;

  const visible = useMemo(() => {
    // File Center imports (centerOnly) belong to File Center only; legacy
    // module files (absent flag) keep appearing in their module as before.
    const moduleFiles =
      module === 'presentation'
        ? files.filter(isPresentationFile)
        : files.filter((f) => f.moduleId === module && !f.centerOnly);
    const inFolder = (f: StoredFile) =>
      module === 'presentation'
        ? f.folderId && presentationFolderIds.has(f.folderId)
          ? f.folderId
          : null
        : (f.folderId ?? null);
    let list = moduleFiles.filter((f) => inFolder(f) === folderId);
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      // Folder-scoped inside a folder; global across the module at root.
      const pool = folderId === null ? moduleFiles : list;
      list = pool.filter((f) => f.name.toLowerCase().includes(q));
    }
    if (favOnly) list = list.filter((f) => f.favorite);
    if (allowArchive && !showArchived) list = list.filter((f) => !f.archived);
    if (allowArchive && showArchived) list = list.filter((f) => f.archived);
    const sorted = [...list].sort((a, b) => {
      if (sortKey === 'name') return a.name.localeCompare(b.name);
      if (sortKey === 'size') return b.size - a.size;
      return b.updatedAt - a.updatedAt;
    });
    return sorted;
  }, [files, module, folderId, query, favOnly, sortKey, allowArchive, showArchived, presentationFolderIds]);

  const selectableVisible = visible.filter((f) => !isProtectedFile(f));
  const selectedVisible = visible.filter((f) => selectedIds.has(f.id) && !isProtectedFile(f));
  const allSelectableSelected =
    selectableVisible.length > 0 && selectableVisible.every((f) => selectedIds.has(f.id));

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAll() {
    if (allSelectableSelected) setSelectedIds(new Set());
    else setSelectedIds(new Set(selectableVisible.map((f) => f.id)));
  }

  async function handleBulkMove(destination: string | null) {
    const targets = selectedVisible.filter((f) => effectiveFolderId(f) !== destination);
    if (targets.length === 0) {
      setBulkMoveOpen(false);
      return;
    }
    if (destination !== null && !folders.some((f) => f.id === destination)) {
      showToast(t(lang, 'saveFailed'));
      return;
    }
    let next: StoredFile[];
    try {
      next = await moveStoredFilesBulk(
        targets.map((f) => f.id),
        destination,
      );
    } catch {
      showToast(t(lang, 'saveFailed'));
      return;
    }
    setFiles(() => next);
    setBulkMoveOpen(false);
    setSelectedIds(new Set());
    void logActivity('move', `${targets.length} ${t(lang, 'files')}`, t(lang, 'fileMoved'));
    showToast(t(lang, 'fileMoved'));
  }

  async function handleBulkDelete() {
    const targets = selectedVisible;
    if (targets.length === 0) return;
    try {
      await deleteStoredFilesBulk(targets.map((f) => f.id));
    } catch {
      // Atomic operation failed: nothing was deleted, selection and the
      // confirmation dialog stay as they were.
      showToast(t(lang, 'saveFailed'));
      return;
    }
    setBulkDeleteOpen(false);
    const fresh = await listStoredFiles();
    setFiles(() => fresh);
    setSelectedIds(new Set());
    void logActivity('delete', `${targets.length} ${t(lang, 'files')}`, t(lang, 'fileDeleted'));
    showToast(t(lang, 'fileDeleted'));
  }

  async function handleImport(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setBusy(true);
    let imported = 0;
    let dupes = 0;
    let failed = 0;
    for (const file of Array.from(fileList)) {
      const res = await importFile(file, module, folderId);
      if (res.ok && !res.duplicate) {
        imported += 1;
      } else if (res.duplicate) {
        dupes += 1;
      } else {
        failed += 1;
      }
    }
    const fresh = await listStoredFiles();
    setFiles(() => fresh);
    setBusy(false);
    if (imported > 0) {
      void logActivity('import', t(lang, 'importSuccess'), `${imported} ${t(lang, 'files')}`);
      showToast(t(lang, 'importSuccess'));
    }
    if (dupes > 0) showToast(t(lang, 'importDup'));
    if (failed > 0) showToast(t(lang, 'importFail'));
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    if (deleteTarget.markerOwned || fileReferences(deleteTarget.id, data).length > 0) {
      setDeleteTarget(null);
      showToast(t(lang, 'deleteProtected'));
      return;
    }
    await deleteStoredFile(deleteTarget.id);
    setFiles((prev) => prev.filter((f) => f.id !== deleteTarget.id));
    void logActivity('delete', deleteTarget.name, t(lang, 'fileDeleted'));
    showToast(t(lang, 'fileDeleted'));
    setDeleteTarget(null);
  }

  function openRename(f: StoredFile) {
    if (isProtectedFile(f)) {
      showToast(t(lang, 'deleteProtected'));
      return;
    }
    setRenameTarget(f);
    setRenameValue(f.name);
    setRenameError(null);
  }

  function openMove(f: StoredFile) {
    if (isProtectedFile(f)) {
      showToast(t(lang, 'deleteProtected'));
      return;
    }
    setMoveTarget(f);
  }

  async function handleRename() {
    if (!renameTarget || !renameValue.trim()) return;
    if (isProtectedFile(renameTarget)) {
      setRenameError(t(lang, 'deleteProtected'));
      return;
    }
    if (fileNameError(renameValue)) {
      setRenameError(t(lang, 'invalidFileName'));
      return;
    }
    if (extOf(renameValue.trim()) !== extOf(renameTarget.name)) {
      setRenameError(t(lang, 'renameExtensionMismatch'));
      return;
    }
    const wanted = renameValue.trim().toLowerCase();
    const duplicate = files.some(
      (f) =>
        f.id !== renameTarget.id &&
        !f.centerOnly &&
        (f.folderId ?? null) === (renameTarget.folderId ?? null) &&
        f.name.trim().toLowerCase() === wanted,
    );
    if (duplicate) {
      setRenameError(t(lang, 'fileNameDuplicate'));
      return;
    }
    try {
      await updateStoredFile(renameTarget.id, { name: renameValue.trim() });
    } catch {
      showToast(t(lang, 'saveFailed'));
      return;
    }
    setFiles((prev) =>
      prev.map((f) => (f.id === renameTarget.id ? { ...f, name: renameValue.trim(), updatedAt: Date.now() } : f))
    );
    void logActivity('rename', renameTarget.name, t(lang, 'fileRenamed'));
    showToast(t(lang, 'fileRenamed'));
    setRenameTarget(null);
  }

  async function toggleFav(f: StoredFile) {
    try {
      await updateStoredFile(f.id, { favorite: !f.favorite });
    } catch {
      showToast(t(lang, 'saveFailed'));
      return;
    }
    setFiles((prev) => prev.map((x) => (x.id === f.id ? { ...x, favorite: !f.favorite } : x)));
  }

  async function handleOpenExternal(f: StoredFile) {
    try {
      const result = await openFileExternally(f);
      showToast(t(lang, EXTERNAL_OPEN_TOAST_KEYS[result.status]));
    } catch {
      showToast(t(lang, 'externalOpenFailed'));
    }
  }

  async function toggleArchive(f: StoredFile) {
    await updateStoredFile(f.id, { archived: !f.archived });
    setFiles((prev) => prev.map((x) => (x.id === f.id ? { ...x, archived: !f.archived } : x)));
    showToast(t(lang, !f.archived ? 'archived' : 'restore'));
    void logActivity('archive', f.name, t(lang, !f.archived ? 'archived' : 'restore'));
  }

  async function saveNotes() {
    if (!notesTarget) return;
    try {
      await updateStoredFile(notesTarget.id, { notes: notesValue });
    } catch {
      showToast(t(lang, 'saveFailed'));
      return;
    }
    setFiles((prev) => prev.map((x) => (x.id === notesTarget.id ? { ...x, notes: notesValue, updatedAt: Date.now() } : x)));
    showToast(t(lang, 'notesSaved'));
    setNotesTarget(null);
  }

  function folderDirectFiles(f: { id: string }): StoredFile[] {
    return files.filter(
      (x) =>
        (x.folderId ?? null) === f.id &&
        (module === 'presentation'
          ? isPresentationFile(x)
          : x.moduleId === module && !x.centerOnly),
    );
  }

  function folderAffectedCount(f: { id: string }): number {
    return (
      folderDirectFiles(f).length +
      folders.filter((x) => x.parentId === f.id).length
    );
  }

  function deleteFolder(f: { id: string; parentId: string | null }) {
    // Protected (linked) files are never moved by folder deletion.
    if (folderDirectFiles(f).some(isProtectedFile)) {
      showToast(t(lang, 'deleteProtected'));
      return;
    }
    setFolderDeleteTarget(f);
  }

  function openFolderRename(f: FolderType) {
    setFolderRenameTarget(f);
    setFolderRenameValue(f.name);
    setFolderRenameError(null);
  }

  async function handleFolderRename() {
    const target = folderRenameTarget
      ? (folders.find((x) => x.id === folderRenameTarget.id) ?? null)
      : null;
    if (!target) return;
    const error = moduleFolderNameError(
      folderRenameValue,
      data.folders,
      module,
      target.parentId ?? null,
      target.id,
    );
    if (error === 'duplicate') {
      setFolderRenameError(t(lang, 'folderNameDuplicate'));
      return;
    }
    if (error) {
      setFolderRenameError(t(lang, 'invalidFolderName'));
      return;
    }
    const trimmed = folderRenameValue.trim();
    if (trimmed === target.name) {
      setFolderRenameTarget(null);
      setFolderRenameError(null);
      return;
    }
    const saved = await mutate((d) => ({
      ...d,
      folders: d.folders.map((x) => (x.id === target.id ? { ...x, name: trimmed } : x)),
    }));
    if (!saved) {
      showToast(t(lang, 'saveFailed'));
      return;
    }
    showToast(t(lang, 'folderRenamed'));
    setFolderRenameTarget(null);
    setFolderRenameError(null);
  }

  async function confirmDeleteFolder() {
    const f = folderDeleteTarget;
    if (!f) return;
    setFolderDeleteTarget(null);
    if (folderDirectFiles(f).some(isProtectedFile)) {
      showToast(t(lang, 'deleteProtected'));
      return;
    }
    try {
      // Move direct files to the parent folder FIRST and only proceed when
      // that write is confirmed in IndexedDB: a folder left behind empty is
      // consistent, a deleted folder with stranded contents is not. No file
      // record or blob is ever deleted here.
      const filesSaved = await setFiles((prev) =>
        prev.map((x) => (x.folderId === f.id ? { ...x, folderId: f.parentId, updatedAt: Date.now() } : x))
      );
      if (!filesSaved) return;
      // Remove the folder and reparent its direct subfolders in the same
      // write. If this save fails, the folder still exists in storage with
      // its files safely moved out — a consistent intermediate state.
      await mutate((d) => ({
        ...d,
        folders: d.folders
          .filter((x) => x.id !== f.id)
          .map((x) => (x.parentId === f.id ? { ...x, parentId: f.parentId } : x)),
      }));
    } catch {
      // Unexpected failure: abort without continuing the deletion and
      // surface it instead of swallowing it silently.
      showToast(t(lang, 'saveFailed'));
    }
  }

  async function handleMove(destination: string | null) {
    if (!moveTarget) return;
    if (isProtectedFile(moveTarget)) {
      showToast(t(lang, 'deleteProtected'));
      return;
    }
    try {
      await updateStoredFile(moveTarget.id, { folderId: destination });
    } catch {
      showToast(t(lang, 'saveFailed'));
      return;
    }
    setFiles((prev) => prev.map((f) => (f.id === moveTarget.id ? { ...f, folderId: destination, updatedAt: Date.now() } : f)));
    void logActivity('move', moveTarget.name, t(lang, 'fileMoved'));
    showToast(t(lang, 'fileMoved'));
    setMoveTarget(null);
  }

  async function createFolder() {
    if (!folderName.trim()) return;
    const nameError = moduleFolderNameError(folderName, data.folders, module, folderId);
    if (nameError === 'duplicate') {
      setNewFolderError(t(lang, 'folderNameDuplicate'));
      return;
    }
    if (nameError) {
      setNewFolderError(t(lang, 'invalidFolderName'));
      return;
    }
    const folder: FolderType = {
      id: uid('fold'),
      name: folderName.trim(),
      parentId: folderId,
      scope: module,
      createdAt: Date.now(),
    };
    const saved = await mutate((d) => ({ ...d, folders: [...d.folders, folder] }));
    if (!saved) return;
    showToast(t(lang, 'folderCreated'));
    setFolderName('');
    setNewFolderError(null);
    setNewFolderOpen(false);
  }

  async function duplicateFile(f: StoredFile) {
    const blobRes = await retrieveFileBlob(f.id);
    if (!blobRes) {
      showToast(t(lang, 'saveFailed'));
      return;
    }
    const copyName = f.name.replace(/(\.[^.]+)$/, ' (copy)$1');
    const newFile = new File([blobRes], copyName, { type: f.type });
    // Explicit user duplicate: bypass content dedupe so a real independent
    // copy is created (normal imports still dedupe).
    const res = await importFile(newFile, module, f.folderId, undefined, undefined, {
      allowDuplicate: true,
    });
    const fresh = await listStoredFiles();
    setFiles(() => fresh);
    if (res.ok) showToast(t(lang, 'importSuccess'));
    else showToast(t(lang, 'importFail'));
  }

  const crumbs = folders
    .filter((f) => f.scope === module)
    .filter((f) => {
      // build ancestor chain
      return isAncestor(f, folderId, folders);
    });

  return (
    <div className="space-y-5 max-w-7xl mx-auto">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={accept}
          className="hidden"
          onChange={(e) => {
            void handleImport(e.target.files);
            e.target.value = '';
          }}
        />
        <button
          onClick={() => inputRef.current?.click()}
          disabled={busy}
          className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-accent-600 hover:bg-accent-700 disabled:opacity-50 text-white text-sm font-medium transition-colors"
        >
          <Upload size={16} />
          {busy ? t(lang, 'importing') : t(lang, 'importBtn')}
        </button>
        <button
          onClick={() => setNewFolderOpen(true)}
          className="flex items-center gap-2 px-4 py-2.5 rounded-xl glass text-sm font-medium hover:border-accent-500/40 transition-all"
        >
          <FolderPlus size={16} className="text-accent-500" />
          {t(lang, 'newFolder')}
        </button>
        <div className="relative flex-1 min-w-40">
          <Search size={15} className="absolute start-3 top-1/2 -translate-y-1/2 text-surface-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t(lang, 'searchPlaceholder')}
            className="w-full glass rounded-xl py-2.5 ps-9 pe-3 text-sm outline-hidden focus:ring-2 focus:ring-accent-500/40"
          />
        </div>
        <CustomSelect
          value={sortKey}
          onChange={(v) => setSortKey(v as SortKey)}
          ariaLabel={t(lang, 'sort')}
          options={[
            { value: 'date', label: t(lang, 'sortDate') },
            { value: 'name', label: t(lang, 'sortName') },
            { value: 'size', label: t(lang, 'sortSize') },
          ]}
          className="glass rounded-xl px-3 py-2.5 text-sm cursor-pointer bg-transparent flex items-center gap-2 shrink-0"
        />
        <button
          onClick={() => setFavOnly(!favOnly)}
          className={`p-2.5 rounded-xl glass transition-all ${favOnly ? 'text-amber-400 border-amber-400/40' : ''}`}
          aria-pressed={favOnly}
          title={t(lang, 'favoritesOnly')}
        >
          <Star size={16} className={favOnly ? 'fill-amber-400' : ''} />
        </button>
        <button
          onClick={toggleSelectAll}
          disabled={selectableVisible.length === 0}
          className={`p-2.5 rounded-xl glass transition-all disabled:opacity-40 ${allSelectableSelected ? 'text-accent-500 border-accent-500/40' : ''}`}
          aria-pressed={allSelectableSelected}
          title={t(lang, 'selectAllVisible')}
          aria-label={t(lang, 'selectAllVisible')}
        >
          {allSelectableSelected ? <CheckSquare size={16} /> : <Square size={16} />}
        </button>
        {allowArchive && (
          <button
            onClick={() => setShowArchived(!showArchived)}
            className={`p-2.5 rounded-xl glass transition-all ${showArchived ? 'text-accent-500 border-accent-500/40' : ''}`}
            aria-pressed={showArchived}
            title={t(lang, 'archived')}
          >
            <Archive size={16} />
          </button>
        )}
        <div className="flex glass rounded-xl overflow-hidden">
          <button
            onClick={() => setView('grid')}
            className={`p-2.5 ${view === 'grid' ? 'text-accent-500 bg-accent-500/10' : 'text-surface-400'}`}
            aria-label={t(lang, 'grid')}
          >
            <LayoutGrid size={16} />
          </button>
          <button
            onClick={() => setView('list')}
            className={`p-2.5 ${view === 'list' ? 'text-accent-500 bg-accent-500/10' : 'text-surface-400'}`}
            aria-label={t(lang, 'list')}
          >
            <List size={16} />
          </button>
        </div>
      </div>

      {/* Multi-select bulk actions */}
      {selectedVisible.length > 0 && (
        <div className="glass rounded-xl px-3 py-2.5 flex flex-wrap items-center gap-2 border border-accent-500/30 text-sm">
          <span className="flex-1 min-w-32">
            {selectedVisible.length} {t(lang, 'files')}
          </span>
          <button
            onClick={() => setBulkMoveOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent-600 hover:bg-accent-700 text-white text-xs font-medium"
          >
            <FolderInput size={13} />
            {t(lang, 'moveSelected')}
          </button>
          <button
            onClick={() => setBulkDeleteOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-white text-xs font-medium bg-red-600 hover:bg-red-700"
          >
            <Trash2 size={13} />
            {t(lang, 'delete')}
          </button>
          <button
            onClick={() => setSelectedIds(new Set())}
            className="px-3 py-1.5 rounded-lg glass text-xs font-medium"
          >
            {t(lang, 'clearSelection')}
          </button>
        </div>
      )}

      {/* Breadcrumb */}
      <div className="flex items-center gap-1.5 text-sm text-surface-500 dark:text-surface-400">
        <button
          onClick={() => setFolderId(null)}
          className={`hover:text-accent-500 transition-colors ${folderId === null ? 'text-accent-500 font-medium' : ''}`}
        >
          {t(lang, 'root')}
        </button>
        {crumbs.map((c) => (
          <React.Fragment key={c.id}>
            {lang === 'ar' ? <ChevronLeft size={13} /> : <ChevronRight size={13} />}
            <button
              onClick={() => setFolderId(c.id)}
              className={`hover:text-accent-500 transition-colors ${c.id === folderId ? 'text-accent-500 font-medium' : ''}`}
            >
              {c.name}
            </button>
          </React.Fragment>
        ))}
      </div>

      {/* Folders */}
      {subFolders.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {subFolders.map((f) => (
            <div
              key={f.id}
              role="button"
              tabIndex={0}
              onClick={() => setFolderId(f.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setFolderId(f.id);
                }
              }}
              className="glass rounded-xl p-4 flex items-center gap-3 hover:border-accent-500/40 transition-all group text-start cursor-pointer"
            >
              <Folder size={20} className="text-amber-400 shrink-0" />
              <span className="text-sm font-medium truncate flex-1">{f.name}</span>
              <button
                type="button"
                aria-label={t(lang, 'renameFolder')}
                onClick={(e) => {
                  e.stopPropagation();
                  openFolderRename(f);
                }}
                className="opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 focus-visible:opacity-100 transition-opacity text-surface-400 hover:text-accent-500 p-1.5 -m-1 shrink-0"
              >
                <Pencil size={14} />
              </button>
              <button
                type="button"
                aria-label={t(lang, 'delete')}
                onClick={(e) => {
                  e.stopPropagation();
                  void deleteFolder(f);
                }}
                className="opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 focus-visible:opacity-100 transition-opacity text-surface-400 hover:text-red-500 p-1.5 -m-1 shrink-0"
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Files */}
      {visible.length === 0 && subFolders.length === 0 ? (
        <EmptyState title={t(lang, 'emptyTitle')} message={t(lang, emptyKey)} icon={icon} />
      ) : visible.length === 0 ? (
        <p className="text-sm text-surface-400 text-center py-10">{t(lang, 'noFilesHere')}</p>
      ) : view === 'grid' ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
          {visible.map((f) => (
            <FileCard
              key={f.id}
              file={f}
              lang={lang}
              onFav={() => void toggleFav(f)}
              onPreview={() => setPreviewTarget(f)}
              selected={selectedIds.has(f.id)}
              protectedFile={isProtectedFile(f)}
              onToggleSelect={() => toggleSelect(f.id)}
              onRename={() => openRename(f)}
              onMove={() => openMove(f)}
              onInfo={() => {
                setInfoTarget(f);
              }}
              onDelete={() => {
                setDeleteTarget(f);
              }}
              onDuplicate={() => void duplicateFile(f)}
              onNotes={() => {
                setNotesTarget(f);
                setNotesValue(f.notes || '');
              }}
              {...(allowArchive ? { onArchive: () => void toggleArchive(f) } : {})}
              {...(showExternalOpen ? { onOpenExternal: () => void handleOpenExternal(f) } : {})}
            />
          ))}
        </div>
      ) : (
        <div className="glass rounded-2xl overflow-hidden">
          <ul className="divide-y divide-surface-100 dark:divide-surface-800/60">
            {visible.map((f) => (
              <li key={f.id} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-100/50 dark:hover:bg-surface-800/40 transition-colors">
                <input
                  type="checkbox"
                  checked={selectedIds.has(f.id)}
                  disabled={isProtectedFile(f)}
                  onChange={() => toggleSelect(f.id)}
                  aria-label={`${t(lang, 'selectFile')}: ${f.name}`}
                  className="h-4 w-4 accent-accent-500 cursor-pointer disabled:cursor-not-allowed shrink-0"
                />
                <FileTypeIcon name={f.name} size={20} />
                <button onClick={() => setPreviewTarget(f)} className="text-sm flex-1 min-w-0 truncate text-start hover:text-accent-500 transition-colors">
                  {f.name}
                </button>
                <span className="text-[11px] text-surface-400 hidden sm:block">{formatBytes(f.size)}</span>
                <button onClick={() => void toggleFav(f)} aria-label={t(lang, 'pinFavorite')} className="p-1">
                  <Star size={15} className={f.favorite ? 'fill-amber-400 text-amber-400' : 'text-surface-300 dark:text-surface-600'} />
                </button>
                {showExternalOpen && (
                  <button
                    onClick={() => void handleOpenExternal(f)}
                    className="shrink-0 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-accent-500/15 hover:bg-accent-500/25 text-accent-600 dark:text-accent-400 text-[11px] font-medium border border-accent-500/30 transition-colors"
                  >
                    <ExternalLink size={12} />
                    {t(lang, 'openInPowerPoint')}
                  </button>
                )}
                <FileActions
                  onRename={() => openRename(f)}
                  onMove={() => openMove(f)}
                  onInfo={() => setInfoTarget(f)}
                  onDelete={() => setDeleteTarget(f)}
                  onDuplicate={() => void duplicateFile(f)}
                  onPreview={() => setPreviewTarget(f)}
                  onNotes={() => {
                    setNotesTarget(f);
                    setNotesValue(f.notes || '');
                  }}
                  {...(allowArchive ? { onArchive: () => void toggleArchive(f) } : {})}
                  {...(showExternalOpen ? { onOpenExternal: () => void handleOpenExternal(f) } : {})}
                />
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* New folder modal */}
      <Modal open={newFolderOpen} onClose={() => { setNewFolderOpen(false); setNewFolderError(null); }} title={t(lang, 'createFolder')} width="max-w-sm">
        <input
          autoFocus
          value={folderName}
          onChange={(e) => { setFolderName(e.target.value); setNewFolderError(null); }}
          placeholder={t(lang, 'folderName')}
          aria-invalid={!!newFolderError}
          className="w-full glass rounded-xl px-4 py-2.5 text-sm outline-hidden focus:ring-2 focus:ring-accent-500/40"
          onKeyDown={(e) => e.key === 'Enter' && void createFolder()}
        />
        {newFolderError && (
          <p role="alert" className="mt-2 text-xs text-red-500">
            {newFolderError}
          </p>
        )}
        <div className="flex justify-end gap-2 mt-4">
          <button onClick={() => setNewFolderOpen(false)} className="px-4 py-2 text-sm rounded-lg border border-surface-300 dark:border-surface-700">
            {t(lang, 'cancel')}
          </button>
          <button onClick={() => void createFolder()} className="px-4 py-2 text-sm rounded-lg bg-accent-600 hover:bg-accent-700 text-white">
            {t(lang, 'createFolder')}
          </button>
        </div>
      </Modal>

      {/* Rename modal */}
      <Modal open={!!renameTarget} onClose={() => { setRenameTarget(null); setRenameError(null); }} title={t(lang, 'rename')} width="max-w-sm">
        <input
          autoFocus
          value={renameValue}
          onChange={(e) => { setRenameValue(e.target.value); setRenameError(null); }}
          aria-invalid={!!renameError}
          className="w-full glass rounded-xl px-4 py-2.5 text-sm outline-hidden focus:ring-2 focus:ring-accent-500/40"
          onKeyDown={(e) => e.key === 'Enter' && void handleRename()}
        />
        {renameError && (
          <p role="alert" className="mt-2 text-xs text-red-500">
            {renameError}
          </p>
        )}
        <div className="flex justify-end gap-2 mt-4">
          <button onClick={() => setRenameTarget(null)} className="px-4 py-2 text-sm rounded-lg border border-surface-300 dark:border-surface-700">
            {t(lang, 'cancel')}
          </button>
          <button onClick={() => void handleRename()} className="px-4 py-2 text-sm rounded-lg bg-accent-600 hover:bg-accent-700 text-white">
            {t(lang, 'save')}
          </button>
        </div>
      </Modal>

      {/* Move modal */}
      <Modal open={!!moveTarget} onClose={() => setMoveTarget(null)} title={t(lang, 'moveToFolder')} width="max-w-sm">
        <div className="space-y-1 max-h-72 overflow-y-auto scrollbar-thin">
          <button
            onClick={() => void handleMove(null)}
            className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl text-sm hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors"
          >
            <FolderOpen size={16} className="text-accent-500" />
            {t(lang, 'root')}
          </button>
          {folders
            .filter((f) => f.id !== moveTarget?.folderId)
            .map((f) => (
              <button
                key={f.id}
                onClick={() => void handleMove(f.id)}
                className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl text-sm hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors"
              >
                <Folder size={16} className="text-amber-400" />
                {f.name}
              </button>
            ))}
          {folders.length === 0 && <p className="text-sm text-surface-400 py-4 text-center">{t(lang, 'emptyMsg')}</p>}
        </div>
      </Modal>

      {/* Folder rename modal */}
      <Modal open={!!folderRenameTarget} onClose={() => { setFolderRenameTarget(null); setFolderRenameError(null); }} title={t(lang, 'renameFolder')} width="max-w-sm">
        <input
          autoFocus
          value={folderRenameValue}
          onChange={(e) => { setFolderRenameValue(e.target.value); setFolderRenameError(null); }}
          aria-label={t(lang, 'folderName')}
          aria-invalid={!!folderRenameError}
          className="w-full glass rounded-xl px-4 py-2.5 text-sm outline-hidden focus:ring-2 focus:ring-accent-500/40"
          onKeyDown={(e) => e.key === 'Enter' && void handleFolderRename()}
        />
        {folderRenameError && (
          <p role="alert" className="mt-2 text-xs text-red-500">
            {folderRenameError}
          </p>
        )}
        <div className="flex justify-end gap-2 mt-4">
          <button onClick={() => { setFolderRenameTarget(null); setFolderRenameError(null); }} className="px-4 py-2 text-sm rounded-lg border border-surface-300 dark:border-surface-700">
            {t(lang, 'cancel')}
          </button>
          <button onClick={() => void handleFolderRename()} className="px-4 py-2 text-sm rounded-lg bg-accent-600 hover:bg-accent-700 text-white">
            {t(lang, 'save')}
          </button>
        </div>
      </Modal>

      {/* Bulk move modal */}
      <Modal open={bulkMoveOpen} onClose={() => setBulkMoveOpen(false)} title={t(lang, 'moveToFolder')} width="max-w-sm">
        <div className="space-y-1 max-h-72 overflow-y-auto scrollbar-thin">
          <button
            onClick={() => void handleBulkMove(null)}
            className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl text-sm hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors"
          >
            <FolderOpen size={16} className="text-accent-500" />
            {t(lang, 'root')}
          </button>
          {folders.map((f) => (
            <button
              key={f.id}
              onClick={() => void handleBulkMove(f.id)}
              className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl text-sm hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors"
            >
              <Folder size={16} className="text-amber-400" />
              {f.name}
            </button>
          ))}
          {folders.length === 0 && <p className="text-sm text-surface-400 py-4 text-center">{t(lang, 'emptyMsg')}</p>}
        </div>
      </Modal>

      {/* Info modal */}
      <Modal open={!!infoTarget} onClose={() => setInfoTarget(null)} title={t(lang, 'info')} width="max-w-sm">
        {infoTarget && (
          <dl className="space-y-3 text-sm">
            <InfoRow label={t(lang, 'rename')} value={infoTarget.name} />
            <InfoRow label={t(lang, 'size')} value={formatBytes(infoTarget.size)} />
            <InfoRow label={t(lang, 'type')} value={infoTarget.type} />
            <InfoRow label={t(lang, 'modified')} value={new Date(infoTarget.updatedAt).toLocaleString(lang === 'ar' ? 'ar' : 'fr')} />
            <InfoRow label="ID" value={infoTarget.hash.slice(0, 16) + '…'} />
          </dl>
        )}
      </Modal>

      {/* Notes editing inside preview */}
      {renderPreview ? (
        renderPreview(previewTarget, () => setPreviewTarget(null))
      ) : (
        <PreviewModal file={previewTarget} onClose={() => setPreviewTarget(null)} />
      )}

      {/* Notes modal */}
      <Modal open={!!notesTarget} onClose={() => setNotesTarget(null)} title={`${t(lang, 'notes')} — ${notesTarget?.name || ''}`} width="max-w-sm">
        <textarea
          autoFocus
          value={notesValue}
          onChange={(e) => setNotesValue(e.target.value)}
          rows={5}
          placeholder={t(lang, 'addNotes')}
          className="w-full glass rounded-xl px-4 py-2.5 text-sm outline-hidden focus:ring-2 focus:ring-accent-500/40 resize-none"
        />
        <div className="flex justify-end gap-2 mt-4">
          <button onClick={() => setNotesTarget(null)} className="px-4 py-2 text-sm rounded-lg border border-surface-300 dark:border-surface-700">
            {t(lang, 'cancel')}
          </button>
          <button onClick={() => void saveNotes()} className="px-4 py-2 text-sm rounded-lg bg-accent-600 hover:bg-accent-700 text-white">
            {t(lang, 'save')}
          </button>
        </div>
      </Modal>

      <ConfirmDialog
        open={!!deleteTarget}
        title={t(lang, 'confirmDelete')}
        message={`${t(lang, 'confirmDeleteMsg')} — ${deleteTarget?.name || ''}`}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />

      <ConfirmDialog
        open={!!folderDeleteTarget}
        title={t(lang, 'confirmDelete')}
        message={`${t(lang, 'deleteFolderConfirm')} ${t(lang, 'deleteFolderMovedItems').replace(
          '{count}',
          String(folderDeleteTarget ? folderAffectedCount(folderDeleteTarget) : 0),
        )}`}
        onConfirm={() => void confirmDeleteFolder()}
        onCancel={() => setFolderDeleteTarget(null)}
      />

      <ConfirmDialog
        open={bulkDeleteOpen}
        title={t(lang, 'confirmDelete')}
        message={`${t(lang, 'confirmDeleteMsg')} (${selectedVisible.length})`}
        onConfirm={() => void handleBulkDelete()}
        onCancel={() => setBulkDeleteOpen(false)}
      />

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

function FileActions({
  onRename,
  onMove,
  onInfo,
  onDelete,
  onDuplicate,
  onPreview,
  onNotes,
  onArchive,
  onOpenExternal,
}: {
  onRename: () => void;
  onMove: () => void;
  onInfo: () => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onPreview: () => void;
  onNotes: () => void;
  onArchive?: () => void;
  onOpenExternal?: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <button aria-label="Actions" className="p-1.5 rounded-lg hover:bg-surface-200 dark:hover:bg-surface-700">
          <MoreVertical size={16} />
        </button>
      </DropdownMenuTrigger>
      {/* Portal + collision-aware positioning keep the menu fully on screen and
          escape overflow-hidden / backdrop-filter ancestors (mobile RTL & LTR). */}
      <DropdownMenuContent
        align="end"
        side="bottom"
        sideOffset={4}
        collisionPadding={12}
        className="glass w-44 rounded-xl p-1.5 shadow-lg"
      >
        <MenuItem icon={Eye} labelKey="preview" onClick={() => { onPreview(); setOpen(false); }} />
        {onOpenExternal && (
          <MenuItem
            icon={ExternalLink}
            labelKey="openInPowerPoint"
            onClick={() => { onOpenExternal(); setOpen(false); }}
          />
        )}
        <MenuItem icon={StickyNote} labelKey="notes" onClick={() => { onNotes(); setOpen(false); }} />
        {onArchive && (
          <MenuItem
            icon={Archive}
            labelKey="archive"
            onClick={() => {
              onArchive();
              setOpen(false);
            }}
          />
        )}
        <MenuItem icon={Pencil} labelKey="rename" onClick={() => { onRename(); setOpen(false); }} />
        <MenuItem icon={FolderInput} labelKey="move" onClick={() => { onMove(); setOpen(false); }} />
        <MenuItem icon={Copy} labelKey="duplicate" onClick={() => { onDuplicate(); setOpen(false); }} />
        <MenuItem icon={Info} labelKey="info" onClick={() => { onInfo(); setOpen(false); }} />
        <MenuItem icon={Trash2} labelKey="delete" onClick={() => { onDelete(); setOpen(false); }} danger />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function MenuItem({
  icon: Icon,
  labelKey,
  onClick,
  danger,
}: {
  icon: React.ElementType;
  labelKey: 'preview' | 'rename' | 'move' | 'duplicate' | 'info' | 'delete' | 'notes' | 'archive' | 'openInPowerPoint';
  onClick: () => void;
  danger?: boolean;
}) {
  const { data } = useApp();
  return (
    <DropdownMenuItem
      onSelect={() => onClick()}
      className={`w-full gap-2.5 px-3.5 py-2 text-sm transition-colors cursor-pointer rounded-none [&>svg]:size-[15px] ${
        danger
          ? 'text-red-500 hover:bg-red-500/10 focus:bg-red-500/10 focus:text-red-500'
          : 'hover:bg-surface-100 dark:hover:bg-surface-800 focus:bg-surface-100 dark:focus:bg-surface-800'
      }`}
    >
      <Icon size={15} />
      {t(data.language, labelKey)}
    </DropdownMenuItem>
  );
}

function FileCard({
  file,
  lang,
  onFav,
  onPreview,
  onRename,
  onMove,
  onInfo,
  onDelete,
  onDuplicate,
  onNotes,
  onArchive,
  onOpenExternal,
  selected,
  protectedFile,
  onToggleSelect,
}: {
  file: StoredFile;
  lang: 'ar' | 'fr';
  onFav: () => void;
  onPreview: () => void;
  onRename: () => void;
  onMove: () => void;
  onInfo: () => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onNotes: () => void;
  onArchive?: () => void;
  onOpenExternal?: () => void;
  selected?: boolean;
  protectedFile?: boolean;
  onToggleSelect?: () => void;
}) {
  return (
    <div className="glass rounded-2xl p-4 flex flex-col items-center text-center gap-2 hover:-translate-y-0.5 hover:shadow-lg transition-all duration-200 group relative">
      <button
        onClick={onFav}
        aria-label={t(lang, 'pinFavorite')}
        className="absolute top-2.5 end-2.5 p-1"
      >
        <Star size={15} className={file.favorite ? 'fill-amber-400 text-amber-400' : 'text-surface-300 dark:text-surface-600 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 transition-opacity'} />
      </button>
      <button onClick={onPreview} className="flex flex-col items-center gap-2 w-full">
        <div className="w-14 h-14 rounded-2xl bg-surface-100 dark:bg-surface-800/80 flex items-center justify-center">
          <FileTypeIcon name={file.name} size={26} />
        </div>
        <span className="text-xs font-medium w-full truncate px-1" title={file.name}>
          {file.name}
        </span>
        <span className="text-[10px] text-surface-400">{formatBytes(file.size)}</span>
      </button>
      {onOpenExternal && (
        <button
          onClick={onOpenExternal}
          className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-accent-500/15 hover:bg-accent-500/25 text-accent-600 dark:text-accent-400 text-[11px] font-medium border border-accent-500/30 transition-colors"
        >
          <ExternalLink size={12} />
          {t(lang, 'openInPowerPoint')}
        </button>
      )}
      <div className="absolute top-2.5 start-2.5">
        <FileActions
          onRename={onRename}
          onMove={onMove}
          onInfo={onInfo}
          onDelete={onDelete}
          onDuplicate={onDuplicate}
          onPreview={onPreview}
          onNotes={onNotes}
          {...(onArchive ? { onArchive } : {})}
          {...(onOpenExternal ? { onOpenExternal } : {})}
        />
      </div>
      {onToggleSelect && (
        <input
          type="checkbox"
          checked={!!selected}
          disabled={protectedFile}
          onChange={onToggleSelect}
          aria-label={`${t(lang, 'selectFile')}: ${file.name}`}
          className="absolute bottom-2.5 start-2.5 h-4 w-4 accent-accent-500 cursor-pointer disabled:cursor-not-allowed"
        />
      )}
      {protectedFile && (
        <span
          className="absolute bottom-2.5 end-2.5 inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400"
        >
          <Lock size={10} />
          {t(lang, 'locked')}
        </span>
      )}
    </div>
  );
}

function isAncestor(folder: FolderType, targetId: string | null, all: FolderType[]): boolean {
  let cur: FolderType | undefined = all.find((f) => f.id === targetId);
  while (cur) {
    if (cur.id === folder.id) return true;
    cur = all.find((f) => f.id === cur!.parentId);
  }
  return false;
}
