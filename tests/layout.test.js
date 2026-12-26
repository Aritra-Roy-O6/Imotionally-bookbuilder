import { describe, expect, it } from "vitest";
import fixture from "../fixtures/layout-conformance.json";
import { getVariantPages, normalizeProjectPages, normalizeVariantSourcePath } from "../src/lib/pageVariants.js";
import {
  boxToPercent,
  fontSizeCqw,
  lineHeightRatio,
  placementStyle,
} from "../src/lib/layout.js";

describe("shared layout contract", () => {
  it("matches the storefront conformance fixture", () => {
    const box = boxToPercent(fixture.line.boxPt, fixture.canvas);
    expect(box.x).toBeCloseTo(fixture.expected.x, 10);
    expect(box.y).toBeCloseTo(fixture.expected.y, 10);
    expect(box.w).toBeCloseTo(fixture.expected.w, 10);
    expect(box.h).toBeCloseTo(fixture.expected.h, 10);
    expect(fontSizeCqw(fixture.line.sizePt, fixture.canvas)).toBe(
      fixture.expected.fontSizeCqw,
    );
    expect(lineHeightRatio(fixture.line)).toBe(
      fixture.expected.lineHeightRatio,
    );
    expect(placementStyle(fixture.line, fixture.canvas)).toMatchObject({
      fontSize: "1.40625cqw",
      lineHeight: fixture.expected.lineHeightRatio,
      whiteSpace: "pre",
      textAlign: "center",
    });
  });

  describe("variant page model", () => {
    it("merges duplicate variant page records into one logical page", () => {
      const pages = normalizeProjectPages([
        {
          id: "1_1-page-1",
          number: 1,
          variantKey: "1_1",
          lines: [{ id: "line-1", template: "Shared sentence" }],
          art: "art-a.jpg",
        },
        {
          id: "2_1-page-1",
          number: 1,
          variantKey: "2_1",
          lines: [{ id: "line-1", template: "Shared sentence" }],
          art: "art-b.jpg",
        },
      ]);

      expect(pages).toHaveLength(1);
      expect(pages[0].number).toBe(1);
      expect(pages[0].lines[0].template).toBe("Shared sentence");
      expect(pages[0].artVariants).toHaveProperty("1_1", "art-a.jpg");
      expect(pages[0].artVariants).toHaveProperty("2_1", "art-b.jpg");
      expect(getVariantPages(pages, "1_1")).toHaveLength(1);
      expect(getVariantPages(pages, "2_1")).toHaveLength(1);
    });

    it("removes the source folder prefix from uploaded variant paths", () => {
      expect(normalizeVariantSourcePath(
        "source/art/original/1_1_1/1_1_1/1.jpg",
        "1_1_1",
        1,
      )).toBe("1_1_1/1_1_1/1.jpg");
    });
  });
});
