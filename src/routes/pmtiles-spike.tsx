import { ClientOnly, createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense } from "react";

// Isolated feasibility spike page (not linked from the app UI).
const PmtilesSpikePage = lazy(() =>
  import("@/screens/PmtilesSpikeScreen").then((m) => ({ default: m.PmtilesSpikePage })),
);

export const Route = createFileRoute("/pmtiles-spike")({
  head: () => ({
    meta: [{ title: "TIU PMTiles Spike" }],
  }),
  component: SpikeRoute,
});

function SpikeRoute() {
  return (
    <ClientOnly fallback={null}>
      <Suspense fallback={null}>
        <PmtilesSpikePage />
      </Suspense>
    </ClientOnly>
  );
}
