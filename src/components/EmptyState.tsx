import React from 'react';
import { Inbox } from 'lucide-react';

export function EmptyState({ title, message, icon }: { title: string; message: string; icon?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 px-4 text-center animate-fade-up">
      <div className="w-16 h-16 rounded-2xl glass flex items-center justify-center text-accent-500 mb-4">
        {icon || <Inbox size={28} />}
      </div>
      <h3 className="font-semibold text-base mb-1">{title}</h3>
      <p className="text-sm text-surface-500 dark:text-surface-400 max-w-sm leading-relaxed">{message}</p>
    </div>
  );
}
