import JSZip from "jszip";
import { describe, expect, it } from "vitest";

import {
  findDuplicateKmlImport,
  importKmlOrKmzFile,
  kmlIconForImageName,
  parseKmlText,
  sanitizeKmlDescription,
  MAX_KML_FEATURES,
  MAX_KML_TEXT_CHARS,
} from "@/lib/kml";

// jsdom's Blob may lack text()/arrayBuffer(); polyfill via FileReader for tests.
if (typeof Blob.prototype.text !== "function") {
  Blob.prototype.text = function () {
    return new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result ?? ""));
      r.onerror = () => reject(r.error);
      r.readAsText(this);
    });
  };
}
if (typeof Blob.prototype.arrayBuffer !== "function") {
  Blob.prototype.arrayBuffer = function () {
    return new Promise<ArrayBuffer>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result as ArrayBuffer);
      r.onerror = () => reject(r.error);
      r.readAsArrayBuffer(this);
    });
  };
}

const NS = 'xmlns="http://www.opengis.net/kml/2.2"';

function doc(body: string, headExtra = "") {
  return `<?xml version="1.0" encoding="UTF-8"?><kml ${NS}>${headExtra}<Document><name>Mission Doc</name>${body}</Document></kml>`;
}

describe("KML hierarchy import", () => {
  it("preserves Document/Folder nesting as GeoFolders with names and assignments", () => {
    const xml = doc(`
      <Placemark><name>RootMark</name><Point><coordinates>10,35,0</coordinates></Point></Placemark>
      <Folder>
        <name>Alpha</name>
        <Folder>
          <name>Alpha Inner</name>
          <Placemark><name>Nested</name><Point><coordinates>11,36,0</coordinates></Point></Placemark>
        </Folder>
        <Placemark><name>AlphaMark</name><Point><coordinates>12,37,0</coordinates></Point></Placemark>
      </Folder>
      <Folder>
        <name>Beta</name>
        <Placemark><name>BetaMark</name><LineString><coordinates>10,35,0 11,36,0</coordinates></LineString></Placemark>
      </Folder>`);
    const res = parseKmlText(xml);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.folders.map((f) => f.name)).toEqual(["Mission Doc", "Alpha", "Alpha Inner", "Beta"]);
    const byName = new Map(res.folders.map((f) => [f.name, f]));
    expect(byName.get("Mission Doc")?.parentId).toBeUndefined();
    expect(byName.get("Alpha")?.parentId).toBe(byName.get("Mission Doc")?.id);
    expect(byName.get("Alpha Inner")?.parentId).toBe(byName.get("Alpha")?.id);
    const marker = (n: string) => res.markers.find((m) => m.name === n)!;
    expect(marker("RootMark").folderId).toBe(byName.get("Mission Doc")?.id);
    expect(marker("Nested").folderId).toBe(byName.get("Alpha Inner")?.id);
    expect(marker("AlphaMark").folderId).toBe(byName.get("Alpha")?.id);
    expect(res.routes[0]?.folderId).toBe(byName.get("Beta")?.id);
    expect(res.summary).toEqual({ points: 3, lines: 1, zones: 0, folders: 4 });
  });

  it("imports MultiGeometry placemarks as marker + route in the same folder", () => {
    const xml = doc(`
      <Folder><name>Multi</name>
        <Placemark><name>Combo</name><MultiGeometry>
          <Point><coordinates>10,35,0</coordinates></Point>
          <LineString><coordinates>10,35,0 12,37,0</coordinates></LineString>
        </MultiGeometry></Placemark>
      </Folder>`);
    const res = parseKmlText(xml);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.markers).toHaveLength(1);
    expect(res.routes).toHaveLength(1);
    expect(res.markers[0]?.folderId).toBe(res.routes[0]?.folderId);
  });
});

