import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";

// The Android plugin is Java and cannot execute under Vitest, so its
// security policy is pinned by inspecting the source: the temp-export
// decision must stay allowlist-based with the same semantics as the
// Electron exporter (electron/externalOpen.cjs, covered behaviorally in
// electron-external-open.test.ts).
const javaPath = path.join(
  process.cwd(),
  "android/app/src/main/java/com/tiu/intel/ExternalOpenPlugin.java",
);
const java = fs.readFileSync(javaPath, "utf8");
const electronMain = fs.readFileSync(path.join(process.cwd(), "electron/main.cjs"), "utf8");

function extensionSet(name: string): string[] {
  const match = new RegExp(`${name} = new [\\s\\S]*?Arrays\\.asList\\(([\\s\\S]*?)\\)`).exec(java);
  if (!match?.[1]) throw new Error(`${name} not found in ExternalOpenPlugin.java`);
  return [...match[1].matchAll(/"([a-z0-9]+)"/g)].flatMap((m) => (m[1] ? [m[1]] : []));
}

const EXPECTED_ALLOWED = [
  "pdf",
  "doc",
  "docx",
  "rtf",
  "odt",
  "xls",
  "xlsx",
  "csv",
  "ppt",
  "pptx",
  "txt",
  "md",
  "jpg",
  "jpeg",
  "png",
  "gif",
  "webp",
  "kml",
  "kmz",
];

describe("Android ExternalOpenPlugin policy (source-pinned)", () => {
  it("allows exactly the safe extension allowlist", () => {
    expect(extensionSet("ALLOWED_EXTENSIONS").sort()).toEqual([...EXPECTED_ALLOWED].sort());
  });

  it("explicitly blocks macro-enabled Office formats, HTML and SVG", () => {
    expect(extensionSet("BLOCKED_EXTENSIONS").sort()).toEqual(
      ["docm", "htm", "html", "pptm", "svg", "xlsm"].sort(),
    );
    // The gate rejects names that are blocked OR not allowlisted, and
    // extensionless names are refused.
    expect(java).toContain("!BLOCKED_EXTENSIONS.contains(ext) && ALLOWED_EXTENSIONS.contains(ext)");
    expect(java).toContain("if (!isAllowedFilename(filename))");
  });

  it("retains temp exports for at most 15 minutes, cleaned at startup and on schedule", () => {
    expect(java).toContain("STALE_EXPORT_MS = 15L * 60L * 1000L");
    expect(java).not.toContain("24L * 60L * 60L");
    // Next-app-startup cleanup via the Capacitor plugin load() hook...
    expect(java).toContain("public void load()");
    expect(java).toContain("cleanupExpiredExports();");
    // ...and scheduled cleanup while the app runs. Neither deletes a copy
    // immediately after opening (the cutoff is mtime-based).
    expect(java).toContain("cleanupHandler.postDelayed(scheduledCleanup, STALE_EXPORT_MS)");
    expect(java).toContain("System.currentTimeMillis() - STALE_EXPORT_MS");
  });

  it("Electron main cleans expired copies at startup and on a schedule", () => {
    expect(electronMain).toContain("cleanupStaleExports");
    expect(electronMain).toContain("cleanupExpiredExports();");
    expect(electronMain).toContain("setInterval(cleanupExpiredExports, STALE_EXPORT_MS)");
  });
});
