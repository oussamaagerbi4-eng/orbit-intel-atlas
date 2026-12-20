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
  Globe2,
  ArrowLeftRight,
  Trash2,
  PenLine,
  Archive,
  FolderPlus,
  ChevronRight,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { t, type TranslationKey } from '@/lib/i18n';
import { formatBytes, type FileModule } from '@/lib/fileService';
import { isPresentationFile, isReportFile } from '@/lib/fileCenter';
import { estimateStorageUsage } from '@/lib/fileStore';
import { Link } from '@tanstack/react-router';
import { PAGE_PATHS, type PageId } from '@/lib/pages';
import { FileTypeIcon } from '@/components/FileTypeIcon';
import { EmptyState } from '@/components/EmptyState';
import { AnimatedNumber, DashboardCharts } from '@/components/DashboardCharts';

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

function pageForModule(module: FileModule): PageId {
  switch (module) {
    case 'presentation':
      return 'presentations';
    case 'report':
      return 'reports';
    case 'project':
      return 'projects';
    default:
      return 'workspace';
  }
}

export function DashboardPage() {
  const { data, files } = useApp();
  const lang = data.language;
  const [usage, setUsage] = React.useState<{ usage: number; quota: number }>({ usage: 0, quota: 0 });
  const [now, setNow] = React.useState(() => new Date());
  const [online, setOnline] = React.useState(
    () => typeof navigator === 'undefined' ? true : navigator.onLine,
  );

  React.useEffect(() => {
    void estimateStorageUsage().then(setUsage);
  }, [files]);

  React.useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30000);
    return () => window.clearInterval(id);
  }, []);

  React.useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  const stats = useMemo(() => {
    const presentations = files.filter(isPresentationFile).length;
    const reports = files.filter(isReportFile).length;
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
    { key: 'geo3d', page: 'geo3d', icon: Globe2 },
  ];

  const locale = lang === 'ar' ? 'ar-u-nu-latn' : 'fr';
  const dateLabel = new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(now);
  const timeLabel = new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
  }).format(now);

  function activityHref(kind: string, title: string): string {
    if (kind === 'create') return PAGE_PATHS.projects;
    if (['import', 'update', 'delete', 'move', 'rename', 'archive'].includes(kind)) {
      // Activity records carry no target id, so the module is only trusted
      // when the title matches exactly one stored file. Ambiguous or
      // missing matches (renamed/deleted files, duplicate names across
      // modules) fall back deterministically to Workspace.
      const matches = files.filter((f) => f.name === title);
      if (matches.length === 1) return PAGE_PATHS[pageForModule(matches[0]!.moduleId)];
      return PAGE_PATHS.workspace;
    }
    return PAGE_PATHS.workspace;
  }

  return (
    <div className="space-y-5 max-w-7xl mx-auto">
      {/* Command header */}
      <section className="glass rounded-2xl p-5 lg:p-6 animate-fade-up relative overflow-hidden">
        <div className="absolute -top-24 -end-24 w-64 h-64 rounded-full bg-accent-500/10 blur-3xl pointer-events-none" />
        <div className="relative flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-bold tracking-[0.2em] uppercase text-accent-500">
              TIU — {t(lang, 'dashboard')}
            </p>
            <h2 className="text-xl lg:text-2xl font-extrabold mt-1">{t(lang, 'welcome')}</h2>
            <p className="text-sm text-surface-500 dark:text-surface-400 mt-0.5">{t(lang, 'welcomeSub')}</p>
            <p className="text-xs text-surface-400 mt-2">
              <span className="font-mono tabular-nums" dir="ltr">
                {files.length}
              </span>{' '}
              {t(lang, 'files')} ·{' '}
              <span className="font-mono tabular-nums" dir="ltr">
                {stats.activeProjects}
              </span>{' '}
              {t(lang, 'activeProjects')} ·{' '}
              <span className="font-mono tabular-nums" dir="ltr">
                {formatBytes(totalSize)}
              </span>
            </p>
          </div>
          <div className="flex flex-col items-end gap-1.5 shrink-0">
            <span className="font-mono tabular-nums text-lg font-bold leading-none" dir="ltr">
              {timeLabel}
            </span>
            <span className="text-[11px] text-surface-400">{dateLabel}</span>
            <span
              className={`inline-flex items-center gap-1.5 text-[11px] font-medium ${online ? 'text-emerald-500' : 'text-surface-400'}`}
            >
              <span className={`w-2 h-2 rounded-full ${online ? 'bg-emerald-500' : 'bg-surface-400'}`} />
              {online ? <Wifi size={12} /> : <WifiOff size={12} />}
              {online ? t(lang, 'online') : t(lang, 'offline')}
            </span>
          </div>
        </div>
      </section>

      {/* Stat cards */}
      <section className="grid grid-cols-2 xl:grid-cols-4 gap-3 lg:gap-4">
        {cards.map(({ label, value, icon: Icon, page, color }) => (
          <Link
            key={label}
            to={PAGE_PATHS[page]}
            className="glass rounded-2xl p-4 lg:p-5 text-start hover:-translate-y-0.5 hover:shadow-lg transition-all duration-200 group"
          >
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center mb-3 ${color}`}>
              <Icon size={20} />
            </div>
            <div className="font-mono tabular-nums text-2xl lg:text-3xl font-extrabold leading-none" dir="ltr">
              {typeof value === 'number' ? <AnimatedNumber value={value} /> : value}
            </div>
            <div className="text-[11px] font-medium tracking-wide text-surface-500 dark:text-surface-400 mt-1.5">
              {t(lang, label)}
            </div>
          </Link>
        ))}
      </section>

      <DashboardCharts files={files} activity={data.activity} lang={lang} now={now.getTime()} />

      <div className="grid lg:grid-cols-3 gap-5 items-start">
        <div className="lg:col-span-2 space-y-5 min-w-0">
          {/* Recent activity */}
          <section className="glass rounded-2xl p-5">
            <h3 className="font-semibold text-sm mb-3 flex items-center gap-2">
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
                    <li key={a.id}>
                      <Link
                        to={activityHref(a.kind, a.title)}
                        className="flex items-center gap-3 py-2 px-2 rounded-lg hover:bg-surface-100/60 dark:hover:bg-surface-800/40 transition-colors"
                      >
                        <span className="w-7 h-7 rounded-lg bg-accent-500/10 text-accent-500 flex items-center justify-center shrink-0">
                          <Icon size={14} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-medium truncate">{a.title}</span>
                          <span className="block text-[11px] text-surface-400 truncate">{a.detail}</span>
                        </span>
                        <span className="text-[10px] text-surface-400 shrink-0 font-mono tabular-nums">{timeAgo(a.at, lang)}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Recently modified */}
          <section className="glass rounded-2xl p-5">
            <h3 className="font-semibold text-sm mb-3 flex items-center gap-2">
              <Clock size={16} className="text-accent-500" />
              {t(lang, 'recentlyModified')}
            </h3>
            {files.length === 0 ? (
              <EmptyState title={t(lang, 'emptyTitle')} message={t(lang, 'emptyWorkspace')} icon={<Files size={28} />} />
            ) : (
              <ul className="divide-y divide-surface-100 dark:divide-surface-800/60">
                {[...files]
                  .sort((a, b) => b.updatedAt - a.updatedAt)
                  .slice(0, 6)
                  .map((f) => (
                    <li key={f.id}>
                      <Link
                        to={PAGE_PATHS[pageForModule(f.moduleId)]}
                        className="flex items-center gap-3 py-2.5 rounded-lg px-2 hover:bg-surface-100/60 dark:hover:bg-surface-800/40 transition-colors"
                      >
                        <FileTypeIcon name={f.name} size={18} />
                        <span className="text-sm flex-1 truncate">{f.name}</span>
                        <span className="text-[11px] text-surface-400 font-mono tabular-nums" dir="ltr">{formatBytes(f.size)}</span>
                        <span className="text-[11px] text-surface-400 hidden sm:block font-mono tabular-nums">{timeAgo(f.updatedAt, lang)}</span>
                        <ChevronRight size={14} className="text-surface-300 dark:text-surface-600 shrink-0 rtl:-scale-x-100" />
                      </Link>
                    </li>
                  ))}
              </ul>
            )}
          </section>
        </div>

        <div className="space-y-5 min-w-0">
          {/* Storage */}
          <section className="glass rounded-2xl p-5">
            <h3 className="font-semibold text-sm mb-3 flex items-center gap-2">
              <HardDrive size={16} className="text-accent-500" />
              {t(lang, 'storage')}
            </h3>
            <div className="space-y-3">
              <div className="flex justify-between text-xs">
                <span className="text-surface-500">{t(lang, 'storageUsed')}</span>
                <span className="font-semibold font-mono tabular-nums" dir="ltr">
                  {formatBytes(usage.quota > 0 ? usage.usage : totalSize)}
                </span>
              </div>
              {usage.quota > 0 ? (
                <>
                  <div className="h-2 rounded-full bg-surface-200 dark:bg-surface-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        storagePct >= 95
                          ? 'bg-red-500'
                          : storagePct >= 85
                            ? 'bg-amber-500'
                            : 'bg-linear-to-r from-accent-500 to-sky-400'
                      }`}
                      style={{ width: `${Math.min(100, storagePct)}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-[10px] text-surface-400">
                    <span>{t(lang, 'storageQuota')}: {formatBytes(usage.quota)}</span>
                    <span>{t(lang, 'storageType')}</span>
                  </div>
                  {storagePct >= 95 ? (
                    <p className="text-[11px] text-red-500">{t(lang, 'storageCriticalSpace')}</p>
                  ) : storagePct >= 85 ? (
                    <p className="text-[11px] text-amber-500">{t(lang, 'storageLowSpace')}</p>
                  ) : null}
                </>
              ) : (
                <p className="text-[11px] text-surface-400">{t(lang, 'storageQuotaUnavailable')}</p>
              )}
            </div>
          </section>

          {/* Quick access */}
          <section className="glass rounded-2xl p-5">
            <h3 className="font-semibold text-sm mb-3">{t(lang, 'quickAccess')}</h3>
            <div className="grid grid-cols-2 gap-2">
              {shortcuts.map(({ key, page, icon: Icon }) => (
                <Link
                  key={key}
                  to={PAGE_PATHS[page]}
                  className="flex items-center gap-2 px-3 py-2.5 rounded-xl text-xs font-medium border border-surface-200 dark:border-surface-800 hover:border-accent-500/40 hover:bg-accent-500/5 transition-all min-w-0"
                >
                  <Icon size={15} className="text-accent-500 shrink-0" />
                  <span className="truncate">{t(lang, key)}</span>
                </Link>
              ))}
            </div>
          </section>

          {/* Favorites */}
          <section className="glass rounded-2xl p-5">
            <h3 className="font-semibold text-sm mb-3 flex items-center gap-2">
              <Star size={16} className="text-amber-400" />
              {t(lang, 'favorites')}
            </h3>
            {stats.favs.length === 0 ? (
              <p className="text-sm text-surface-400 py-6 text-center">{t(lang, 'noFavorites')}</p>
            ) : (
              <ul className="divide-y divide-surface-100 dark:divide-surface-800/60">
                {stats.favs.slice(0, 6).map((f) => (
                  <li key={f.id}>
                    <Link
                      to={PAGE_PATHS[pageForModule(f.moduleId)]}
                      className="flex items-center gap-3 py-2.5 rounded-lg px-2 hover:bg-surface-100/60 dark:hover:bg-surface-800/40 transition-colors"
                    >
                      <FileTypeIcon name={f.name} size={18} />
                      <span className="text-sm flex-1 truncate">{f.name}</span>
                      <span className="text-[11px] text-surface-400 font-mono tabular-nums" dir="ltr">{formatBytes(f.size)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
