import { createFileRoute } from "@tanstack/react-router";
import { WorkspacePage } from "@/screens/WorkspaceScreen";

export const Route = createFileRoute("/workspace")({
  head: () => ({
    meta: [
      { title: "مساحة العمل — TIU" },
      { name: "description", content: "مساحة العمل لحفظ الوثائق وتنظيمها محلياً على الجهاز." },
      { property: "og:title", content: "مساحة العمل — TIU" },
      { property: "og:description", content: "مساحة العمل لحفظ الوثائق وتنظيمها محلياً على الجهاز." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: WorkspacePage,
});
