import { createFileRoute } from "@tanstack/react-router";
import { DashboardPage } from "@/screens/DashboardScreen";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "الرئيسية — TIU" },
      { name: "description", content: "TIU — وحدة الاستعلامات التكتيكية: لوحة القيادة وإدارة المكتب." },
      { property: "og:title", content: "الرئيسية — TIU" },
      { property: "og:description", content: "TIU — وحدة الاستعلامات التكتيكية: لوحة القيادة وإدارة المكتب." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: DashboardPage,
});
