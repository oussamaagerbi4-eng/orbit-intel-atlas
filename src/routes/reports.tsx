import { createFileRoute } from "@tanstack/react-router";
import { ReportsPage } from "@/screens/ReportsScreen";

export const Route = createFileRoute("/reports")({
  head: () => ({
    meta: [
      { title: "التقارير — TIU" },
      { name: "description", content: "حفظ التقارير وأرشفتها داخل TIU." },
      { property: "og:title", content: "التقارير — TIU" },
      { property: "og:description", content: "حفظ التقارير وأرشفتها داخل TIU." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ReportsPage,
});
