import { FileText } from 'lucide-react';
import { FileBrowser } from '@/components/FileBrowser';

export function ReportsPage() {
  return (
    <FileBrowser
      module="report"
      accept=".doc,.docx,.pdf,.txt"
      emptyKey="emptyReports"
      icon={<FileText size={28} />}
      allowArchive
    />
  );
}
