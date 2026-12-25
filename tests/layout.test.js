import { describe, expect, it } from "vitest";
import fixture from "../fixtures/layout-conformance.json";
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
});
