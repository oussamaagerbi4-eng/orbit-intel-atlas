import { ClientOnly, createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense } from "react";

// Weather data (network fetch, cache, moon math) is browser-only; the
// screen loads client-side like Geo3D.
const WeatherPage = lazy(() =>
  import("@/screens/WeatherScreen").then((m) => ({ default: m.WeatherPage })),
);

export const Route = createFileRoute("/weather")({
  head: () => ({
    meta: [
      { title: "حالة الطقس بالولايات — TIU" },
      {
        name: "description",
        content:
          "طقس الولايات التونسية الأربع والعشرين: حرارة ورياح وأمطار ورؤية، وحالة القمر، دون اتصال.",
      },
      { property: "og:title", content: "حالة الطقس بالولايات — TIU" },
      {
        property: "og:description",
        content:
          "طقس الولايات التونسية الأربع والعشرين: حرارة ورياح وأمطار ورؤية، وحالة القمر، دون اتصال.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: WeatherRoute,
});

function WeatherRoute() {
  return (
    <ClientOnly fallback={null}>
      <Suspense fallback={null}>
        <WeatherPage />
      </Suspense>
    </ClientOnly>
  );
}
