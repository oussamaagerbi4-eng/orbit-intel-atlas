import type { CapacitorConfig } from "@capacitor/cli";

/**
 * Android (APK) build of TIU. The web build is unchanged: this config is
 * only used by `npm run build:android` (CAPACITOR_BUILD=1 → static SPA
 * bundle in .output/public) and the GitHub Actions release workflow.
 * appId is permanent — changing it makes Android treat updates as a new
 * app and user data (IndexedDB) would not carry over.
 */
const config: CapacitorConfig = {
  appId: "com.tiu.intel",
  appName: "TIU",
  webDir: ".output/public",
  backgroundColor: "#0f172a",
  server: {
    // https scheme gives the WebView a secure context (IndexedDB, crypto,
    // service APIs) while assets stay bundled/work offline.
    androidScheme: "https",
    // Spike builds only (PMILES emulator harness): CAPACITOR_SPIKE_URL
    // start-page override, e.g. https://localhost/pmtiles-spike.
    ...(process.env["CAPACITOR_SPIKE_URL"]
      ? { url: process.env["CAPACITOR_SPIKE_URL"] }
      : {}),
  },
};

export default config;
