import React, { useState } from 'react';
import {
  LayoutDashboard,
  Files,
  FolderOpen,
  Presentation,
  FileText,
  Briefcase,
  Map,
  Globe2,
  CloudSun,
  Settings,
  History,
  Sun,
  Moon,
  Menu,
  X,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { t, type TranslationKey } from '@/lib/i18n';
import { Link, useLocation } from '@tanstack/react-router';
import { CustomSelect } from '@/components/CustomSelect';
import { PAGE_PATHS, pageFromPath, type PageId } from '@/lib/pages';

const NAV: Array<{ id: PageId; icon: React.ElementType; key: TranslationKey }> = [
  { id: 'dashboard', icon: LayoutDashboard, key: 'dashboard' },
  { id: 'files', icon: Files, key: 'fileCenter' },
  { id: 'workspace', icon: FolderOpen, key: 'workspace' },
  { id: 'presentations', icon: Presentation, key: 'presentations' },
  { id: 'reports', icon: FileText, key: 'reports' },
  { id: 'projects', icon: Briefcase, key: 'projects' },
  { id: 'geo', icon: Map, key: 'geo' },
  { id: 'geo3d', icon: Globe2, key: 'geo3d' },
  { id: 'weather', icon: CloudSun, key: 'weatherTitle' },
  { id: 'settings', icon: Settings, key: 'settings' },
  { id: 'history', icon: History, key: 'changeHistory' },
];

export function Shell({ children }: { children: React.ReactNode }) {
  const page = pageFromPath(useLocation({ select: (l) => l.pathname }));
  const { data, setTheme, setLanguage } = useApp();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const lang = data.language;
  const dark = data.theme === 'dark';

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

  const navItems = (
    <nav className="flex flex-col gap-1 px-3" aria-label="Main navigation">
      {NAV.map(({ id, icon: Icon, key }) => {
        const isActive = page === id;
        return (
          <Link
            key={id}
            to={PAGE_PATHS[id]}
            onClick={() => setMobileOpen(false)}
            aria-current={isActive ? 'page' : undefined}
            className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 ${
              isActive
                ? 'bg-accent-500/10 text-accent-600 dark:text-accent-400 border border-accent-500/20'
                : 'text-surface-600 dark:text-surface-400 hover:bg-surface-100 dark:hover:bg-surface-800/60 border border-transparent'
            }`}
          >
            <Icon size={18} className={isActive ? 'text-accent-500' : ''} />
            <span>{t(lang, key)}</span>
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen bg-surface-50 dark:bg-surface-950">
      {/* Desktop sidebar */}
      <aside className="hidden lg:flex fixed inset-y-0 w-64 flex-col overflow-y-auto glass border-e border-surface-200 dark:border-surface-800 z-30">
        <Brand />
        {navItems}
        <div className="mt-auto p-4 flex items-center justify-between">
          <span className={`flex items-center gap-1.5 text-[11px] ${online ? 'text-emerald-500' : 'text-surface-400'}`}>
            {online ? <Wifi size={13} /> : <WifiOff size={13} />}
            {online ? t(lang, 'online') : t(lang, 'offline')}
          </span>
        </div>
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-xs" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 start-0 w-72 glass flex flex-col overflow-y-auto py-4 animate-fade-up">
            <div className="flex items-center justify-between px-4 mb-4">
              <Brand compact />
              <button
                onClick={() => setMobileOpen(false)}
                aria-label="Close menu"
                className="p-2 rounded-lg hover:bg-surface-200/60 dark:hover:bg-surface-800"
              >
                <X size={20} />
              </button>
            </div>
            {navItems}
          </aside>
        </div>
      )}

      {/* Main */}
      <div className="lg:ms-64 flex flex-col min-h-screen">
        <header className="sticky top-0 z-20 glass border-b border-surface-200 dark:border-surface-800 px-4 lg:px-8 py-3 flex items-center gap-3">
          <button
            className="lg:hidden p-2 rounded-lg hover:bg-surface-200/60 dark:hover:bg-surface-800"
            onClick={() => setMobileOpen(true)}
            aria-label="Open menu"
          >
            <Menu size={20} />
          </button>
          <h1 className="font-bold text-lg flex-1">{t(lang, NAV.find((n) => n.id === page)?.key || 'dashboard')}</h1>
          <CustomSelect
            value={lang}
            onChange={(v) => setLanguage(v as 'ar' | 'fr')}
            ariaLabel={t(lang, 'language')}
            options={[
              { value: 'ar', label: 'العربية' },
              { value: 'fr', label: 'Français' },
            ]}
            className="text-xs rounded-lg border border-surface-300 dark:border-surface-700 bg-transparent px-2 py-1.5 cursor-pointer flex items-center gap-1.5 shrink-0"
          />
          <button
            onClick={() => setTheme(dark ? 'light' : 'dark')}
            aria-label={t(lang, 'theme')}
            className="p-2 rounded-lg hover:bg-surface-200/60 dark:hover:bg-surface-800 transition-colors"
          >
            {dark ? <Sun size={18} /> : <Moon size={18} />}
          </button>
        </header>
        <main className="flex-1 px-4 lg:px-8 py-6">{children}</main>
      </div>
    </div>
  );
}

function Brand({ compact = false }: { compact?: boolean }) {
  const { data } = useApp();
  return (
    <div className={`flex items-center gap-3 ${compact ? '' : 'p-5 pb-6'}`}>
      <div className="w-9 h-9 rounded-xl bg-surface-900 dark:bg-accent-500/10 border border-accent-500/30 flex items-center justify-center shrink-0">
        <svg viewBox="0 0 24 24" className="w-5 h-5 text-accent-400" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="12" cy="12" r="8" />
          <circle cx="12" cy="12" r="3" fill="currentColor" stroke="none" />
        </svg>
      </div>
      <div className="min-w-0">
        <div className="font-extrabold text-sm tracking-wide text-accent-500">TIU</div>
        {!compact && (
          <div className="text-[10px] text-surface-400 truncate">
            {data.language === 'ar' ? 'وحدة الاستعلامات التكتيكية' : 'Renseignement Tactique'}
          </div>
        )}
      </div>
    </div>
  );
}
