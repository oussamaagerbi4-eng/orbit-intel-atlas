import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { Modal } from './Modal';
import { useApp } from '@/context/AppContext';
import { t } from '@/lib/i18n';

export function ConfirmDialog({
  open,
  title,
  message,
  onConfirm,
  onCancel,
  danger = true,
  confirmLabel,
}: {
  open: boolean;
  title: string;
  message: string;
  onConfirm: () => void;
  onCancel: () => void;
  danger?: boolean;
  confirmLabel?: string;
}) {
  const { data } = useApp();
  const lang = data.language;
  return (
    <Modal open={open} onClose={onCancel} title={title} width="max-w-sm">
      <div className="flex items-start gap-3">
        {danger && (
          <span className="mt-0.5 text-red-500">
            <AlertTriangle size={20} />
          </span>
        )}
        <p className="text-sm leading-relaxed text-surface-600 dark:text-surface-300">{message}</p>
      </div>
      <div className="flex justify-end gap-2 mt-5">
        <button
          onClick={onCancel}
          className="px-4 py-2 text-sm rounded-lg border border-surface-300 dark:border-surface-700 hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors"
        >
          {t(lang, 'cancel')}
        </button>
        <button
          onClick={onConfirm}
          autoFocus
          className={`px-4 py-2 text-sm rounded-lg text-white transition-colors ${
            danger ? 'bg-red-600 hover:bg-red-700' : 'bg-accent-600 hover:bg-accent-700'
          }`}
        >
          {confirmLabel ?? t(lang, 'confirm')}
        </button>
      </div>
    </Modal>
  );
}
