import React, { useEffect, useState } from 'react';
import { Modal } from './Modal';
import { Download, AlertCircle, Layers } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { t } from '@/lib/i18n';
import { downloadStoredFile, type StoredFile } from '@/lib/fileService';
import { parsePptx, type ParsedSlides } from '@/lib/pptxParser';

interface SlideData {
  html: string;
  text: string;
}

export function PresentationPreviewModal({ file, onClose }: { file: StoredFile | null; onClose: () => void }) {
  const { data } = useApp();
  const lang = data.language;
  const [slides, setSlides] = useState<SlideData[] | null>(null);
  const [count, setCount] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSlides(null);
    setCount(null);
    setError(null);
    if (!file) return;
    if (!/\.pptx$/i.test(file.name)) {
      setError('legacy');
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const parsed: ParsedSlides = await parsePptx(file.id);
        if (cancelled) return;
        setCount(parsed.count);
        setSlides(parsed.slides.map((s) => JSON.parse(s) as SlideData));
      } catch {
        if (!cancelled) setError('parse');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [file]);

  if (!file) return null;
  return (
    <Modal open={!!file} onClose={onClose} title={file.name} width="max-w-3xl">
      <div className="space-y-4">
        <div className="flex items-center justify-between text-xs text-surface-400">
          <span className="flex items-center gap-1.5">
            <Layers size={14} className="text-accent-500" />
            {count !== null && `${t(lang, 'slideCount')}: ${count}`}
          </span>
          <span>{file.name.toLowerCase().endsWith('.pptx') ? 'PPTX' : 'PPT'}</span>
        </div>

        {error === 'legacy' && (
          <div className="flex items-start gap-2 text-sm text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 rounded-xl p-4">
            <AlertCircle size={18} className="shrink-0 mt-0.5" />
            <span>
              {lang === 'ar'
                ? 'صيغة PPT القديمة لا تدعم عرض الشرائح داخل المتصفح. يمكنك تنزيل الملف الأصلي وفتحه في PowerPoint.'
                : 'Le format PPT hérité ne prend pas en charge l’affichage des diapositives dans le navigateur. Téléchargez le fichier original pour l’ouvrir dans PowerPoint.'}
            </span>
          </div>
        )}
        {error === 'parse' && (
          <div className="flex items-start gap-2 text-sm text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 rounded-xl p-4">
            <AlertCircle size={18} className="shrink-0 mt-0.5" />
            <span>{t(lang, 'noPreview')}</span>
          </div>
        )}

        {slides && slides.length > 0 && (
          <div className="grid sm:grid-cols-2 gap-3 max-h-[55vh] overflow-y-auto scrollbar-thin">
            {slides.map((s, i) => (
              <div key={i} className="rounded-xl border border-surface-200 dark:border-surface-800 overflow-hidden bg-white dark:bg-surface-900">
                <div className="aspect-video flex items-center justify-center bg-surface-100 dark:bg-surface-950 p-2">
                  {s.html ? (
                    <div className="w-full h-full flex items-center justify-center" dangerouslySetInnerHTML={{ __html: s.html }} />
                  ) : (
                    <span className="text-accent-500 font-extrabold text-2xl opacity-40">{i + 1}</span>
                  )}
                </div>
                <div className="px-3 py-2 text-[11px] text-surface-500 dark:text-surface-400 truncate" dir="auto">
                  {i + 1}. {s.text}
                </div>
              </div>
            ))}
          </div>
        )}
        {slides && slides.length === 0 && (
          <p className="text-sm text-surface-400 text-center py-6">{t(lang, 'noPreview')}</p>
        )}

        <div className="flex justify-end">
          <button
            onClick={() => void downloadStoredFile(file.id)}
            className="flex items-center gap-2 px-4 py-2 text-sm rounded-lg bg-accent-600 hover:bg-accent-700 text-white transition-colors"
          >
            <Download size={16} />
            {t(lang, 'downloadOriginal')}
          </button>
        </div>
      </div>
    </Modal>
  );
}
