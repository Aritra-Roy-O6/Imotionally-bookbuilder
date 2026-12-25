import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterEach, describe, expect, it } from "vitest";
import { createChecksums, validateBookPackage } from "../src/lib/validate.js";
import { getExpectedArtFiles, getVariants } from "../src/lib/variants.js";

const packageDirs = [];

afterEach(async () => {
  await new Promise((resolve) => setTimeout(resolve, 50));
  await Promise.all(packageDirs.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

async function makePackage() {
  const directory = await mkdtemp(path.join(os.tmpdir(), "book-package-"));
  packageDirs.push(directory);
  await mkdir(path.join(directory, "art", "preview", "H1_S1"), { recursive: true });
  await mkdir(path.join(directory, "art", "print", "H1_S1"), { recursive: true });
  await mkdir(path.join(directory, "covers"), { recursive: true });
  const png = await sharp({
    create: { width: 4, height: 2, channels: 3, background: "#ffffff" },
  }).png().toBuffer();
  await sharp(png).webp().toFile(path.join(directory, "art", "preview", "H1_S1", "1.webp"));
  await writeFile(path.join(directory, "art", "print", "H1_S1", "1.jpg"), png);
  await sharp(png).webp().toFile(path.join(directory, "covers", "cover.webp"));
  await mkdir(path.join(directory, "report"), { recursive: true });
  await writeFile(path.join(directory, "report", "validation.json"), "{}");
  const manifest = {
    schemaVersion: 1,
    book: {
      id: "book-one",
      slug: "book-one",
      title: "Book One",
      titleTemplate: "{{c1.name}} and the Moon",
      description: "A little sample book.",
      ageGroup: "Ages 3–7",
      theme: "Fantasy",
      occasions: ["Birthday"],
      formats: { softcover: { pricePaise: 120000, enabled: true } },
      coverColors: [{ id: "pink", label: "Pink", color: "#e78ab2" }],
      coverImage: "covers/cover.webp",
      galleryImages: [{ src: "covers/cover.webp", alt: "Book cover" }],
    },
    canvas: {
      kind: "spread",
      widthPx: 4,
      heightPx: 2,
      widthPt: 2,
      heightPt: 1,
      safeMarginPt: 0.1,
    },
    fonts: [{ id: "serif", family: "serif", web: null, print: null }],
    characters: [{
      id: "c1",
      label: "Child",
      gender: "child",
      nameField: { minLength: 2, maxLength: 10, pattern: "^[A-Za-z]+$", casing: "none" },
      choices: ["hair", "skin"],
    }],
    choices: {
      hair: { label: "Hair", options: [{ id: "bob", label: "Bob", code: "H1" }] },
      skin: { label: "Skin", options: [{ id: "light", label: "Light", code: "S1" }] },
    },
    variants: { keyOrder: ["hair", "skin"], separator: "_" },
    pages: [{
      id: "page-1",
      number: 1,
      art: "art/preview/{variant}/{page}.webp",
      printArt: "art/print/{variant}/{page}.jpg",
      lines: [{
        id: "line-1",
        template: "{{c1.name}} waves.",
        fontId: "serif",
        boxPt: { x: 0.1, y: 0.1, w: 1, h: 0.3 },
        align: "center",
        valign: "top",
        sizePt: 0.1,
        lineHeightPt: 0.12,
        color: "#ffffff",
      }],
    }],
    build: {
      builderVersion: "0.1.0",
      version: 1,
      createdAt: "2026-01-01T00:00:00.000Z",
      contentHash: "0".repeat(64),
    },
  };
  await writeFile(path.join(directory, "manifest.json"), JSON.stringify(manifest, null, 2));
  await writeFile(
    path.join(directory, "checksums.json"),
    JSON.stringify(await createChecksums(directory), null, 2),
  );
  return { directory, manifest };
}

describe("package variants and file list", () => {
  it("expands ordered choice codes to the expected package files", () => {
    const manifest = {
      choices: {
        hair: { options: [{ code: "H1" }, { code: "H2" }] },
        skin: { options: [{ code: "S1" }] },
      },
      variants: { keyOrder: ["hair", "skin"], separator: "_" },
      pages: [{
        number: 1,
        art: "art/preview/{variant}/{page}.webp",
        printArt: "art/print/{variant}/{page}.jpg",
      }],
    };
    expect(getVariants(manifest).map(({ key }) => key)).toEqual(["H1_S1", "H2_S1"]);
    expect(getExpectedArtFiles(manifest)).toHaveLength(4);
  });

  it("rejects variant codes that could escape the package asset directory", () => {
    const manifest = {
      choices: { appearance: { options: [{ code: "../outside" }] } },
      variants: { keyOrder: ["appearance"], separator: "_" },
      pages: [],
    };
    expect(() => getVariants(manifest)).toThrow("unsafe option code");
  });
});

describe("book package validation", () => {
  it("accepts a complete package with matching checksums and images", async () => {
    const { directory } = await makePackage();
    expect(await validateBookPackage(directory)).toEqual([]);
  });

  it("rejects a file with a modified checksum", async () => {
    const { directory } = await makePackage();
    const file = path.join(directory, "art", "print", "H1_S1", "1.jpg");
    await writeFile(file, Buffer.from("changed"));
    expect((await validateBookPackage(directory)).some((issue) => issue.message.includes("checksum"))).toBe(true);
  });

  it("rejects a name token for a character that is not declared", async () => {
    const { directory, manifest } = await makePackage();
    manifest.pages[0].lines[0].template = "{{c2.name}} waves.";
    await writeFile(path.join(directory, "manifest.json"), JSON.stringify(manifest, null, 2));
    await writeFile(
      path.join(directory, "checksums.json"),
      JSON.stringify(await createChecksums(directory), null, 2),
    );
    expect((await validateBookPackage(directory)).some((issue) => issue.message.includes("Unknown character token"))).toBe(true);
  });
});
