import React, { useEffect, useState } from 'react';
import { Modal } from './Modal';
import { Download, AlertCircle } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { t } from '@/lib/i18n';
import { retrieveFileBlob, downloadStoredFile, mimeFor, type StoredFile } from '@/lib/fileService';

export function PreviewModal({ file, onClose }: { file: StoredFile | null; onClose: () => void }) {
  const { data } = useApp();
  const lang = data.language;
  const [url, setUrl] = useState<string | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setUrl(null);
    setText(null);
    setFailed(false);
    if (!file) return;
    let objectUrl: string | null = null;
    (async () => {
      const stored = await retrieveFileBlob(file.id);
      if (!stored) {
        setFailed(true);
        return;
      }
      // Files restored by older backups lost their type; recover it from the file's name.
      const known = stored.type && stored.type !== 'application/octet-stream';
      const blob = known ? stored : new Blob([stored], { type: mimeFor(file.name) });
      const ext = file.name.split('.').pop()?.toLowerCase() || '';
      if (blob.type === 'application/pdf' || ext === 'pdf') {
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      } else if (blob.type.startsWith('image/')) {
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      } else if (blob.type.startsWith('text/') || ['txt', 'csv', 'md', 'json'].includes(ext)) {
        const content = await blob.text();
        setText(content.slice(0, 20000));
      } else {
        setFailed(true);
      }
    })();
    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [file]);

  if (!file) return null;
  return (
    <Modal open={!!file} onClose={onClose} title={file.name} width="max-w-4xl">
      <div className="space-y-4">
        {url && (
          <div className="rounded-xl overflow-hidden border border-surface-200 dark:border-surface-800">
            {file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf') ? (
              <iframe src={url} title={file.name} className="w-full h-[60vh]" />
            ) : (
              <img src={url} alt={file.name} className="max-h-[60vh] w-auto mx-auto" />
            )}
          </div>
        )}
        {text !== null && (
          <pre className="whitespace-pre-wrap text-sm bg-surface-100 dark:bg-surface-900 rounded-xl p-4 max-h-[60vh] overflow-auto scrollbar-thin leading-relaxed">
            {text}
          </pre>
        )}
        {failed && (
          <div className="flex items-start gap-2 text-sm text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 rounded-xl p-4">
            <AlertCircle size={18} className="shrink-0 mt-0.5" />
            <span>{t(lang, 'noPreview')}</span>
          </div>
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
