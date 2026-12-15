// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// Never set ssr.external or resolve.external: the Worker has no runtime module resolution, so
// the build fails. Never add compression (compressPublicAssets, vite-plugin-compression):
// hosting already compresses at the edge.
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { VitePWA } from "vite-plugin-pwa";

// Capacitor (Android APK) builds are a fully static SPA bundle; the web
// build keeps the default SSR output untouched.
const isCapacitorBuild = process.env["CAPACITOR_BUILD"] === "1";

export default defineConfig({
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
    ...(isCapacitorBuild
      ? {
          spa: {
            enabled: true,
            maskPath: "/",
            prerender: {
              enabled: false,
              outputPath: "/index.html",
              crawlLinks: false,
              retryCount: 0,
              retryDelay: 0,
            },
          },
        }
      : {}),
  },
  vite: {
    plugins: [
      // Offline support for the published app. Registration lives only in src/lib/register-sw.ts.
      VitePWA({
        registerType: "autoUpdate",
        injectRegister: null,
        devOptions: { enabled: false },
        filename: "sw.js",
        outDir: "dist/client",
        manifest: false,
        workbox: {
          navigateFallback: null,
          skipWaiting: true,
          clientsClaim: true,
          // "html" precaches the per-route documents the Lovable build
          // prerenders (<route>/index.html); when a build produces none, the
          // runtime navigation cache below (refreshed by register-sw.ts)
          // supplies the SSR documents instead. No static SPA index is assumed.
          globPatterns: ["**/*.{js,css,html,svg,webmanifest,woff2}"],
          runtimeCaching: [
            {
              urlPattern: ({ request, url }) =>
                request.mode === "navigate" && !url.pathname.startsWith("/~oauth"),
              handler: "NetworkFirst",
              options: {
                // Must match OFFLINE_PAGES_CACHE in src/lib/register-sw.ts,
                // which seeds/refreshes these SSR documents for offline launch.
                cacheName: "tiu-pages",
                networkTimeoutSeconds: 5,
              },
            },
            {
              urlPattern: ({ url, sameOrigin }) =>
                sameOrigin && url.pathname.startsWith("/assets/"),
              handler: "CacheFirst",
              options: { cacheName: "tiu-assets" },
            },
            {
              // Bundled basemap glyphs/sprites (offline region labels):
              // fetched once from the app origin, then served from cache.
              urlPattern: ({ url, sameOrigin }) =>
                sameOrigin &&
                (url.pathname.startsWith("/fonts/glyphs/") || url.pathname.startsWith("/sprites/")),
              handler: "CacheFirst",
              options: {
                cacheName: "tiu-basemap-assets",
                expiration: { maxEntries: 300, maxAgeSeconds: 60 * 60 * 24 * 365 },
              },
            },
            {
              // Map tiles already viewed stay available without internet.
              urlPattern: ({ url }) => url.hostname.endsWith("tile.openstreetmap.org"),
              handler: "CacheFirst",
              options: {
                cacheName: "tiu-map-tiles",
                expiration: { maxEntries: 3000 },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
          ],
        },
      }),
    ],
  },
});
