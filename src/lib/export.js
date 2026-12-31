import { createHash } from "node:crypto";
import { copyFile, mkdir, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { createChecksums, validateBookPackage } from "./validate.js";
import {
  fillPattern,
  createPageCanvas,
  generateCoverPreview,
  generatePortraitPreview,
  generatePreview,
  resolveContainedFile,
} from "./art.js";
import { getVariants } from "./variants.js";
import { normalizeVariantSourcePath } from "./pageVariants.js";
import { PROJECT_ROOT, projectDirectory, resolveSourceFolder } from "./project.js";
import { publishPackage } from "./publisher.js";
import { validatePush } from "./validate.js";

const BUILDER_VERSION = "0.1.0";

function digest(value) {
  return createHash("sha256").update(value).digest("hex");
}

function makeManifest(project, version, createdAt, contentHash) {
  return {
    schemaVersion: 1,
    book: project.project,
    canvas: project.canvas,
    fonts: project.fonts,
    characters: project.characters,
    choices: project.choices,
    variants: project.variants,
    pages: project.pages.map((page) => ({
      id: page.id,
      number: page.number,
      type: page.type ?? "story",
      characterIds: page.characterIds ?? project.characters.map(({ id }) => id),
      variantKey: page.variantKey,
      storyText: page.storyText ?? "",
      art: "art/preview/{variant}/{pageId}.webp",
      printArt: "art/print/{variant}/{pageId}{ext}",
      artVariants: page.artVariants,
      canvas: page.canvas,
      artDimensions: page.artDimensions,
      printArtVariants: Object.fromEntries(Object.keys(page.artVariants ?? {}).map((key) => [
        key,
        `art/print/${key}/${page.id}${path.extname(page.artVariants[key]).toLowerCase() || ".jpg"}`,
      ])),
      lines: page.lines ?? [],
    })),
    build: {
      builderVersion: BUILDER_VERSION,
      version,
      createdAt,
      contentHash,
    },
  };
}

function resolveSource(sourceFolder, relative) {
  const marker = "source/art/original/";
  if (relative.includes(marker)) relative = relative.split(marker).at(-1);
  return resolveContainedFile(sourceFolder, relative);
}

async function writeProjectFonts(project, packageDirectory, projectRoot, usedFontIds) {
  const fonts = [];
  for (const font of (project.fonts ?? []).filter((item) => usedFontIds.has(item.id))) {
    if (!/^[a-z][a-z0-9_-]*$/i.test(font.id)) {
      throw new Error(`Font ID "${font.id}" contains unsupported path characters.`);
    }
    const output = { id: font.id, family: font.family, web: null, print: null };
    for (const format of ["web", "print"]) {
      const sourcePath = font[format];
      if (!sourcePath) continue;
      const source = sourcePath.startsWith("public/fonts/")
        ? path.resolve(PROJECT_ROOT, sourcePath)
        : path.resolve(projectRoot, sourcePath);
      if (!source.startsWith(sourcePath.startsWith("public/fonts/")
        ? `${PROJECT_ROOT}${path.sep}`
        : `${projectRoot}${path.sep}`)) {
        throw new Error(`Font path escapes its allowed root: ${sourcePath}`);
      }
      const extension = path.extname(sourcePath).toLowerCase();
      const relative = `fonts/${font.id}-${format}${extension}`;
      const destination = path.join(packageDirectory, relative);
      await mkdir(path.dirname(destination), { recursive: true });
      await copyFile(source, destination);
      output[format] = relative;
    }
    fonts.push(output);
  }
  return fonts;
}

async function writeCoverAssets(project, packageDirectory, sourceFolder, projectRoot) {
  const coverSource = project.artSource?.coverSource;
  let coverImage;
  let coverPrint;
  if (coverSource) {
    const coverFile = await resolveSource(sourceFolder, coverSource);
    const coverPreview = path.join(packageDirectory, "covers", "cover.webp");
    await generateCoverPreview(coverFile, coverPreview);
    const coverExtension = path.extname(coverSource).toLowerCase() || ".jpg";
    coverPrint = `covers/print/front-cover${coverExtension}`;
    await mkdir(path.dirname(path.join(packageDirectory, coverPrint)), { recursive: true });
    await copyFile(coverFile, path.join(packageDirectory, coverPrint));
    coverImage = "covers/cover.webp";
  }
  let coverBackImage;
  let coverBackPrint;
  const coverBackSource = project.artSource?.coverBackSource;
  if (coverBackSource) {
    const backFile = await resolveSource(sourceFolder, coverBackSource);
    await generateCoverPreview(backFile, path.join(packageDirectory, "covers", "back-cover.webp"));
    const backExtension = path.extname(coverBackSource).toLowerCase() || ".jpg";
    coverBackPrint = `covers/print/back-cover${backExtension}`;
    await mkdir(path.dirname(path.join(packageDirectory, coverBackPrint)), { recursive: true });
    await copyFile(backFile, path.join(packageDirectory, coverBackPrint));
    coverBackImage = "covers/back-cover.webp";
  }

  const galleryImages = [];
  for (const pageNumber of project.artSource?.galleryPageNumbers ?? []) {
    const page = project.pages.find((item) => item.number === pageNumber);
    if (!page) throw new Error(`Gallery page ${pageNumber} does not exist.`);
    const variant = getVariants(project, page)[0]?.key;
    const sourceRelative = normalizeVariantSourcePath(page.artVariants?.[variant], variant, page.number);
    const source = await resolveContainedFile(sourceFolder, sourceRelative);
    const src = `covers/page-${page.number}.webp`;
    await generatePreview({ ...project, canvas: page.canvas ?? project.canvas }, source, path.join(packageDirectory, src));
    galleryImages.push({ src, alt: `Illustration from ${project.project.title}, page ${page.number}` });
  }

  const coverColors = [];
  for (const color of project.project.coverColors ?? []) {
    const copy = { ...color };
    for (const side of ["front", "back"]) {
      const sourcePath = color[`${side}Image`];
      if (!sourcePath) continue;
      const source = await resolveContainedFile(projectRoot, sourcePath);
      const extension = path.extname(sourcePath).toLowerCase() || ".jpg";
      const preview = `covers/colors/${color.id}-${side}.webp`;
      const print = `covers/print/colors/${color.id}-${side}${extension}`;
      await generateCoverPreview(source, path.join(packageDirectory, preview));
      await mkdir(path.dirname(path.join(packageDirectory, print)), { recursive: true });
      await copyFile(source, path.join(packageDirectory, print));
      copy[`${side}Image`] = preview;
      copy[`${side}Print`] = print;
    }
    coverColors.push(copy);
  }
  coverImage = coverColors[0]?.frontImage ?? coverImage;
  coverBackImage = coverColors[0]?.backImage ?? coverBackImage;
  coverPrint = coverColors[0]?.frontPrint ?? coverPrint;
  coverBackPrint = coverColors[0]?.backPrint ?? coverBackPrint;
  if (!coverImage) throw new Error("Add a complete default cover colour with front and back images.");
  return {
    coverImage,
    coverBackImage,
    coverPrint,
    coverBackPrint,
    galleryImages,
    coverColors,
  };
}

async function writeOptionAssets(project, packageDirectory, projectRoot) {
  const choices = structuredClone(project.choices ?? {});
  for (const [choiceId, choice] of Object.entries(choices)) {
    for (const option of choice.options ?? []) {
      if (!option.image) continue;
      const source = await resolveContainedFile(projectRoot, option.image);
      const extension = path.extname(option.image).toLowerCase() || ".jpg";
      const preview = `choices/${choiceId}/${option.id}.webp`;
      const print = `choices/print/${choiceId}/${option.id}${extension}`;
      await generateCoverPreview(source, path.join(packageDirectory, preview));
      await mkdir(path.dirname(path.join(packageDirectory, print)), { recursive: true });
      await copyFile(source, path.join(packageDirectory, print));
      option.image = preview;
      option.imagePrint = print;
    }

  }
  return choices;
}

async function writePortraitAssets(project, packageDirectory, projectRoot) {
  const characters = structuredClone(project.characters ?? []);
  for (const character of characters) {
    const portraits = {};
    for (const [key, portrait] of Object.entries(character.portraits ?? {})) {
      const sourcePath = portrait.source;
      if (!sourcePath) continue;
      const source = await resolveContainedFile(projectRoot, sourcePath);
      const extension = path.extname(sourcePath).toLowerCase() || ".jpg";
      const preview = `characters/${character.id}/portraits/preview/${key}.webp`;
      const print = `characters/${character.id}/portraits/print/${key}${extension}`;
      await generatePortraitPreview(source, path.join(packageDirectory, preview));
      await mkdir(path.dirname(path.join(packageDirectory, print)), { recursive: true });
      await copyFile(source, path.join(packageDirectory, print));
      portraits[key] = { preview, print };
    }
    character.portraits = portraits;
  }
  return characters;
}

export async function exportBookPackage(project, { version } = {}) {
  validatePush(project);
  const projectRoot = projectDirectory(project.project.slug);
  const sourceFolder = await resolveSourceFolder(project);
  if (version !== undefined && (!Number.isSafeInteger(version) || version < 1)) {
    throw new Error("Package version must be a positive integer.");
  }
  const exportsRoot = path.join(projectRoot, "exports");
  await mkdir(exportsRoot, { recursive: true });
  const existing = await readdir(exportsRoot, { withFileTypes: true });
  const versions = existing
    .filter((entry) => entry.isDirectory())
    .map((entry) => Number(entry.name.match(/-v(\d+)$/)?.[1]))
    .filter(Number.isSafeInteger);
  const exportVersion = version ?? Math.max(0, ...versions) + 1;
  const packageDirectory = path.join(exportsRoot, `${project.project.slug}-v${exportVersion}`);
  await mkdir(packageDirectory, { recursive: false });

  try {
    for (const page of project.pages) {
      const variants = getVariants(project, page);
      for (const { key } of variants) {
        if (!page.artVariants?.[key]) {
          throw new Error(`Page ${page.number}: Missing variant ${key}.`);
        }
        const sourceRelative = normalizeVariantSourcePath(page.artVariants[key], key, page.number);
        const source = await resolveContainedFile(sourceFolder, sourceRelative);
        const preview = path.join(packageDirectory, "art", "preview", key, `${page.id}.webp`);
        const dimensions = await generatePreview(project, source, preview);
        page.artDimensions ??= {};
        page.artDimensions[key] = dimensions;
        if (!page.canvas?.sourceDimensions) {
          const previousCanvas = page.canvas ?? project.canvas;
          const nextCanvas = createPageCanvas(dimensions, previousCanvas);
          const verticalScale = nextCanvas.heightPt / previousCanvas.heightPt;
          for (const line of page.lines ?? []) {
            if (line.boxPt) {
              line.boxPt.y *= verticalScale;
              line.boxPt.h *= verticalScale;
            }
            if (Number.isFinite(line.lineHeightPt)) line.lineHeightPt *= verticalScale;
          }
          page.canvas = nextCanvas;
        }
        const extension = path.extname(page.artVariants[key]).toLowerCase() || ".jpg";
        const print = path.join(packageDirectory, "art", "print", key, `${page.id}${extension}`);
        await mkdir(path.dirname(print), { recursive: true });
        await copyFile(source, print);
      }
    }

    const coverAssets = await writeCoverAssets(project, packageDirectory, sourceFolder, projectRoot);
    const choices = await writeOptionAssets(project, packageDirectory, projectRoot);
    const characters = await writePortraitAssets(project, packageDirectory, projectRoot);
    const usedFontIds = new Set(project.pages.flatMap((page) =>
      (page.lines ?? []).map((line) => line.fontId),
    ));
    const fonts = await writeProjectFonts(project, packageDirectory, projectRoot, usedFontIds);
    const metadata = {
      ...project.project,
      coverImage: coverAssets.coverImage,
      coverBackImage: coverAssets.coverBackImage,
      coverPrint: coverAssets.coverPrint,
      coverBackPrint: coverAssets.coverBackPrint,
      coverDimensions: project.coverDimensions,
      galleryImages: coverAssets.galleryImages,
      coverColors: coverAssets.coverColors,
    };
    const manifestProject = {
      ...project,
      project: metadata,
      choices,
      characters,
      fonts,
    };
    await mkdir(path.join(packageDirectory, "report"), { recursive: true });
    const firstPage = project.pages[0];
    const firstVariant = getVariants(project, firstPage)[0]?.key ?? "default";
    await generateContactSheet(project, packageDirectory, firstVariant);
    const baseManifest = makeManifest(
      manifestProject,
      exportVersion,
      project.createdAt ?? "2026-01-01T00:00:00.000Z",
      "0".repeat(64),
    );
    const assetChecksums = await createChecksums(packageDirectory);
    const contentHash = digest(JSON.stringify({
      ...baseManifest,
      build: { builderVersion: BUILDER_VERSION, version: exportVersion },
      assets: assetChecksums,
    }));
    const manifest = makeManifest(
      manifestProject,
      exportVersion,
      project.createdAt ?? "2026-01-01T00:00:00.000Z",
      contentHash,
    );
    await writeFile(path.join(packageDirectory, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
    await writeFile(path.join(packageDirectory, "report", "validation.json"), `${JSON.stringify({ generatedAt: manifest.build.createdAt, issues: [] }, null, 2)}\n`);
    await writeFile(path.join(packageDirectory, "checksums.json"), `${JSON.stringify(await createChecksums(packageDirectory), null, 2)}\n`);
    const issues = await validateBookPackage(packageDirectory);
    await writeFile(path.join(packageDirectory, "report", "validation.json"), `${JSON.stringify({ generatedAt: manifest.build.createdAt, issues }, null, 2)}\n`);
    await writeFile(path.join(packageDirectory, "checksums.json"), `${JSON.stringify(await createChecksums(packageDirectory), null, 2)}\n`);
    const finalIssues = await validateBookPackage(packageDirectory);
    if (finalIssues.some((issue) => issue.severity === "error")) {
      throw new Error(`Package validation failed:\n${finalIssues.map((issue) => `${issue.path}: ${issue.message}`).join("\n")}`);
    }
    return { directory: packageDirectory, manifest, issues: finalIssues };
  } catch (error) {
    const { rm } = await import("node:fs/promises");
    let cleanupError;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        await rm(packageDirectory, { recursive: true, force: true });
        cleanupError = undefined;
        break;
      } catch (candidate) {
        cleanupError = candidate;
        await new Promise((resolve) => setTimeout(resolve, 100 * (attempt + 1)));
      }
    }
    if (cleanupError) error.cleanupError = cleanupError;
    throw error;
  }
}

export async function publishBookPackage(packageDirectory, options = {}) {
  return publishPackage(packageDirectory, options);
}

export async function generateContactSheet(project, packageDirectory, variant) {
  const columns = Math.min(3, project.pages.length);
  const rows = Math.ceil(project.pages.length / columns);
  const cellWidth = 480;
  const cellHeight = 300;
  const cells = [];
  for (const [index, page] of project.pages.entries()) {
    const pageVariant = getVariants(project, page)[0]?.key ?? variant;
    const pageFile = path.join(packageDirectory, "art", "preview", pageVariant, `${page.id}.webp`);
    const label = Buffer.from(`<svg width="${cellWidth}" height="38"><rect width="100%" height="100%" fill="#f4edf7"/><text x="14" y="26" font-family="sans-serif" font-size="16" fill="#24152e">Page ${page.number}</text></svg>`);
    const thumbnail = await sharp(pageFile).resize(cellWidth - 24, cellHeight - 52, { fit: "contain" }).png().toBuffer();
    const cell = await sharp({
      create: { width: cellWidth, height: cellHeight, channels: 4, background: "#ffffff" },
    }).composite([
      { input: label, left: 0, top: 0 },
      { input: thumbnail, left: 12, top: 44 },
    ]).png().toBuffer();
    cells.push({ input: cell, left: (index % columns) * cellWidth, top: Math.floor(index / columns) * cellHeight });
  }
  const destination = path.join(packageDirectory, "report", "contact-sheet.webp");
  await sharp({
    create: { width: columns * cellWidth, height: rows * cellHeight, channels: 4, background: "#ffffff" },
  }).composite(cells).webp({ quality: 88, effort: 5 }).toFile(destination);
  return destination;
}
