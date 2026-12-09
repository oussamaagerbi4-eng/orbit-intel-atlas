import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { DEFAULT_GEO_SETTINGS, loadAppData, saveAppData, uid, type AppData, type ActivityEntry } from '@/lib/dataStore';
import { listStoredFiles, saveStoredFiles, type StoredFile } from '@/lib/fileService';
import { t } from '@/lib/i18n';

interface AppContextValue {
  ready: boolean;
  data: AppData;
  files: StoredFile[];
  setTheme: (t: 'dark' | 'light') => void;
  setLanguage: (l: 'ar' | 'fr') => void;
  mutate: (fn: (d: AppData) => AppData) => Promise<boolean>;
  setFiles: (fn: (f: StoredFile[]) => StoredFile[]) => Promise<boolean>;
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

  // The refs hold the authoritative in-memory snapshot. They are updated
  // synchronously so consecutive mutate() calls build on each other instead of
  // racing against React's deferred state updates.
  const dataRef = useRef<AppData | null>(null);
  const filesRef = useRef<StoredFile[]>([]);

  // Writes are appended to a queue so two rapid updates cannot interleave and
  // overwrite each other in IndexedDB.
  const dataWriteQueue = useRef<Promise<void>>(Promise.resolve());
  const filesWriteQueue = useRef<Promise<void>>(Promise.resolve());

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((current) => (current === msg ? null : current)), 2600);
  }, []);

  const notifySaveFailure = useCallback(() => {
    const lang = dataRef.current?.language ?? 'ar';
    showToast(t(lang, 'saveFailed'));
  }, [showToast]);

  const persistData = useCallback(
    (snapshot: AppData): Promise<boolean> => {
      const write = dataWriteQueue.current.then(async () => {
        try {
          await saveAppData(snapshot);
          return true;
        } catch {
          notifySaveFailure();
          return false;
        }
      });
      dataWriteQueue.current = write.then(() => undefined);
      return write;
    },
    [notifySaveFailure]
  );

  const persistFiles = useCallback(
    (snapshot: StoredFile[]): Promise<boolean> => {
      const write = filesWriteQueue.current.then(async () => {
        try {
          await saveStoredFiles(snapshot);
          return true;
        } catch {
          notifySaveFailure();
          return false;
        }
      });
      filesWriteQueue.current = write.then(() => undefined);
      return write;
    },
    [notifySaveFailure]
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [d, f] = await Promise.all([loadAppData(), listStoredFiles()]);
      if (cancelled) return;
      dataRef.current = d;
      filesRef.current = f;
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
    (fn: (d: AppData) => AppData): Promise<boolean> => {
      const prev = dataRef.current;
      if (!prev) return Promise.resolve(false);
      const next = fn(prev);
      dataRef.current = next;
      setData(next);
      return persistData(next);
    },
    [persistData]
  );

  const setFiles = useCallback(
    (fn: (f: StoredFile[]) => StoredFile[]): Promise<boolean> => {
      const next = fn(filesRef.current);
      filesRef.current = next;
      setFilesState(next);
      return persistFiles(next);
    },
    [persistFiles]
  );

  const setTheme = useCallback(
    (theme: 'dark' | 'light') => {
      document.documentElement.classList.toggle('dark', theme === 'dark');
      void mutate((d) => ({ ...d, theme }));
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
