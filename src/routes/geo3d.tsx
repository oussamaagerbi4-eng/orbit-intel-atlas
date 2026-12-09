import { ClientOnly, createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense } from "react";

// MapLibre needs WebGL and window, so the 3D screen only loads in the browser.
const Geo3DPage = lazy(() =>
  import("@/screens/Geo3DScreen").then((m) => ({ default: m.Geo3DPage })),
);

export const Route = createFileRoute("/geo3d")({
  head: () => ({
    meta: [
      { title: "الخريطة ثلاثية الأبعاد — TIU" },
      {
        name: "description",
        content: "كرة أرضية وتضاريس ثلاثية الأبعاد مع أدوات الرسم والقياس داخل TIU.",
      },
      { property: "og:title", content: "الخريطة ثلاثية الأبعاد — TIU" },
      { property: "og:description", content: "كرة أرضية وتضاريس ثلاثية الأبعاد مع أدوات الرسم والقياس داخل TIU." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Geo3DRoute,
});

function Geo3DRoute() {
  return (
    <ClientOnly fallback={null}>
      <Suspense fallback={null}>
        <Geo3DPage />
      </Suspense>
    </ClientOnly>
  );
}
