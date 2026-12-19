import React, { useMemo } from 'react';
import {
  Files,
  Presentation,
  FileText,
  Briefcase,
  HardDrive,
  Star,
  Clock,
  Upload,
  Plus,
  Map,
  ArrowLeftRight,
  Trash2,
  PenLine,
  Archive,
  FolderPlus,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { t, type TranslationKey } from '@/lib/i18n';
import { formatBytes } from '@/lib/fileService';
import { isPresentationFile } from '@/lib/fileCenter';
import { estimateStorageUsage } from '@/lib/fileStore';
import { Link } from '@tanstack/react-router';
import { PAGE_PATHS, type PageId } from '@/lib/pages';
import { FileTypeIcon } from '@/components/FileTypeIcon';

const ACT_ICON: Record<string, React.ElementType> = {
  import: Upload,
  create: Plus,
  update: PenLine,
  delete: Trash2,
  move: ArrowLeftRight,
  rename: PenLine,
  archive: Archive,
};

function timeAgo(ts: number, lang: 'ar' | 'fr'): string {
  const diff = Date.now() - ts;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return lang === 'ar' ? 'الآن' : 'à l’instant';
  if (mins < 60) return lang === 'ar' ? `قبل ${mins} د` : `il y a ${mins} min`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return lang === 'ar' ? `قبل ${hrs} س` : `il y a ${hrs} h`;
  const days = Math.floor(hrs / 24);
  return lang === 'ar' ? `قبل ${days} ي` : `il y a ${days} j`;
}

export function DashboardPage() {
  const { data, files } = useApp();
  const lang = data.language;
  const [usage, setUsage] = React.useState<{ usage: number; quota: number }>({ usage: 0, quota: 0 });

  React.useEffect(() => {
    void estimateStorageUsage().then(setUsage);
  }, [files.length]);

  const stats = useMemo(() => {
    const presentations = files.filter(isPresentationFile).length;
    const reports = files.filter((f) => /\.(docx?|pdf)$/i.test(f.name)).length;
    const activeProjects = data.projects.filter((p) => p.status === 'active').length;
    const favs = files.filter((f) => f.favorite);
    return { presentations, reports, activeProjects, favs };
  }, [files, data.projects]);

  const totalSize = files.reduce((acc, f) => acc + f.size, 0);
  const storagePct = usage.quota > 0 ? (usage.usage / usage.quota) * 100 : 0;

  const cards: Array<{ label: TranslationKey; value: number | string; icon: React.ElementType; page: PageId; color: string }> = [
    { label: 'totalFiles', value: files.length, icon: Files, page: 'workspace', color: 'text-cyan-500 bg-cyan-500/10' },
    { label: 'totalPresentations', value: stats.presentations, icon: Presentation, page: 'presentations', color: 'text-amber-500 bg-amber-500/10' },
    { label: 'totalReports', value: stats.reports, icon: FileText, page: 'reports', color: 'text-emerald-500 bg-emerald-500/10' },
    { label: 'activeProjects', value: stats.activeProjects, icon: Briefcase, page: 'projects', color: 'text-sky-500 bg-sky-500/10' },
  ];

  const shortcuts: Array<{ key: TranslationKey; page: PageId; icon: React.ElementType }> = [
    { key: 'goWorkspace', page: 'workspace', icon: Files },
    { key: 'goPresentations', page: 'presentations', icon: Presentation },
    { key: 'goReports', page: 'reports', icon: FileText },
    { key: 'goProjects', page: 'projects', icon: Briefcase },
    { key: 'goGeo', page: 'geo', icon: Map },
  ];

  return (
    <div className="space-y-8 max-w-7xl mx-auto">
      {/* Welcome */}
      <section className="glass rounded-2xl p-6 lg:p-8 animate-fade-up relative overflow-hidden">
        <div className="absolute -top-24 -end-24 w-64 h-64 rounded-full bg-accent-500/10 blur-3xl pointer-events-none" />
        <h2 className="text-2xl font-extrabold mb-1">{t(lang, 'welcome')}</h2>
        <p className="text-sm text-surface-500 dark:text-surface-400">{t(lang, 'welcomeSub')}</p>
      </section>

      {/* Stat cards */}
      <section className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        {cards.map(({ label, value, icon: Icon, page, color }) => (
          <Link
            key={label}
            to={PAGE_PATHS[page]}
            className="glass rounded-2xl p-5 text-start hover:-translate-y-0.5 hover:shadow-lg transition-all duration-200 group"
          >
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center mb-3 ${color}`}>
              <Icon size={20} />
            </div>
            <div className="text-2xl font-extrabold">{value}</div>
            <div className="text-xs text-surface-500 dark:text-surface-400 mt-0.5">{t(lang, label)}</div>
          </Link>
        ))}
      </section>

      <div className="grid lg:grid-cols-3 gap-6">
        {/* Recent activity */}
        <section className="glass rounded-2xl p-5 lg:col-span-2">
          <h3 className="font-semibold text-sm mb-4 flex items-center gap-2">
            <Clock size={16} className="text-accent-500" />
            {t(lang, 'recentActivity')}
          </h3>
          {data.activity.length === 0 ? (
            <p className="text-sm text-surface-400 py-6 text-center">{t(lang, 'emptyMsg')}</p>
          ) : (
            <ul className="space-y-1">
              {data.activity.slice(0, 7).map((a) => {
                const Icon = ACT_ICON[a.kind] || Clock;
                return (
                  <li key={a.id} className="flex items-center gap-3 py-2 px-2 rounded-lg hover:bg-surface-100/60 dark:hover:bg-surface-800/40 transition-colors">
                    <span className="w-7 h-7 rounded-lg bg-accent-500/10 text-accent-500 flex items-center justify-center shrink-0">
                      <Icon size={14} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium truncate">{a.title}</div>
                      <div className="text-[11px] text-surface-400 truncate">{a.detail}</div>
                    </div>
                    <span className="text-[10px] text-surface-400 shrink-0">{timeAgo(a.at, lang)}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <div className="space-y-6">
          {/* Storage */}
          <section className="glass rounded-2xl p-5">
            <h3 className="font-semibold text-sm mb-4 flex items-center gap-2">
              <HardDrive size={16} className="text-accent-500" />
              {t(lang, 'storage')}
            </h3>
            <div className="space-y-3">
              <div className="flex justify-between text-xs">
                <span className="text-surface-500">{t(lang, 'storageUsed')}</span>
                <span className="font-semibold">{formatBytes(usage.quota > 0 ? usage.usage : totalSize)}</span>
              </div>
              <div className="h-2 rounded-full bg-surface-200 dark:bg-surface-800 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    storagePct >= 95
                      ? 'bg-red-500'
                      : storagePct >= 85
                        ? 'bg-amber-500'
                        : 'bg-linear-to-r from-accent-500 to-sky-400'
                  }`}
                  style={{
                    width: usage.quota ? `${Math.min(100, storagePct)}%` : '4%',
                  }}
                />
              </div>
              {usage.quota > 0 ? (
                <div className="flex justify-between text-[10px] text-surface-400">
                  <span>{t(lang, 'storageQuota')}: {formatBytes(usage.quota)}</span>
                  <span>{t(lang, 'storageType')}</span>
                </div>
              ) : (
                <p className="text-[10px] text-surface-400">{t(lang, 'storageQuotaUnavailable')}</p>
              )}
              {storagePct >= 95 ? (
                <p className="text-[11px] text-red-500">{t(lang, 'storageCriticalSpace')}</p>
              ) : storagePct >= 85 ? (
                <p className="text-[11px] text-amber-500">{t(lang, 'storageLowSpace')}</p>
              ) : null}
            </div>
          </section>

          {/* Quick access */}
          <section className="glass rounded-2xl p-5">
            <h3 className="font-semibold text-sm mb-4">{t(lang, 'quickAccess')}</h3>
            <div className="grid grid-cols-2 gap-2">
              {shortcuts.map(({ key, page, icon: Icon }) => (
                <Link
                  key={key}
                  to={PAGE_PATHS[page]}
                  className="flex items-center gap-2 px-3 py-2.5 rounded-xl text-xs font-medium border border-surface-200 dark:border-surface-800 hover:border-accent-500/40 hover:bg-accent-500/5 transition-all"
                >
                  <Icon size={15} className="text-accent-500 shrink-0" />
                  <span className="truncate">{t(lang, key)}</span>
                </Link>
              ))}
            </div>
          </section>
        </div>
      </div>

      {/* Recently modified */}
      <section className="glass rounded-2xl p-5">
        <h3 className="font-semibold text-sm mb-4 flex items-center gap-2">
          <Clock size={16} className="text-accent-500" />
          {t(lang, 'recentlyModified')}
        </h3>
        {files.length === 0 ? (
          <p className="text-sm text-surface-400 py-6 text-center">{t(lang, 'emptyWorkspace')}</p>
        ) : (
          <ul className="divide-y divide-surface-100 dark:divide-surface-800/60">
            {files.slice(0, 6).map((f) => (
              <li key={f.id} className="flex items-center gap-3 py-2.5">
                <FileTypeIcon name={f.name} size={18} />
                <span className="text-sm flex-1 truncate">{f.name}</span>
                <span className="text-[11px] text-surface-400">{formatBytes(f.size)}</span>
                <span className="text-[11px] text-surface-400 hidden sm:block">{timeAgo(f.updatedAt, lang)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Favorites */}
      <section className="glass rounded-2xl p-5">
        <h3 className="font-semibold text-sm mb-4 flex items-center gap-2">
          <Star size={16} className="text-amber-400" />
          {t(lang, 'favorites')}
        </h3>
        {stats.favs.length === 0 ? (
          <p className="text-sm text-surface-400 py-6 text-center">{t(lang, 'noFavorites')}</p>
        ) : (
          <ul className="divide-y divide-surface-100 dark:divide-surface-800/60">
            {stats.favs.slice(0, 6).map((f) => (
              <li key={f.id} className="flex items-center gap-3 py-2.5">
                <FileTypeIcon name={f.name} size={18} />
                <span className="text-sm flex-1 truncate">{f.name}</span>
                <span className="text-[11px] text-surface-400">{formatBytes(f.size)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
