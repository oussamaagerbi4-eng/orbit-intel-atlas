import JSZip from "jszip";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  parsePptx,
  MAX_PPTX_ENTRIES,
  MAX_SLIDE_IMAGE_BYTES,
  MAX_SLIDE_XML_BYTES,
} from "@/lib/pptxParser";

const storeMocks = vi.hoisted(() => ({
  retrieveFileBlob: vi.fn(),
}));

vi.mock("@/lib/fileService", () => ({
  retrieveFileBlob: storeMocks.retrieveFileBlob,
}));

function slideXml(text: string, pad = ""): string {
  return (
    `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" ` +
    `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><!--${pad}--><p:cSld><p:sp>` +
    `<p:txBody><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp></p:cSld></p:sld>`
  );
}

function presentationXml(rids: string[]): string {
  const ids = rids.map((rid, i) => `<p:sldId id="${i + 1}" r:id="${rid}"/>`).join("");
  return (
    `<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" ` +
    `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<p:sldIdLst>${ids}</p:sldIdLst></p:presentation>`
  );
}

function presentationRels(map: Record<string, string>): string {
  const rels = Object.entries(map)
    .map(
      ([id, target]) =>
        `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="${target}"/>`,
    )
    .join("");
  return `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`;
}

async function makePptx(files: Record<string, string | Uint8Array>): Promise<Blob> {
  const zip = new JSZip();
  for (const [name, content] of Object.entries(files)) zip.file(name, content);
  return zip.generateAsync({ type: "blob", compression: "DEFLATE" });
}

/** Patches declared uncompressed sizes of `names` to lie (10 bytes). */
async function forgedSizePptx(
  files: Record<string, string | Uint8Array>,
  forgedNames: string[],
): Promise<Blob> {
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
      view.setUint32(localOffset + 22, 10, true);
      view.setUint32(p + 24, 10, true);
    }
    p += 46 + nameLen + view.getUint16(p + 30, true) + view.getUint16(p + 32, true);
  }
  return new Blob([buf]);
}

function textsOf(res: Awaited<ReturnType<typeof parsePptx>>): string[] {
  return res.slides.map((s) => (JSON.parse(s) as { text: string }).text);
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("parsePptx slide ordering", () => {
  it("orders slides by presentation.xml sldIdLst, not filename numbers", async () => {
    const blob = await makePptx({
      "ppt/presentation.xml": presentationXml(["rId3", "rId1", "rId2"]),
      "ppt/_rels/presentation.xml.rels": presentationRels({
        rId1: "slides/slide1.xml",
        rId2: "slides/slide2.xml",
        rId3: "slides/slide3.xml",
      }),
      "ppt/slides/slide1.xml": slideXml("One"),
      "ppt/slides/slide2.xml": slideXml("Two"),
      "ppt/slides/slide3.xml": slideXml("Three"),
    });
    storeMocks.retrieveFileBlob.mockResolvedValue(blob);
    const res = await parsePptx("f_1");
    expect(res.count).toBe(3);
    expect(textsOf(res)).toEqual(["Three", "One", "Two"]);
  });

  it("falls back to numeric filename order without presentation.xml (slide2 before slide10)", async () => {
    const blob = await makePptx({
      "ppt/slides/slide10.xml": slideXml("Ten"),
      "ppt/slides/slide2.xml": slideXml("Two"),
    });
    storeMocks.retrieveFileBlob.mockResolvedValue(blob);
    const res = await parsePptx("f_1");
    expect(textsOf(res)).toEqual(["Two", "Ten"]);
  });
});

describe("parsePptx safety limits", () => {
  it("rejects archives with too many entries before processing", async () => {
    const files: Record<string, string> = {
      "ppt/slides/slide1.xml": slideXml("One"),
    };
    for (let i = 0; i <= MAX_PPTX_ENTRIES; i++) files[`ppt/media/f${i}.txt`] = "x";
    storeMocks.retrieveFileBlob.mockResolvedValue(await makePptx(files));
    await expect(parsePptx("f_1")).rejects.toThrow(/too large/i);
  });

  it("rejects a slide whose real decompressed size exceeds the limit (forged declared size)", async () => {
    const blob = await forgedSizePptx(
      {
        "ppt/slides/slide1.xml": slideXml("Big", "A".repeat(MAX_SLIDE_XML_BYTES + 1024 * 1024)),
      },
      ["ppt/slides/slide1.xml"],
    );
    expect(blob.size).toBeLessThan(1024 * 1024);
    storeMocks.retrieveFileBlob.mockResolvedValue(blob);
    await expect(parsePptx("f_1")).rejects.toThrow(/too large/i);
  });

  it("skips an oversized slide image instead of failing the slide", async () => {
    const blob = await makePptx({
      "ppt/slides/slide1.xml": slideXml("WithBigImage"),
      "ppt/slides/_rels/slide1.xml.rels":
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/big.png"/></Relationships>`,
      "ppt/media/big.png": new Uint8Array(MAX_SLIDE_IMAGE_BYTES + 1024 * 1024).fill(7),
    });
    storeMocks.retrieveFileBlob.mockResolvedValue(blob);
    const res = await parsePptx("f_1");
    expect(textsOf(res)).toEqual(["WithBigImage"]);
    expect((JSON.parse(res.slides[0]!) as { html: string }).html).toBe("");
  });

  it("still parses a normal valid PPTX with slide text and image", async () => {
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=",
      "base64",
    );
    const blob = await makePptx({
      "ppt/presentation.xml": presentationXml(["rId1"]),
      "ppt/_rels/presentation.xml.rels": presentationRels({ rId1: "slides/slide1.xml" }),
      "ppt/slides/slide1.xml": slideXml("Hello Deck"),
      "ppt/slides/_rels/slide1.xml.rels":
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.png"/></Relationships>`,
      "ppt/media/image1.png": new Uint8Array(png),
    });
    storeMocks.retrieveFileBlob.mockResolvedValue(blob);
    const res = await parsePptx("f_1");
    expect(res.count).toBe(1);
    expect(textsOf(res)).toEqual(["Hello Deck"]);
    expect((JSON.parse(res.slides[0]!) as { html: string }).html).toContain(
      "data:image/png;base64,",
    );
  });
});
