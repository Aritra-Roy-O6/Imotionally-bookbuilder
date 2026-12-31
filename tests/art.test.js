import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterEach, describe, expect, it } from "vitest";
import { compareImages, generatePreview } from "../src/lib/art.js";

const temporaryDirectories = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
  );
});

describe("reference pixel comparison", () => {
  it("reports zero difference for identical images and positive difference for changed pixels", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "book-art-"));
    temporaryDirectories.push(directory);
    const black = await sharp({
      create: { width: 4, height: 2, channels: 3, background: "#000000" },
    }).png().toBuffer();
    const white = await sharp({
      create: { width: 4, height: 2, channels: 3, background: "#ffffff" },
    }).png().toBuffer();
    const reference = path.join(directory, "reference.png");
    const identical = path.join(directory, "identical.png");
    const changed = path.join(directory, "changed.png");
    await writeFile(reference, black);
    await writeFile(identical, black);
    await writeFile(changed, white);

    const canvas = { widthPx: 4, heightPx: 2 };
    expect((await compareImages(reference, identical, canvas)).meanDifferencePercent).toBe(0);
    expect((await compareImages(reference, changed, canvas)).meanDifferencePercent).toBe(100);
  });

  it("preserves arbitrary artwork aspect ratios in previews", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "book-art-"));
    temporaryDirectories.push(directory);
    const source = path.join(directory, "portrait.png");
    const preview = path.join(directory, "preview.webp");
    await sharp({
      create: { width: 2, height: 5, channels: 3, background: "#ffffff" },
    }).png().toFile(source);

    await expect(generatePreview(
      { canvas: { widthPx: 16, heightPx: 9 } },
      source,
      preview,
    )).resolves.toEqual({ width: 2, height: 5 });
    const metadata = await sharp(await readFile(preview)).metadata();
    expect([metadata.width, metadata.height]).toEqual([2, 5]);
  });
});
