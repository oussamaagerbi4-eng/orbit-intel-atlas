import snapshot from './change-history.json';
import { t, type Lang, type TranslationKey } from './i18n';

export interface SavedChange {
  id: string;
  shortId: string;
  date: string;
  subject: string;
  merge: boolean;
  files: string[];
}

export const savedChanges: SavedChange[] = snapshot.entries;
export const historyCapturedAt = snapshot.capturedAt;

/** Categorize by actual changed paths, not assumptions based on commit messages. */
export function affectedModules(files: string[]): TranslationKey[] {
  const modules = new Set<TranslationKey>();
  for (const file of files) {
    const path = file.toLowerCase();
    if (path.includes('geo3d') || path.includes('elevation') || path.includes('offlineprotocol')) modules.add('geo3d');
    if (path.includes('geo') || path.includes('kml') || path.includes('tunisia') || path.includes('offlinetile') || path.includes('measurement')) modules.add('geo');
    if (path.includes('workspace') || path.includes('filebrowser') || path.includes('filestore') || path.includes('fileservice')) modules.add('workspace');
    if (path.includes('presentation') || path.includes('pptx')) modules.add('presentations');
    if (path.includes('report')) modules.add('reports');
    if (path.includes('projectsscreen') || path.includes('routes/projects')) modules.add('projects');
    if (path.includes('dashboard') || path === 'src/routes/index.tsx') modules.add('dashboard');
    if (path.includes('settingsscreen') || path.includes('routes/settings')) modules.add('settings');
    if (path.includes('backup') || path.includes('datastore') || path.includes('appcontext') || path.includes('persistence') || path.includes('filestore')) modules.add('historyStorage');
    if (path.includes('intro') || path.includes('globepaths')) modules.add('historyStartup');
    if (path.includes('history')) modules.add('changeHistory');
    if (path.includes('src/test/')) modules.add('historyTests');
    if (path.endsWith('.md') || path.startsWith('.lovable/')) modules.add('historyDocumentation');
    if (path.includes('shell.tsx') || path.includes('styles.css') || path.includes('i18n') || path.includes('pages.ts') || path.includes('__root')) modules.add('historyInterface');
    if (!path.startsWith('src/') && !path.startsWith('public/') && !path.endsWith('.md') && !path.startsWith('.lovable/')) modules.add('historyConfiguration');
  }
  return modules.size ? [...modules] : ['historyOther'];
}

export function filterChanges(changes: SavedChange[], query: string, lang: Lang): SavedChange[] {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return changes;
  return changes.filter((change) => [change.subject, change.id, change.date, ...change.files,
    ...affectedModules(change.files).map((key) => t(lang, key))].join(' ').toLocaleLowerCase().includes(needle));
}

export function formatChangeDate(date: string, lang: Lang): string {
  return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-TN' : 'fr-TN', {
    year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit',
    hour12: false, timeZoneName: 'short',
  }).format(new Date(date));
}