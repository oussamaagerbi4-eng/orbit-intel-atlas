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
  /** True while the latest write of either store is not confirmed in IndexedDB. */
  saveFailed: boolean;
  /** Re-persists the latest in-memory snapshots through the same queues. */
  retrySave: () => Promise<boolean>;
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

/** Like useApp but returns null outside a provider (bare renders/tests). */
export function useAppOptional(): AppContextValue | null {
  return useContext(AppContext);
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [data, setData] = useState<AppData | null>(null);
  const [files, setFilesState] = useState<StoredFile[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [dataSaveFailed, setDataSaveFailed] = useState(false);
  const [filesSaveFailed, setFilesSaveFailed] = useState(false);

  // The refs hold the authoritative in-memory snapshot. They are updated
  // synchronously so consecutive mutate() calls build on each other instead of
  // racing against React's deferred state updates.
  const dataRef = useRef<AppData | null>(null);
  const filesRef = useRef<StoredFile[]>([]);

  // Writes are appended to a queue so two rapid updates cannot interleave and
  // overwrite each other in IndexedDB.
  const dataWriteQueue = useRef<Promise<void>>(Promise.resolve());
  const filesWriteQueue = useRef<Promise<void>>(Promise.resolve());

  // Per-store write sequences: a success clears that store's failure flag
  // only when it belongs to the newest write; any failure raises its flag.
  const dataSeqRef = useRef(0);
  const filesSeqRef = useRef(0);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((current) => (current === msg ? null : current)), 2600);
  }, []);

  const notifySaveFailure = useCallback(() => {
    const lang = dataRef.current?.language ?? 'ar';
    showToast(t(lang, 'saveFailed'));
  }, [showToast]);

  const persistData = useCallback(
    (snapshot: AppData, seq: number): Promise<boolean> => {
      const write = dataWriteQueue.current.then(async () => {
        try {
          await saveAppData(snapshot);
          if (seq === dataSeqRef.current) setDataSaveFailed(false);
          return true;
        } catch {
          setDataSaveFailed(true);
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
    (snapshot: StoredFile[], seq: number): Promise<boolean> => {
      const write = filesWriteQueue.current.then(async () => {
        try {
          await saveStoredFiles(snapshot);
          if (seq === filesSeqRef.current) setFilesSaveFailed(false);
          return true;
        } catch {
          setFilesSaveFailed(true);
          notifySaveFailure();
          return false;
        }
      });
      filesWriteQueue.current = write.then(() => undefined);
      return write;
    },
    [notifySaveFailure]
  );

  // Retries persist the LATEST in-memory snapshots through the same serial
  // queues, so a retry can never overwrite newer changes: any mutation made
  // after the retry queued writes behind it with a newer sequence.
  const retrySave = useCallback(async (): Promise<boolean> => {
    const d = dataRef.current;
    const f = filesRef.current;
    const [dataOk, filesOk] = await Promise.all([
      d ? persistData(d, dataSeqRef.current) : Promise.resolve(true),
      persistFiles(f, filesSeqRef.current),
    ]);
    return dataOk && filesOk;
  }, [persistData, persistFiles]);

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
      // Best-effort persistent-storage request (never blocks startup): only
      // when the browser exposes the API and storage is not already
      // persistent. Unsupported/rejected APIs simply keep today's behavior.
      try {
        const storage =
          typeof navigator !== 'undefined' ? (navigator.storage as StorageManager | undefined) : undefined;
        if (storage && typeof storage.persisted === 'function' && typeof storage.persist === 'function') {
          void (async () => {
            try {
              if (!(await storage.persisted())) await storage.persist();
            } catch {
              /* best effort */
            }
          })();
        }
      } catch {
        /* best effort */
      }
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
      const seq = ++dataSeqRef.current;
      return persistData(next, seq);
    },
    [persistData]
  );

  const setFiles = useCallback(
    (fn: (f: StoredFile[]) => StoredFile[]): Promise<boolean> => {
      const next = fn(filesRef.current);
      filesRef.current = next;
      setFilesState(next);
      const seq = ++filesSeqRef.current;
      return persistFiles(next, seq);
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
      saveFailed: dataSaveFailed || filesSaveFailed,
      retrySave,
    }),
    [
      ready,
      data,
      files,
      setTheme,
      setLanguage,
      mutate,
      setFiles,
      logActivity,
      toast,
      showToast,
      dataSaveFailed,
      filesSaveFailed,
      retrySave,
    ]
  );

  const lang = data?.language ?? 'ar';
  return (
    <AppContext.Provider value={value}>
      {children}
      {(dataSaveFailed || filesSaveFailed) && (
        <div
          data-testid="save-error-banner"
          role="alert"
          className="fixed bottom-20 inset-x-3 sm:inset-x-auto sm:right-3 sm:max-w-sm z-[70] glass rounded-2xl px-3 py-2.5 flex items-center justify-between gap-3 text-xs text-red-400"
        >
          <span>{t(lang, 'saveFailed')}</span>
          <button
            type="button"
            data-testid="save-retry"
            onClick={() => void retrySave()}
            className="px-3 py-1.5 rounded-lg bg-accent-500/15 text-accent-500 font-semibold shrink-0"
          >
            {t(lang, 'retry')}
          </button>
        </div>
      )}
    </AppContext.Provider>
  );
}

export function useNewId(): (prefix: string) => string {
  return uid;
}
