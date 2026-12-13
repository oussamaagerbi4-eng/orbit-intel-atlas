import React, { useState } from 'react';
import {
  Download,
  Upload,
  Database,
  Copy,
  Trash2,
  Sun,
  Moon,
  Globe,
  HardDrive,
  ShieldCheck,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { t } from '@/lib/i18n';
import {
  applyRestore,
  exportBackup,
  prepareRestore,
  downloadBlob,
  BackupExportError,
  BackupIntegrityError,
  BackupStorageError,
  type PreparedRestore,
  type RestoreMode,
} from '@/lib/backup';
import { estimateStorageUsage } from '@/lib/fileStore';
import {
  formatBytes,
  findDuplicates,
  deleteStoredFile,
  getFileIntegrityReport,
  listStoredFiles,
  recoverOrphanFiles,
  removeMissingFileRecords,
  type FileIntegrityReport,
} from '@/lib/fileService';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { CustomSelect } from '@/components/CustomSelect';
import type { Lang } from '@/lib/i18n';

export function SettingsPage() {
  const { data, files, setFiles, setTheme, setLanguage, showToast } = useApp();
  const lang = data.language;
  const [busy, setBusy] = useState(false);
  const [usage, setUsage] = useState<{ usage: number; quota: number }>({ usage: 0, quota: 0 });
  const [dupGroups, setDupGroups] = useState<Awaited<ReturnType<typeof findDuplicates>>>([]);
  const [dupClearTarget, setDupClearTarget] = useState<{ keep: string; remove: string[] } | null>(null);
  const [pendingRestore, setPendingRestore] = useState<{ prepared: PreparedRestore; mode: RestoreMode } | null>(null);
  const [integrity, setIntegrity] = useState<FileIntegrityReport | null>(null);
  const [showRecoverConfirm, setShowRecoverConfirm] = useState(false);
  const [showRemoveConfirm, setShowRemoveConfirm] = useState(false);

  React.useEffect(() => {
    void estimateStorageUsage().then(setUsage);
    void findDuplicates().then(setDupGroups);
    void getFileIntegrityReport()
      .then(setIntegrity)
      .catch(() => setIntegrity(null));
  }, [files]);

  async function doRecoverOrphans() {
    if (busy) return;
    setBusy(true);
    setShowRecoverConfirm(false);
    try {
      await recoverOrphanFiles();
      const updated = await listStoredFiles();
      await setFiles(() => updated);
      showToast(t(lang, 'orphansRecovered'));
    } catch {
      showToast(t(lang, 'saveFailed'));
    } finally {
      setBusy(false);
    }
  }

  async function doRemoveMissingRecords() {
    if (busy) return;
    setBusy(true);
    setShowRemoveConfirm(false);
    try {
      await removeMissingFileRecords();
      const updated = await listStoredFiles();
      await setFiles(() => updated);
      showToast(t(lang, 'missingRecordsRemoved'));
    } catch {
      showToast(t(lang, 'saveFailed'));
    } finally {
      setBusy(false);
    }
  }

  async function doExport() {
    if (busy) return;
    setBusy(true);
    try {
      const blob = await exportBackup();
      const stamp = new Date().toISOString().slice(0, 10);
      downloadBlob(blob, `tiu-backup-${stamp}.json`);
      showToast(t(lang, 'backupExported'));
    } catch (err) {
      showToast(
        err instanceof BackupExportError
          ? `${t(lang, 'backupExportFail')} ${err.fileName}`
          : t(lang, 'backupExportFail'),
      );
    } finally {
      setBusy(false);
    }
  }

  // Validate the whole backup first; nothing is written until the user
  // confirms the explicit mode (merge vs. full replace) in the dialog below.
  async function stageRestore(file: globalThis.File | undefined, mode: RestoreMode) {
    if (!file || busy) return;
    setBusy(true);
    try {
      const json = await file.text();
      const prepared = await prepareRestore(json);
      setPendingRestore({ prepared, mode });
    } catch (err) {
      showToast(
        err instanceof BackupIntegrityError
          ? `${t(lang, 'backupDamaged')} ${err.fileName}`
          : t(lang, 'backupImportFail'),
      );
    } finally {
      setBusy(false);
    }
  }

  async function confirmRestore() {
    if (!pendingRestore || busy) return;
    setBusy(true);
    try {
      await applyRestore(pendingRestore.prepared, pendingRestore.mode, {
        // Best-effort safety copy of the current state. If it cannot be
        // exported, applyRestore aborts before writing anything.
        beforeApply: async () => {
          const snapshot = await exportBackup();
          const stamp = new Date().toISOString().slice(0, 10);
          downloadBlob(snapshot, `tiu-prerestore-${stamp}.json`);
        },
      });
      setPendingRestore(null);
      window.location.reload();
    } catch (err) {
      setPendingRestore(null);
      setBusy(false);
      if (err instanceof BackupStorageError) {
        showToast(t(lang, 'backupStorageFull'));
      } else if (err instanceof BackupExportError) {
        showToast(`${t(lang, 'backupSnapshotFail')} ${err.fileName}`);
      } else if (err instanceof BackupIntegrityError) {
        showToast(`${t(lang, 'backupDamaged')} ${err.fileName}`);
      } else {
        showToast(t(lang, 'backupImportFail'));
      }
    }
  }

  const totalSize = files.reduce((acc, f) => acc + f.size, 0);

  return (
    <div className="space-y-5 max-w-3xl mx-auto">
      {/* Appearance */}
      <section className="glass rounded-2xl p-5 space-y-4">
        <h3 className="text-sm font-semibold">{t(lang, 'settings')}</h3>
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2 text-sm">
            {data.theme === 'dark' ? <Moon size={16} className="text-accent-500" /> : <Sun size={16} className="text-amber-500" />}
            {t(lang, 'theme')}
          </span>
          <div className="flex glass rounded-xl overflow-hidden">
            <button
              onClick={() => setTheme('dark')}
              className={`px-4 py-2 text-xs ${data.theme === 'dark' ? 'text-accent-500 bg-accent-500/10' : ''}`}
            >
              {t(lang, 'dark')}
            </button>
            <button
              onClick={() => setTheme('light')}
              className={`px-4 py-2 text-xs ${data.theme === 'light' ? 'text-accent-500 bg-accent-500/10' : ''}`}
            >
              {t(lang, 'light')}
            </button>
          </div>
        </div>
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2 text-sm">
            <Globe size={16} className="text-accent-500" />
            {t(lang, 'language')}
          </span>
          <CustomSelect
            value={lang}
            onChange={(v) => setLanguage(v as Lang)}
            ariaLabel={t(lang, 'language')}
            options={[
              { value: 'ar', label: 'العربية' },
              { value: 'fr', label: 'Français' },
            ]}
            className="glass rounded-xl px-3 py-2 text-sm bg-transparent cursor-pointer flex items-center gap-2 shrink-0"
          />
        </div>
      </section>

      {/* Storage */}
      <section className="glass rounded-2xl p-5 space-y-3">
        <h3 className="text-sm font-semibold flex items-center gap-2">
          <HardDrive size={16} className="text-accent-500" />
          {t(lang, 'storage')}
        </h3>
        <div className="grid grid-cols-3 gap-3 text-center">
          <div className="rounded-xl bg-surface-100/60 dark:bg-surface-900/60 py-3">
            <div className="text-lg font-extrabold">{files.length}</div>
            <div className="text-[11px] text-surface-400">{t(lang, 'files')}</div>
          </div>
          <div className="rounded-xl bg-surface-100/60 dark:bg-surface-900/60 py-3">
            <div className="text-lg font-extrabold">{formatBytes(totalSize)}</div>
            <div className="text-[11px] text-surface-400">{t(lang, 'totalSize')}</div>
          </div>
          <div className="rounded-xl bg-surface-100/60 dark:bg-surface-900/60 py-3">
            <div className="text-lg font-extrabold">{formatBytes(usage.quota > 0 ? usage.usage : totalSize)}</div>
            <div className="text-[11px] text-surface-400">{t(lang, 'storageUsed')}</div>
          </div>
        </div>
        {usage.quota > 0 ? (
          <p className="text-[11px] text-surface-400">
            {t(lang, 'storageQuota')}: {formatBytes(usage.quota)} · {Math.min(100, Math.max(0, Math.round((usage.usage / usage.quota) * 100)))}%
          </p>
        ) : (
          <p className="text-[11px] text-surface-400">{t(lang, 'storageQuotaUnavailable')}</p>
        )}
        {usage.quota > 0 && usage.usage / usage.quota >= 0.95 ? (
          <p className="text-[11px] text-red-400">{t(lang, 'storageCriticalSpace')}</p>
        ) : usage.quota > 0 && usage.usage / usage.quota >= 0.85 ? (
          <p className="text-[11px] text-amber-500">{t(lang, 'storageLowSpace')}</p>
        ) : null}
        <p className="text-[11px] text-surface-400">{t(lang, 'storageType')}</p>
        {integrity && (integrity.missing.length > 0 || integrity.orphans.length > 0) && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2">
            {integrity.missing.length > 0 && (
              <p className="text-xs text-surface-700 dark:text-surface-200">
                {t(lang, 'missingFiles')}: {integrity.missing.length}
              </p>
            )}
            {integrity.orphans.length > 0 && (
              <p className="text-xs text-surface-700 dark:text-surface-200">
                {t(lang, 'orphanFiles')}: {integrity.orphans.length}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {integrity.orphans.length > 0 && (
                <button
                  onClick={() => setShowRecoverConfirm(true)}
                  disabled={busy}
                  className="flex items-center gap-2 px-3 py-2 rounded-xl glass text-xs font-medium hover:border-accent-500/40 transition-all disabled:opacity-50"
                >
                  <ShieldCheck size={14} className="text-accent-500" />
                  {t(lang, 'recoverOrphans')} ({integrity.orphans.length})
                </button>
              )}
              {integrity.missing.length > 0 && (
                <button
                  onClick={() => setShowRemoveConfirm(true)}
                  disabled={busy}
                  className="flex items-center gap-2 px-3 py-2 rounded-xl glass text-xs font-medium hover:border-red-400/60 transition-all disabled:opacity-50"
                >
                  <Trash2 size={14} className="text-red-500" />
                  {t(lang, 'removeMissingRecords')} ({integrity.missing.length})
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Backup */}
      <section className="glass rounded-2xl p-5 space-y-3">
        <h3 className="text-sm font-semibold flex items-center gap-2">
          <Database size={16} className="text-accent-500" />
          {t(lang, 'backup')}
        </h3>
        <p className="text-xs text-surface-400">{t(lang, 'backupHint')}</p>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => void doExport()}
            disabled={busy}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-accent-600 hover:bg-accent-700 disabled:opacity-50 text-white text-sm font-medium transition-colors"
          >
            <Download size={15} />
            {t(lang, 'exportBackup')}
          </button>
          <label
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl glass text-sm font-medium hover:border-accent-500/40 cursor-pointer transition-all ${busy ? 'opacity-50 pointer-events-none' : ''}`}
          >
            <Upload size={15} className="text-accent-500" />
            {t(lang, 'restoreModeMerge')}
            <input
              type="file"
              accept=".json,application/json"
              className="hidden"
              disabled={busy}
              onChange={(e) => {
                void stageRestore(e.target.files?.[0], 'merge');
                e.target.value = '';
              }}
            />
          </label>
          <label
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl glass text-sm font-medium hover:border-red-400/60 cursor-pointer transition-all ${busy ? 'opacity-50 pointer-events-none' : ''}`}
          >
            <Upload size={15} className="text-red-500" />
            {t(lang, 'restoreModeFull')}
            <input
              type="file"
              accept=".json,application/json"
              className="hidden"
              disabled={busy}
              onChange={(e) => {
                void stageRestore(e.target.files?.[0], 'full');
                e.target.value = '';
              }}
            />
          </label>
        </div>
      </section>

      {/* Duplicates */}
      <section className="glass rounded-2xl p-5 space-y-3">
        <h3 className="text-sm font-semibold flex items-center gap-2">
          <Copy size={16} className="text-accent-500" />
          {t(lang, 'duplicates')}
        </h3>
        {dupGroups.length === 0 ? (
          <p className="text-xs text-surface-400 py-2 flex items-center gap-2">
            <ShieldCheck size={14} className="text-emerald-500" />
            {t(lang, 'noDuplicates')}
          </p>
        ) : (
          <ul className="space-y-2">
            {dupGroups.map((group, i) => (
              <li key={i} className="rounded-xl bg-surface-100/60 dark:bg-surface-900/60 p-3 space-y-1.5">
                {group.map((f, j) => (
                  <div key={f.id} className="flex items-center gap-2 text-xs">
                    <span className={`w-1.5 h-1.5 rounded-full ${j === 0 ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                    <span className="flex-1 truncate">{f.name}</span>
                    <span className="text-[10px] text-surface-400">{formatBytes(f.size)}</span>
                    {j > 0 && (
                      <button
                        onClick={() =>
                          {
                          const first = group[0];
                          if (first) setDupClearTarget({ keep: first.id, remove: group.slice(1).map((x) => x.id) });
                        }
                        }
                        className="text-red-500 p-1"
                        aria-label={t(lang, 'delete')}
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                ))}
              </li>
            ))}
          </ul>
        )}
      </section>

      <ConfirmDialog
        open={pendingRestore !== null}
        title={pendingRestore?.mode === 'full' ? t(lang, 'restoreModeFull') : t(lang, 'restoreModeMerge')}
        message={
          pendingRestore?.mode === 'full'
            ? t(lang, 'restoreConfirmFull')
            : t(lang, 'restoreConfirmMerge')
        }
        danger={pendingRestore?.mode === 'full'}
        onConfirm={() => void confirmRestore()}
        onCancel={() => setPendingRestore(null)}
      />

      <ConfirmDialog
        open={showRecoverConfirm}
        title={t(lang, 'recoverOrphans')}
        message={t(lang, 'confirmRecoverOrphans')}
        danger={false}
        onConfirm={() => void doRecoverOrphans()}
        onCancel={() => setShowRecoverConfirm(false)}
      />

      <ConfirmDialog
        open={showRemoveConfirm}
        title={t(lang, 'removeMissingRecords')}
        message={t(lang, 'confirmRemoveMissing')}
        onConfirm={() => void doRemoveMissingRecords()}
        onCancel={() => setShowRemoveConfirm(false)}
      />

      <ConfirmDialog
        open={!!dupClearTarget}
        title={t(lang, 'duplicates')}
        message={t(lang, 'confirmDeleteMsg')}
        onConfirm={() => {
          if (!dupClearTarget) return;
          void (async () => {
            for (const id of dupClearTarget.remove) {
              await deleteStoredFile(id);
            }
            setFiles((prev) => prev.filter((f) => !dupClearTarget.remove.includes(f.id)));
            setDupClearTarget(null);
            showToast(t(lang, 'fileDeleted'));
          })();
        }}
        onCancel={() => setDupClearTarget(null)}
      />

    </div>
  );
}
