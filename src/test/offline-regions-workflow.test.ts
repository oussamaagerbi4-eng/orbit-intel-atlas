import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const yaml = readFileSync(
  resolve(process.cwd(), ".github/workflows/build-region-pmtiles.yml"),
  "utf8",
);

describe("build-region-pmtiles workflow", () => {
  it("is a manual workflow with the required inputs", () => {
    expect(yaml).toContain("workflow_dispatch:");
    for (const input of ["name", "west", "south", "east", "north", "minzoom", "maxzoom"]) {
      expect(yaml).toContain(`${input}:`);
    }
  });

  it("cuts the region from the Protomaps planet build with pmtiles extract", () => {
    expect(yaml).toContain("build-metadata.protomaps.dev/builds.json");
    expect(yaml).toContain("https://build.protomaps.com/${PLANET_KEY}");
    expect(yaml).toContain('PMTILES_BIN" extract');
    expect(yaml).toContain('--bbox="${WEST},${SOUTH},${EAST},${NORTH}"');
    expect(yaml).toContain('--minzoom="${MINZOOM}"');
    expect(yaml).toContain('--maxzoom="${MAXZOOM}"');
    expect(yaml).toContain("github.com/protomaps/go-pmtiles@");
  });

  it("publishes region-<name>.pmtiles as an artifact and verifies zooms", () => {
    expect(yaml).toContain("name: region-${{ inputs.name }}");
    expect(yaml).toContain("path: region-${{ inputs.name }}.pmtiles");
    expect(yaml).toContain("if-no-files-found: error");
    expect(yaml).toContain('PMTILES_BIN" verify');
    expect(yaml).toContain('h["minzoom"]');
    expect(yaml).toContain('h["maxzoom"]');
  });
});
