import { createFileRoute } from '@tanstack/react-router';
import { HistoryPage } from '@/screens/HistoryScreen';

export const Route = createFileRoute('/history')({
  head: () => ({ meta: [
    { title: 'سجل التعديلات — TIU' },
    { name: 'description', content: 'سجل تعديلات TIU المحفوظة وتواريخها والوحدات والملفات المتأثرة بها.' },
    { property: 'og:title', content: 'سجل التعديلات — TIU' },
    { property: 'og:description', content: 'سجل تعديلات TIU المحفوظة وتواريخها والوحدات والملفات المتأثرة بها.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary' },
  ] }),
  component: HistoryPage,
});