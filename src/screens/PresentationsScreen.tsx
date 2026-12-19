import { Presentation } from 'lucide-react';
import { FileBrowser } from '@/components/FileBrowser';
import { PresentationPreviewModal } from '@/components/PresentationPreviewModal';

export function PresentationsPage() {
  return (
    <FileBrowser
      module="presentation"
      accept=".ppt,.pptx"
      emptyKey="emptyPresentations"
      icon={<Presentation size={28} />}
      showExternalOpen
      renderPreview={(file, onClose) => <PresentationPreviewModal file={file} onClose={onClose} />}
    />
  );
}
