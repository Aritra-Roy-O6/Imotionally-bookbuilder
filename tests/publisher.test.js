import { describe, expect, it } from "vitest";
import {
  buildFirestoreBookData,
  buildFirestorePageData,
  publishPackage,
  stripUndefined,
} from "../src/lib/publisher.js";

describe("publisher interface", () => {
  it("rejects unsupported publisher adapters", async () => {
    await expect(publishPackage("", { adapter: "unknown" }))
      .rejects.toThrow("Choose a supported publisher");
  });

  it("rejects the removed local publisher adapter", async () => {
    await expect(publishPackage("", { adapter: "local" }))
      .rejects.toThrow("firebase");
  });

  it("never writes undefined coverDimensions to Firestore", () => {
    const data = buildFirestoreBookData(
      { slug: "one", title: "One", coverDimensions: undefined },
      {}, [], [], {}, {}, 2, "books/one/v2", "timestamp",
    );
    expect(data).not.toHaveProperty("coverDimensions");
    expect(data.updatedAt).toBe("timestamp");
    expect(stripUndefined({ nested: { value: undefined }, keep: 1 })).toEqual({ nested: {}, keep: 1 });
  });

  it("maps page canvases and real print extensions to public/private Storage paths", () => {
    const canvas = {
      kind: "page",
      widthPx: 200,
      heightPx: 100,
      widthPt: 1280,
      heightPt: 640,
      safeMarginPt: 32,
      sourceDimensions: { width: 400, height: 200 },
    };
    const page = buildFirestorePageData("demo", 7, "books/demo/v7", {
      characters: [{ id: "c1" }],
      choices: {},
      variants: { keyOrder: [], separator: "_" },
      canvas,
    }, {
      id: "page-42",
      number: 42,
      type: "story",
      variantKey: "variant-a",
      characterIds: ["c1"],
      lines: [],
      canvas,
      artDimensions: { "variant-a": { width: 400, height: 200 } },
      printArtVariants: { "variant-a": "art/print/variant-a/page-42.png" },
    });

    expect(page.canvas).toEqual(canvas);
    expect(page.artDimensions["variant-a"]).toEqual({ width: 400, height: 200 });
    expect(page.variants["variant-a"]).toEqual({
      previewPath: "books/demo/v7/art/preview/variant-a/page-42.webp",
      printPath: "private/books/demo/v7/art/print/variant-a/page-42.png",
    });
    expect(JSON.stringify(page)).not.toContain("undefined");
  });
});
