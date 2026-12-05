import { ClientOnly, createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense } from "react";

// Leaflet touches window at import time, so the map screen only loads in the browser.
const GeoPage = lazy(() => import("@/screens/GeoScreen").then((m) => ({ default: m.GeoPage })));

export const Route = createFileRoute("/geo")({
  head: () => ({
    meta: [
      { title: "الاستخبارات الجغرافية — TIU" },
      { name: "description", content: "الخرائط والنقاط والمسارات داخل TIU." },
      { property: "og:title", content: "الاستخبارات الجغرافية — TIU" },
      { property: "og:description", content: "الخرائط والنقاط والمسارات داخل TIU." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: GeoRoute,
});

function GeoRoute() {
  return (
    <ClientOnly fallback={null}>
      <Suspense fallback={null}>
        <GeoPage />
      </Suspense>
    </ClientOnly>
  );
}
