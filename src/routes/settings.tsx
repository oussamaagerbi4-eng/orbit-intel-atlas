import { createFileRoute } from "@tanstack/react-router";
import { SettingsPage } from "@/screens/SettingsScreen";

export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title: "الإعدادات — TIU" },
      { name: "description", content: "النسخ الاحتياطي والاستعادة وإدارة التخزين في TIU." },
      { property: "og:title", content: "الإعدادات — TIU" },
      { property: "og:description", content: "النسخ الاحتياطي والاستعادة وإدارة التخزين في TIU." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SettingsPage,
});
