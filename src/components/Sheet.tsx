import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useAppOptional } from "@/context/AppContext";
import { t, type Lang } from "@/lib/i18n";
import { usePopupBackClose } from "./usePopupBackClose";

const CLOSE_ANIMATION_MS = 220;

/**
 * Rounded bottom sheet (centered card on wider screens) replacing native
 * popups: slides up on open and down on close (disabled under
 * prefers-reduced-motion), closes on outside tap, Escape, the close button,
 * and the Android/browser back button.
 */
export function Sheet({
  open,
  onClose,
  title,
  children,
  lang: langProp,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  lang?: Lang;
}) {
  const ctx = useAppOptional();
  const lang = langProp ?? ctx?.data.language ?? "ar";
  const [visible, setVisible] = useState(false);
  const [closing, setClosing] = useState(false);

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
      }, CLOSE_ANIMATION_MS);
    }
    return () => {
      if (id !== undefined) window.clearTimeout(id);
    };
  }, [open, visible]);

  usePopupBackClose(open, onClose);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!visible) return null;
  // Portal to <body>: ancestors with backdrop-filter (e.g. the glass Shell
  // header) would otherwise become the containing block for `fixed` and clip
  // the sheet. dir/lang/theme live on <html>, so they still apply.
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-black/50 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`glass w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl max-h-[86vh] overflow-y-auto scrollbar-thin animate-sheet-up ${
          closing ? "[animation-direction:reverse]" : ""
        }`}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-surface-200/60 dark:border-surface-800/60 sticky top-0 glass rounded-t-3xl sm:rounded-t-3xl z-10">
          <h2 className="font-semibold text-base truncate">{title}</h2>
          <button
            onClick={onClose}
            aria-label={t(lang, "close")}
            className="p-1.5 rounded-lg hover:bg-surface-200/60 dark:hover:bg-surface-800/60 transition-colors shrink-0"
          >
            <X size={18} />
          </button>
        </div>
        <div className="p-4 sm:p-5">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
