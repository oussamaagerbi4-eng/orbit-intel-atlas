import { FolderOpen } from 'lucide-react';
import { FileBrowser } from '@/components/FileBrowser';

export function WorkspacePage() {
  return (
    <FileBrowser
      module="workspace"
      accept=".doc,.docx,.ppt,.pptx,.pdf,.xls,.xlsx,.txt,.csv,.md,.png,.jpg,.jpeg,.webp,.zip"
      emptyKey="emptyWorkspace"
      icon={<FolderOpen size={28} />}
    />
  );
}
