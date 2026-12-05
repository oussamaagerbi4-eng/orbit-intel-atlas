import React from 'react';
import {
  FileText,
  Presentation,
  FileSpreadsheet,
  File,
  FileArchive,
  Image as ImageIcon,
} from 'lucide-react';

export function FileTypeIcon({ name, size = 20, className = '' }: { name: string; size?: number; className?: string }) {
  const ext = name.split('.').pop()?.toLowerCase() || '';
  const cls = `text-accent-500 ${className}`;
  if (['doc', 'docx', 'txt'].includes(ext)) return <FileText size={size} className={cls} />;
  if (['ppt', 'pptx'].includes(ext)) return <Presentation size={size} className={cls} />;
  if (['xls', 'xlsx', 'csv'].includes(ext)) return <FileSpreadsheet size={size} className={cls} />;
  if (['png', 'jpg', 'jpeg', 'webp', 'svg', 'gif'].includes(ext)) return <ImageIcon size={size} className={cls} />;
  if (['zip', 'rar', '7z'].includes(ext)) return <FileArchive size={size} className={cls} />;
  return <File size={size} className={cls} />;
}

export function pdfLike(name: string): boolean {
  return name.toLowerCase().endsWith('.pdf');
}
