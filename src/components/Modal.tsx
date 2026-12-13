import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { t } from '@/lib/i18n';
import { usePopupBackClose } from './usePopupBackClose';

export function Modal({
  open,
  onClose,
  title,
  children,
  width = 'max-w-lg',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  width?: string;
}) {
  const { data } = useApp();
  const lang = data.language;
  const panelRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [closing, setClosing] = useState(false);

  // Stay mounted briefly after `open` flips false so the fade-up animation
  // can play in reverse (smooth close; disabled under reduced-motion).
  useEffect(() => {
    let id: number | undefined;
    if (open) {
      setVisible(true);
      setClosing(false);
    } else if (visible) {
      setClosing(true);
      id = window.setTimeout(() => {
        setVisible(false);
        setClosing(false);
      }, 300);
    }
    return () => {
      if (id !== undefined) window.clearTimeout(id);
    };
  }, [open, visible]);

  usePopupBackClose(open, onClose);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!visible) return null;
  // Portal to <body>: ancestors with backdrop-filter (e.g. glass headers)
  // would otherwise become the containing block for `fixed` and clip the
  // dialog. dir/lang/theme live on <html>, so they still apply.
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`glass rounded-2xl w-full ${width} max-h-[88vh] overflow-y-auto scrollbar-thin animate-fade-up ${
          closing ? '[animation-direction:reverse]' : ''
        }`}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-surface-200/60 dark:border-surface-800/60 sticky top-0 glass rounded-t-2xl">
          <h2 className="font-semibold text-base">{title}</h2>
          <button
            onClick={onClose}
            aria-label={t(lang, 'close')}
            className="p-1.5 rounded-lg hover:bg-surface-200/60 dark:hover:bg-surface-800/60 transition-colors"
          >
            <X size={18} />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
