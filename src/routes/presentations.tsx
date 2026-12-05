import { createFileRoute } from "@tanstack/react-router";
import { PresentationsPage } from "@/screens/PresentationsScreen";

export const Route = createFileRoute("/presentations")({
  head: () => ({
    meta: [
      { title: "العروض التقديمية — TIU" },
      { name: "description", content: "استيراد العروض التقديمية ومعاينتها داخل TIU." },
      { property: "og:title", content: "العروض التقديمية — TIU" },
      { property: "og:description", content: "استيراد العروض التقديمية ومعاينتها داخل TIU." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PresentationsPage,
});
