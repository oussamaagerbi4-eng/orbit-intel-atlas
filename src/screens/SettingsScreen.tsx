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
import { exportBackup, importBackup, downloadBlob, BackupIntegrityError } from '@/lib/backup';
import { estimateStorageUsage } from '@/lib/fileStore';
import { formatBytes, findDuplicates, deleteStoredFile } from '@/lib/fileService';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import type { Lang } from '@/lib/i18n';

export function SettingsPage() {
  const { data, files, setFiles, setTheme, setLanguage, showToast } = useApp();
  const lang = data.language;
  const [busy, setBusy] = useState(false);
  const [usage, setUsage] = useState<{ usage: number; quota: number }>({ usage: 0, quota: 0 });
  const [dupGroups, setDupGroups] = useState<Awaited<ReturnType<typeof findDuplicates>>>([]);
  const [dupClearTarget, setDupClearTarget] = useState<{ keep: string; remove: string[] } | null>(null);

  React.useEffect(() => {
    void estimateStorageUsage().then(setUsage);
    void findDuplicates().then(setDupGroups);
  }, [files]);

  async function doExport() {
    setBusy(true);
    try {
      const blob = await exportBackup();
      const stamp = new Date().toISOString().slice(0, 10);
      downloadBlob(blob, `tiu-backup-${stamp}.json`);
      showToast(t(lang, 'backupExported'));
    } finally {
      setBusy(false);
    }
  }

  async function doImport(file: globalThis.File | undefined) {
    if (!file) return;
    setBusy(true);
    try {
      const json = await file.text();
      await importBackup(json);
      window.location.reload();
    } catch (err) {
      showToast(
        err instanceof BackupIntegrityError
          ? `${t(lang, 'backupDamaged')} ${err.fileName}`
          : t(lang, 'backupImportFail'),
      );
      setBusy(false);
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
          <select
            value={lang}
            onChange={(e) => setLanguage(e.target.value as Lang)}
            className="glass rounded-xl px-3 py-2 text-sm bg-transparent cursor-pointer"
          >
            <option value="ar">العربية</option>
            <option value="fr">Français</option>
          </select>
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
            <div className="text-lg font-extrabold">{formatBytes(usage.usage)}</div>
            <div className="text-[11px] text-surface-400">{t(lang, 'storageUsed')}</div>
          </div>
        </div>
        <p className="text-[11px] text-surface-400">{t(lang, 'storageType')}</p>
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
          <label className="flex items-center gap-2 px-4 py-2.5 rounded-xl glass text-sm font-medium hover:border-accent-500/40 cursor-pointer transition-all">
            <Upload size={15} className="text-accent-500" />
            {t(lang, 'importBackup')}
            <input
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                void doImport(e.target.files?.[0]);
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
