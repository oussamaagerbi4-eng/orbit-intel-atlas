import { useMemo, useState } from 'react';
import { Clock3, FileCode2, GitCommitHorizontal, History, Search } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { t } from '@/lib/i18n';
import { affectedModules, filterChanges, formatChangeDate, historyCapturedAt, savedChanges } from '@/lib/changeHistory';
import { EmptyState } from '@/components/EmptyState';

export function HistoryPage() {
  const { data } = useApp();
  const lang = data.language;
  const [query, setQuery] = useState('');
  const changes = useMemo(() => filterChanges(savedChanges, query, lang), [query, lang]);

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <section className="space-y-3 border-b border-surface-200 dark:border-surface-800 pb-6">
        <div className="flex items-center gap-3">
          <History size={26} className="shrink-0 text-accent-500" />
          <h2 className="text-2xl font-bold">{t(lang, 'changeHistory')}</h2>
        </div>
        <p className="text-sm text-surface-600 dark:text-surface-400">{t(lang, 'historyDescription')}</p>
        <p className="text-xs text-surface-500 dark:text-surface-400">
          {t(lang, 'historySnapshot')} <time dateTime={historyCapturedAt}>{formatChangeDate(historyCapturedAt, lang)}</time>
          {' · '}{new Intl.NumberFormat(lang).format(savedChanges.length)} {t(lang, 'historyCount')}
        </p>
        <p className="text-xs text-surface-500 dark:text-surface-400 leading-relaxed">{t(lang, 'historySnapshotHint')}</p>
      </section>

      <div className="relative">
        <Search size={18} className="absolute start-3 top-3 text-surface-400 pointer-events-none" />
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)}
          aria-label={t(lang, 'historySearch')} placeholder={t(lang, 'historySearch')}
          className="w-full h-11 ps-10 pe-3 rounded-lg border border-surface-300 dark:border-surface-700 bg-surface-100 dark:bg-surface-900 text-sm focus:outline-none focus:ring-2 focus:ring-accent-500" />
      </div>

      {changes.length === 0 ? <EmptyState title={t(lang, 'historyNoResults')} message="" icon={<Search size={28} />} /> : (
        <ol className="space-y-4">
          {changes.map((change) => {
            const modules = affectedModules(change.files);
            return (
              <li key={change.id}>
                <article className="glass rounded-lg border border-surface-200 dark:border-surface-800 p-4 sm:p-5 space-y-4 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-surface-500 dark:text-surface-400">
                    <span className="flex items-center gap-2"><Clock3 size={14} /><time dateTime={change.date} title={change.date}>{formatChangeDate(change.date, lang)}</time></span>
                    <span className="inline-flex items-center gap-1.5"><GitCommitHorizontal size={16} /><code dir="ltr" className="select-text">{change.shortId}</code></span>
                  </div>
                  <h3 className="font-semibold text-base">{t(lang, change.merge ? 'historyMerge' : 'historyUpdate')}{' — '}{t(lang, modules[0] ?? 'historyOther')}</h3>
                  <div>
                    <h4 className="text-xs font-semibold mb-2 text-surface-500 dark:text-surface-400">{t(lang, 'historyModules')}</h4>
                    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-accent-600 dark:text-accent-400">
                      {modules.map((key) => <li key={key}>{t(lang, key)}</li>)}
                    </ul>
                  </div>
                  <details className="border-t border-surface-200 dark:border-surface-800 pt-3">
                    <summary className="cursor-pointer text-sm font-medium focus-visible:outline-accent-500">
                      <FileCode2 size={16} className="inline-block align-middle me-2 text-accent-500" />
                      {t(lang, 'historyFiles')} ({new Intl.NumberFormat(lang).format(change.files.length)})
                    </summary>
                    <ul dir="ltr" className="mt-3 space-y-1 text-start text-xs text-surface-600 dark:text-surface-400 font-mono select-text">
                      {change.files.map((file) => <li key={file} className="break-all py-1">{file}</li>)}
                    </ul>
                  </details>
                  <details className="text-xs text-surface-500 dark:text-surface-400">
                    <summary className="cursor-pointer">{t(lang, 'historyOriginal')}</summary>
                    <p dir="auto" className="mt-2 break-words select-text">{change.subject}</p>
                  </details>
                </article>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}