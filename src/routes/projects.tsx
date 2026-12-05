import { createFileRoute } from "@tanstack/react-router";
import { ProjectsPage } from "@/screens/ProjectsScreen";

export const Route = createFileRoute("/projects")({
  head: () => ({
    meta: [
      { title: "المشاريع — TIU" },
      { name: "description", content: "متابعة المشاريع والمهام والمرفقات داخل TIU." },
      { property: "og:title", content: "المشاريع — TIU" },
      { property: "og:description", content: "متابعة المشاريع والمهام والمرفقات داخل TIU." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ProjectsPage,
});
