import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { DEFAULT_GEO_SETTINGS, loadAppData, saveAppData, uid, type AppData, type ActivityEntry } from '@/lib/dataStore';
import { listStoredFiles, saveStoredFiles, type StoredFile } from '@/lib/fileService';

interface AppContextValue {
  ready: boolean;
  data: AppData;
  files: StoredFile[];
  setTheme: (t: 'dark' | 'light') => void;
  setLanguage: (l: 'ar' | 'fr') => void;
  mutate: (fn: (d: AppData) => AppData) => Promise<void>;
  setFiles: (fn: (f: StoredFile[]) => StoredFile[]) => Promise<void>;
  logActivity: (kind: ActivityEntry['kind'], title: string, detail: string) => Promise<void>;
  toast: string | null;
  showToast: (msg: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [data, setData] = useState<AppData | null>(null);
  const [files, setFilesState] = useState<StoredFile[]>([]);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [d, f] = await Promise.all([loadAppData(), listStoredFiles()]);
      if (cancelled) return;
      setData(d);
      setFilesState(f);
      document.documentElement.classList.toggle('dark', d.theme === 'dark');
      document.documentElement.lang = d.language;
      document.documentElement.dir = d.language === 'ar' ? 'rtl' : 'ltr';
      setReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const mutate = useCallback(
    async (fn: (d: AppData) => AppData) => {
      setData((prev) => {
        if (!prev) return prev;
        const next = fn(prev);
        void saveAppData(next);
        return next;
      });
      await new Promise((r) => setTimeout(r, 0));
    },
    []
  );

  const setFiles = useCallback(async (fn: (f: StoredFile[]) => StoredFile[]) => {
    setFilesState((prev) => {
      const next = fn(prev);
      void saveStoredFiles(next);
      return next;
    });
    await new Promise((r) => setTimeout(r, 0));
  }, []);

  const setTheme = useCallback(
    (t: 'dark' | 'light') => {
      document.documentElement.classList.toggle('dark', t === 'dark');
      void mutate((d) => ({ ...d, theme: t }));
    },
    [mutate]
  );

  const setLanguage = useCallback(
    (l: 'ar' | 'fr') => {
      document.documentElement.lang = l;
      document.documentElement.dir = l === 'ar' ? 'rtl' : 'ltr';
      void mutate((d) => ({ ...d, language: l }));
    },
    [mutate]
  );

  const logActivity = useCallback(
    async (kind: ActivityEntry['kind'], title: string, detail: string) => {
      await mutate((d) => ({
        ...d,
        activity: [{ id: uid('act'), kind, title, detail, at: Date.now() }, ...d.activity].slice(0, 100),
      }));
    },
    [mutate]
  );

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2600);
  }, []);

  const value = useMemo<AppContextValue>(
    () => ({
      ready,
      data: data || {
        folders: [],
        activity: [],
        projects: [],
        bookmarks: [],
        routes: [],
        polygons: [],
        circles: [],
        geoFolders: [],
        customMaps: [],
        geoSettings: DEFAULT_GEO_SETTINGS,
        language: 'ar',
        theme: 'dark',
      },
      files,
      setTheme,
      setLanguage,
      mutate,
      setFiles,
      logActivity,
      toast,
      showToast,
    }),
    [ready, data, files, setTheme, setLanguage, mutate, setFiles, logActivity, toast, showToast]
  );

  return React.createElement(AppContext.Provider, { value }, children);
}

export function useNewId(): (prefix: string) => string {
  return uid;
}
