import React, { useEffect, useRef, useState } from "react";
import "leaflet/dist/leaflet.css";
import { latLngToTile } from "@/lib/offlineTiles";
import {
  SPIKE_TILE_URL,
  benchPMTiles,
  createBlobPMTiles,
  registerSpikeProtocol,
  type SpikeBenchResult,
} from "@/lib/pmtilesSpike";

/**
 * Isolated PMTiles feasibility spike (not linked from the app UI):
 * loads the synthetic Grand Tunis fixture, times range reads, renders it
 * in MapLibre (custom pmtiles:// protocol) and Leaflet (leafletRasterLayer),
 * samples pixels, and reports everything as JSON (console + DOM) so CI on
 * an Android emulator can assert on it from logcat.
 */

interface SpikeResults {
  ok: boolean;
  header?: { minZoom: number; maxZoom: number; tileType: number };
  bench?: SpikeBenchResult;
  maplibre?: { rendered: boolean; centerPixel: [number, number, number] | null; ms: number };
  leaflet?: { tileImages: number; loaded: number; ms: number };
  memoryMb?: number | null;
  error?: string;
}

const CENTER: [number, number] = [36.8065, 10.1815]; // Tunis

export function PmtilesSpikePage() {
  const [results, setResults] = useState<SpikeResults | null>(null);
  const mlRef = useRef<HTMLDivElement>(null);
  const leafRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const out: SpikeResults = { ok: false };
      try {
        const [{ PMTiles }, L, maplibregl] = await Promise.all([
          import("pmtiles"),
          import("leaflet"),
          import("maplibre-gl"),
        ]);
        void PMTiles;
        const res = await fetch("/tunis-spike.pmtiles");
        if (!res.ok) throw new Error(`fixture fetch ${res.status}`);
        const blob = await res.blob();
        const pmtiles = createBlobPMTiles(blob);
        const header = await pmtiles.getHeader();
        out.header = {
          minZoom: header.minZoom,
          maxZoom: header.maxZoom,
          tileType: header.tileType,
        };

        const benchTiles = [10, 11, 12, 13, 14].map((z) => {
          const t = latLngToTile(CENTER[0], CENTER[1], z);
          return { z, x: t.x, y: t.y };
        });
        out.bench = await benchPMTiles(pmtiles, benchTiles);

        // --- MapLibre via pmtiles:// protocol ---
        const tMl = performance.now();
        const removeProtocol = registerSpikeProtocol(maplibregl, pmtiles);
        const mlMap = new maplibregl.Map({
          container: mlRef.current!,
          style: {
            version: 8,
            sources: {
              spike: { type: "raster", tiles: [SPIKE_TILE_URL], tileSize: 256 },
            },
            layers: [
              { id: "bg", type: "background", paint: { "background-color": "#0f172a" } },
              { id: "spike", type: "raster", source: "spike" },
            ],
          },
          center: [CENTER[1], CENTER[0]],
          zoom: 12,
          attributionControl: { compact: true },
          canvasContextAttributes: { preserveDrawingBuffer: true },
        });
        await Promise.race([
          new Promise((r) => mlMap.once("idle", r)),
          new Promise((r) => setTimeout(r, 15000)),
        ]);
        let centerPixel: [number, number, number] | null = null;
        try {
          const srcCanvas = mlMap.getCanvas();
          const probe = document.createElement("canvas");
          probe.width = srcCanvas.width;
          probe.height = srcCanvas.height;
          const pctx = probe.getContext("2d");
          if (pctx) {
            pctx.drawImage(srcCanvas, 0, 0);
            const px = pctx.getImageData(
              Math.floor(srcCanvas.width / 2),
              Math.floor(srcCanvas.height / 2),
              1,
              1,
            ).data;
            centerPixel = [px[0] ?? 0, px[1] ?? 0, px[2] ?? 0];
          }
        } catch {
          centerPixel = null;
        }
        out.maplibre = {
          rendered: centerPixel !== null && centerPixel.some((v) => v !== 0),
          centerPixel,
          ms: Math.round(performance.now() - tMl),
        };
        mlMap.remove();
        removeProtocol();

        // --- Leaflet via leafletRasterLayer ---
        const tLeaf = performance.now();
        const leaflet = await import("pmtiles").then((m) => m.leafletRasterLayer);
        const lmap = L.map(leafRef.current!).setView(CENTER, 12);
        const layer = leaflet(pmtiles, { attribution: "Spike fixture (synthetic)" });
        await new Promise<void>((resolve) => {
          let done = false;
          const finish = () => {
            if (!done) {
              done = true;
              resolve();
            }
          };
          layer.on("load", finish);
          setTimeout(finish, 10000);
          layer.addTo(lmap);
        });
        const imgs = Array.from(leafRef.current?.querySelectorAll<HTMLImageElement>("img") ?? []);
        out.leaflet = {
          tileImages: imgs.length,
          loaded: imgs.filter((i) => i.complete && i.naturalWidth > 0).length,
          ms: Math.round(performance.now() - tLeaf),
        };
        lmap.remove();

        const mem = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
        out.memoryMb = mem ? Math.round(mem.usedJSHeapSize / 1048576) : null;
        out.ok = Boolean(out.maplibre?.rendered && out.leaflet && out.leaflet.loaded > 0);
      } catch (err) {
        out.error = err instanceof Error ? err.message : String(err);
      }
      if (cancelled) return;
      console.log(`SPIKE_RESULT ${JSON.stringify(out)}`);
      document.title = out.ok ? "SPIKE_OK" : "SPIKE_FAIL";
      setResults(out);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div dir="ltr" style={{ padding: 16, fontFamily: "monospace" }}>
      <h1>TIU PMTiles spike</h1>
      <div ref={mlRef} style={{ width: 512, height: 384, background: "#0f172a" }} />
      <div
        ref={leafRef}
        style={{ width: 512, height: 384, marginTop: 16, background: "#0f172a" }}
      />
      <pre data-testid="spike-results">
        {results ? JSON.stringify(results, null, 2) : "running…"}
      </pre>
    </div>
  );
}
