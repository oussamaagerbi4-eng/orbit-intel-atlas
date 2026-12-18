import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const yaml = readFileSync(
  resolve(process.cwd(), ".github/workflows/build-region-pmtiles.yml"),
  "utf8",
);

const satelliteYaml = readFileSync(
  resolve(process.cwd(), ".github/workflows/build-satellite-pmtiles.yml"),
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

describe("build-satellite-pmtiles workflow license rules", () => {
  it("defaults to 2023, rejects 2016/2017, and stores CC BY-NC-SA metadata", () => {
    expect(satelliteYaml).toContain("workflow_dispatch:");
    expect(satelliteYaml).toContain('default: "2023"');
    expect(satelliteYaml).toContain("int(year) < 2018");
    expect(satelliteYaml).toContain('"license": "CC BY-NC-SA 4.0"');
    expect(satelliteYaml).toContain('"year": year');
    expect(satelliteYaml).toContain(
      "EOxCloudless https://cloudless.eox.at by EOX IT Services GmbH (Contains modified Copernicus Sentinel data {year})",
    );
    expect(satelliteYaml).not.toContain("s2maps");
    expect(satelliteYaml).not.toContain("2016 & 2017");
  });

  it("opens SQLite with check_same_thread=False and inserts only under insert_lock", () => {
    // Regression guard for run 50320706145: worker threads insert tiles into
    // a connection created on the main thread; without this the insert
    // throws "SQLite objects created in a thread..." for every tile.
    expect(satelliteYaml).toContain("sqlite3.connect(out, check_same_thread=False)");
    expect(satelliteYaml).toContain("insert_lock = threading.Lock()");
    expect(satelliteYaml).toMatch(/with insert_lock:\s*\n\s*con\.execute\(/);
  });

  it("downloads politely and publishes satellite-<name>.pmtiles with a size report", () => {
    expect(satelliteYaml).toContain("CONCURRENCY = 2");
    expect(satelliteYaml).toContain("DELAY_SECONDS = 0.15");
    expect(satelliteYaml).toContain("path: satellite-*.pmtiles");
    expect(satelliteYaml).toContain("if-no-files-found: error");
  });

  it("verifies raster type from mbtiles format (empty tile_type ok for JPEG) and rejects mvt", () => {
    // Run 50342239569: go-pmtiles reports tile_type='' for JPEG archives.
    expect(satelliteYaml).toContain('fmt not in ("jpeg", "jpg", "png", "webp")');
    expect(satelliteYaml).toContain('tile_type in ("mvt", "1")');
    expect(satelliteYaml).toContain('fmt in ("mvt", "vector")');
    expect(satelliteYaml).not.toContain(
      'str(h["tile_type"]).lower() not in ("jpeg", "png", "webp", "jpg")',
    );
  });

  it("supports governorates mode from exact geoBoundaries ADM1 polygons", () => {
    expect(satelliteYaml).toContain("mode:");
    expect(satelliteYaml).toContain("- governorates");
    expect(satelliteYaml).toContain("governorates:");
    expect(satelliteYaml).toContain('default: "Kasserine,Bizerte"');
    expect(satelliteYaml).toContain("geoBoundaries-TUN-ADM1.geojson");
    expect(satelliteYaml).toContain("tile_intersects_polygon");
    expect(satelliteYaml).toContain("point_in_polygon");
    expect(satelliteYaml).toContain("seg_intersects_rect");
    expect(satelliteYaml).toContain("inputs.mode == 'governorates' && 'governorates'");
    expect(satelliteYaml).not.toContain("satellite-${{ inputs.name }}.pmtiles");
  });
});
