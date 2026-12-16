import { createFileRoute } from "@tanstack/react-router";
import { FileCenterPage } from "@/screens/FileCenterScreen";

export const Route = createFileRoute("/files")({
  head: () => ({
    meta: [
      { title: "مركز الملفات — TIU" },
      {
        name: "description",
        content: "مركز موحّد لعرض ملفات TIU وتصنيفها وتنظيمها محلياً على الجهاز.",
      },
      { property: "og:title", content: "مركز الملفات — TIU" },
      {
        property: "og:description",
        content: "مركز موحّد لعرض ملفات TIU وتصنيفها وتنظيمها محلياً على الجهاز.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: FileCenterPage,
});