describe("KML styles, StyleMap, dates and metadata", () => {
  it("resolves StyleMap normal IconStyle color and scale; reads Line/Poly styles", () => {
    const xml = doc(
      `
      <Placemark><name>Styled</name><styleUrl>#map1</styleUrl><Point><coordinates>10,35,0</coordinates></Point></Placemark>
      <Placemark><name>Road</name><styleUrl>#lineStyle</styleUrl><LineString><coordinates>10,35,0 11,36,0</coordinates></LineString></Placemark>
      <Placemark><name>Zone</name><styleUrl>#lineStyle</styleUrl><Polygon><outerBoundaryIs><LinearRing><coordinates>10,35,0 11,35,0 11,36,0 10,35,0</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>`,
      `<StyleMap id="map1">
         <Pair><key>highlight</key><styleUrl>#hlStyle</styleUrl></Pair>
         <Pair><key>normal</key><styleUrl>#normalIcon</styleUrl></Pair>
       </StyleMap>
       <Style id="normalIcon"><IconStyle><color>7f0000ff</color><scale>2</scale></IconStyle></Style>
       <Style id="hlStyle"><IconStyle><color>7f00ff00</color></IconStyle></Style>
       <Style id="lineStyle"><LineStyle><color>ff00ff00</color><width>5</width></LineStyle><PolyStyle><color>7f0000ff</color></PolyStyle></Style>`,
    );
    const res = parseKmlText(xml);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const styled = res.markers.find((m) => m.name === "Styled")!;
    expect(styled.color).toBe("#ff0000");
    expect(styled.iconSize).toBe(56);
    expect(res.routes[0]?.color).toBe("#00ff00");
    expect(res.polygons[0]?.color).toBe("#ff0000");
  });

  it("imports polygon holes as GeoPolygon.holes", () => {
    const xml = doc(`
      <Placemark><name>Donut</name><Polygon>
        <outerBoundaryIs><LinearRing><coordinates>0,0,0 10,0,0 10,10,0 0,10,0 0,0,0</coordinates></LinearRing></outerBoundaryIs>
        <innerBoundaryIs><LinearRing><coordinates>2,2,0 4,2,0 4,4,0 2,4,0 2,2,0</coordinates></LinearRing></innerBoundaryIs>
      </Polygon></Placemark>`);
    const res = parseKmlText(xml);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.polygons).toHaveLength(1);
    expect(res.polygons[0]?.points).toHaveLength(4);
    expect(res.polygons[0]?.holes).toHaveLength(1);
    expect(res.polygons[0]?.holes?.[0]).toHaveLength(4);
  });

  it("sanitizes descriptions (no scripts/remote content) and imports ExtendedData + timestamps", () => {
    const xml = doc(`
      <Placemark>
        <name>Meta</name>
        <description><![CDATA[<p>Hello</p><script>alert(1)</script><img src="http://evil/x.png" onerror="x()"> <b>World</b>]]></description>
        <TimeStamp><when>2026-03-04T05:06:07Z</when></TimeStamp>
        <ExtendedData>
          <Data name="unit"><value>Alpha &lt;1&gt;</value></Data>
          <SimpleData name="code">A-1</SimpleData>
        </ExtendedData>
        <Point><coordinates>10,35,0</coordinates></Point>
      </Placemark>
      <Placemark>
        <name>SpanRoute</name>
        <TimeSpan><begin>2026-01-02</begin><end>2026-01-05</end></TimeSpan>
        <LineString><coordinates>10,35,0 11,36,0</coordinates></LineString>
      </Placemark>`);
    const res = parseKmlText(xml);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const meta = res.markers[0]!;
    expect(meta.note).toContain("Hello World");
    expect(meta.note).not.toContain("alert");
    expect(meta.note).not.toContain("evil");
    expect(meta.note).toContain("unit: Alpha <1>");
    expect(meta.note).toContain("code: A-1");
    expect(meta.eventDate).toBe("2026-03-04");
    expect(res.routes[0]?.description).toContain("2026-01-02");
    expect(sanitizeKmlDescription("<script>x</script>Keep <b>this</b>")).toBe("Keep this");
  });
});

describe("KML skipped items and safety limits", () => {
  it("lists NetworkLink, GroundOverlay, Model and Tour explicitly", () => {
    const xml = doc(`
      <NetworkLink><name>Feed</name><href>http://example.com/x.kml</href></NetworkLink>
      <GroundOverlay><name>Overlay</name></GroundOverlay>
      <Tour><name>FlyOver</name></Tour>
      <Folder><name>Models</name>
        <Placemark><name>Building</name><Model><Location><longitude>10</longitude><latitude>35</latitude></Location></Model></Placemark>
        <Placemark><name>Real</name><Point><coordinates>10,35,0</coordinates></Point></Placemark>
      </Folder>
      <ScreenOverlay><name>Legend</name></ScreenOverlay>`);
    const res = parseKmlText(xml);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const kinds = res.skipped.map((s) => s.kind);
    expect(kinds).toContain("NetworkLink");
    expect(kinds).toContain("GroundOverlay");
    expect(kinds).toContain("Model");
    expect(kinds).toContain("Tour");
    expect(kinds).toContain("ScreenOverlay");
    expect(res.skipped.find((s) => s.kind === "NetworkLink")?.name).toBe("Feed");
    expect(res.markers.map((m) => m.name)).toEqual(["Real"]);
  });

  it("rejects entity declarations and oversized text; caps feature count handling", () => {
    const xxe = `<?xml version="1.0"?><!DOCTYPE kml [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><kml ${NS}><Document><name>&xxe;</name></Document></kml>`;
    expect(parseKmlText(xxe)).toEqual(expect.objectContaining({ ok: false, error: "invalid_xml" }));
    expect(parseKmlText("x".repeat(MAX_KML_TEXT_CHARS + 1))).toEqual(
      expect.objectContaining({ ok: false, error: "too_large" }),
    );
    expect(MAX_KML_FEATURES).toBeGreaterThan(0);
  });

  it("maps icon file names to closest built-in icons and finds duplicates", () => {
    expect(kmlIconForImageName("icons/flag_red.png")).toBe("flag");
    expect(kmlIconForImageName("warning_sign.png")).toBe("alert");
    expect(kmlIconForImageName("radio_tower.png")).toBe("radio");
    expect(kmlIconForImageName("plain.png")).toBe("pin");
    const history = [{ hash: "abc", name: "a.kml", at: 1 }];
    expect(findDuplicateKmlImport(history, "abc")?.name).toBe("a.kml");
    expect(findDuplicateKmlImport(history, "zzz")).toBeUndefined();
    expect(findDuplicateKmlImport(undefined, "abc")).toBeUndefined();
  });
});

