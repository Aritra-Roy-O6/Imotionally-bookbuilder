import { describe, expect, it } from "vitest";
import { publishPackage } from "../src/lib/publisher.js";

describe("publisher interface", () => {
  it("rejects unsupported publisher adapters", async () => {
    await expect(publishPackage("", { adapter: "unknown" }))
      .rejects.toThrow("Choose a supported publisher");
  });
});