/** Builds a KMZ whose declared (central-directory) sizes lie for `forgedNames`. */
async function forgedSizeKmz(
  files: Record<string, string | Uint8Array>,
  forgedNames: string[],
): Promise<File> {
  const zip = new JSZip();
  for (const [name, content] of Object.entries(files)) zip.file(name, content);
  const raw = await zip.generateAsync({
    type: "arraybuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 9 },
  });
  const buf = new Uint8Array(raw);
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  expect(eocd).toBeGreaterThanOrEqual(0);
  let p = view.getUint32(eocd + 16, true);
  while (view.getUint32(p, true) === 0x02014b50) {
    const nameLen = view.getUint16(p + 28, true);
    const entryName = new TextDecoder().decode(buf.subarray(p + 46, p + 46 + nameLen));
    if (forgedNames.includes(entryName)) {
      const localOffset = view.getUint32(p + 42, true);
      view.setUint32(localOffset + 22, 10, true); // local header uncompressed size
      view.setUint32(p + 24, 10, true); // central header uncompressed size
    }
    p += 46 + nameLen + view.getUint16(p + 30, true) + view.getUint16(p + 32, true);
  }
  return new File([buf], "forged.kmz");
}

describe("KMZ import", () => {
  const ONE_PX_PNG = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=",
    "base64",
  );

  it("extracts KMZ icon images and links them to markers with built-in fallback icon", async () => {
    const zip = new JSZip();
    zip.file(
      "doc.kml",
      doc(`
        <Placemark><name>Flagged</name>
          <Style><IconStyle><color>ffffffff</color><href>images/flag-icon.png</href></IconStyle></Style>
          <Point><coordinates>10,35,0</coordinates></Point>
        </Placemark>`),
    );
    zip.file("images/flag-icon.png", ONE_PX_PNG);
    const blob = await zip.generateAsync({ type: "blob" });
    const res = await importKmlOrKmzFile(new File([blob], "sample.kmz"));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.markers).toHaveLength(1);
    expect(res.markers[0]?.icon).toBe("flag");
    expect(res.images).toHaveLength(1);
    expect(res.images[0]?.name).toBe("flag-icon.png");
    expect(res.images[0]?.blob.size).toBeGreaterThan(0);
    expect(res.markerIcons).toEqual([
      { markerId: res.markers[0]!.id, imageKey: res.images[0]!.key },
    ]);
    expect(res.summary.points).toBe(1);
  });

  it("rejects KMZ archives with too many entries (zip-bomb guard)", async () => {
    const zip = new JSZip();
    zip.file(
      "doc.kml",
      doc(`<Placemark><name>X</name><Point><coordinates>10,35,0</coordinates></Point></Placemark>`),
    );
    for (let i = 0; i < 300; i++) zip.file(`images/f${i}.png`, ONE_PX_PNG);
    const blob = await zip.generateAsync({ type: "blob" });
    const res = await importKmlOrKmzFile(new File([blob], "bomb.kmz"));
    expect(res).toEqual(expect.objectContaining({ ok: false, error: "too_large" }));
  });

  it("aborts streamed KML decode when real bytes exceed the limit despite forged declared size", async () => {
    const hugeComment = "A".repeat(MAX_KML_TEXT_CHARS + 1024 * 1024);
    const file = await forgedSizeKmz(
      {
        "doc.kml": doc(
          `<!--${hugeComment}--><Placemark><name>X</name><Point><coordinates>10,35,0</coordinates></Point></Placemark>`,
        ),
      },
      ["doc.kml"],
    );
    expect(file.size).toBeLessThan(1024 * 1024); // tiny compressed, huge inflated
    const res = await importKmlOrKmzFile(file);
    expect(res).toEqual(expect.objectContaining({ ok: false, error: "too_large" }));
  });

  it("aborts streamed image decode when real bytes exceed the per-image limit despite forged size", async () => {
    const file = await forgedSizeKmz(
      {
        "doc.kml": doc(
          `<Placemark><name>X</name><Point><coordinates>10,35,0</coordinates></Point></Placemark>`,
        ),
        "images/big.png": new Uint8Array(9 * 1024 * 1024).fill(65),
      },
      ["images/big.png"],
    );
    const res = await importKmlOrKmzFile(file);
    expect(res).toEqual(expect.objectContaining({ ok: false, error: "too_large" }));
  });

  it("rejects oversized .kml files before parsing", async () => {
    const big = new File(["x".repeat(MAX_KML_TEXT_CHARS + 1)], "big.kml");
    const res = await importKmlOrKmzFile(big);
    expect(res).toEqual(expect.objectContaining({ ok: false, error: "too_large" }));
  });
});
