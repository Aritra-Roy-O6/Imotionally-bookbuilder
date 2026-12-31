import { access, mkdir, readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { getVariants } from "./variants.js";
import {
  projectDirectory,
  readBuilderConfig,
  resolveSourceFolder,
  resolveInside,
} from "./project.js";

const MAX_PREVIEW_LONG_EDGE = 2560;
const PORTRAIT_PREVIEW_LONG_EDGE = 1024;

async function orientedDimensions(bytes) {
  const { info } = await sharp(bytes).rotate().toBuffer({ resolveWithObject: true });
  if (!info.width || !info.height) throw new Error("The image is invalid.");
  return { width: info.width, height: info.height };
}

function fillPattern(pattern, values) {
  return Object.entries(values).reduce(
    (result, [key, value]) => result.replaceAll(`{${key}}`, String(value)),
    pattern,
  );
}

export function createPageCanvas(dimensions, fallback) {
  const scale = Math.min(1, MAX_PREVIEW_LONG_EDGE / Math.max(dimensions.width, dimensions.height));
  const widthPx = Math.max(1, Math.round(dimensions.width * scale));
  const heightPx = Math.max(1, Math.round(dimensions.height * scale));
  const widthPt = fallback.widthPt;
  return {
    ...fallback,
    widthPx,
    heightPx,
    widthPt,
    heightPt: Number(((widthPt * heightPx) / widthPx).toFixed(3)),
    sourceDimensions: { width: dimensions.width, height: dimensions.height },
  };
}

async function resolveContainedFile(root, relative) {
  const candidate = resolveInside(root, relative);
  await access(candidate);
  const actualRoot = await realpath(root);
  const actualFile = await realpath(candidate);
  if (!actualFile.startsWith(`${actualRoot}${path.sep}`)) {
    throw new Error(`Source file escapes its configured folder: ${relative}`);
  }
  if (!(await stat(actualFile)).isFile()) {
    throw new Error(`Source path is not a file: ${relative}`);
  }
  return actualFile;
}

export async function scanProjectArt(project) {
  const sourceFolder = await resolveSourceFolder(project);
  const pattern = project.artSource?.sourcePattern ?? "{variant}/{variant}/{pageId}.jpg";
  const expected = getVariants(project).flatMap(({ key, options }) =>
    project.pages.map((page) => ({ key, options, page })),
  );
  return Promise.all(expected.map(async ({ key, options, page }) => {
      const relative = fillPattern(pattern, { variant: key, page: page.number, pageId: page.id });
      try {
        const file = await resolveContainedFile(sourceFolder, relative);
        const dimensions = await orientedDimensions(await readFile(file));
        const longEdge = Math.max(dimensions.width, dimensions.height);
        const scale = Math.min(1, MAX_PREVIEW_LONG_EDGE / longEdge);
        const expectedWidth = Math.max(1, Math.round(dimensions.width * scale));
        return {
          variant: key,
          options,
          pageId: page.id,
          page: page.number,
          source: relative,
          present: true,
          width: dimensions.width,
          height: dimensions.height,
          expectedWidth,
          aspectMatches: true,
          needsResize: longEdge > MAX_PREVIEW_LONG_EDGE,
          warning: longEdge > MAX_PREVIEW_LONG_EDGE
            ? `Preview will be scaled down to fit within ${MAX_PREVIEW_LONG_EDGE} pixels.`
            : "",
        };
      } catch (error) {
        return {
          variant: key,
          options,
          pageId: page.id,
          page: page.number,
          source: relative,
          present: false,
          width: null,
          height: null,
          expectedWidth: (page.canvas ?? project.canvas).widthPx,
          aspectMatches: false,
          needsResize: false,
          warning: error.code === "ENOENT" ? "Artwork file is missing." : error.message,
        };
      }
    }));
}

export async function getConfiguredFile(project, relative) {
  if (path.isAbsolute(relative)) {
    const config = await readBuilderConfig();
    const roots = (config.allowedSourceRoots ?? []).map((entry) =>
      path.resolve(projectDirectory(project.project.slug), entry),
    );
    const file = path.resolve(relative);
    const root = roots.find((candidate) =>
      file.startsWith(`${candidate}${path.sep}`),
    );
    if (!root) throw new Error("Absolute source file is outside configured allowed paths.");
    return resolveContainedFile(root, path.relative(root, file));
  }
  return resolveContainedFile(projectDirectory(project.project.slug), relative);
}

export async function generatePreview(project, sourceFile, destination) {
  await mkdir(path.dirname(destination), { recursive: true });
  const bytes = await readFile(sourceFile);
  const dimensions = await orientedDimensions(bytes);
  await sharp(bytes)
    .rotate()
    .resize({
      width: MAX_PREVIEW_LONG_EDGE,
      height: MAX_PREVIEW_LONG_EDGE,
      fit: "inside",
      withoutEnlargement: true,
    })
    .webp({ quality: 88, effort: 5 })
    .toFile(destination);
  return dimensions;
}

export async function generateCoverPreview(sourceFile, destination) {
  await mkdir(path.dirname(destination), { recursive: true });
  const bytes = await readFile(sourceFile);
  await sharp(bytes)
    .rotate()
    .resize({
      width: MAX_PREVIEW_LONG_EDGE,
      height: MAX_PREVIEW_LONG_EDGE,
      fit: "inside",
      withoutEnlargement: true,
    })
    .webp({ quality: 88, effort: 5 })
    .toFile(destination);
}

export async function generatePortraitPreview(sourceFile, destination) {
  await mkdir(path.dirname(destination), { recursive: true });
  const bytes = await readFile(sourceFile);
  await sharp(bytes)
    .rotate()
    .resize({ width: PORTRAIT_PREVIEW_LONG_EDGE, height: PORTRAIT_PREVIEW_LONG_EDGE, fit: "inside" })
    .webp({ quality: 88, effort: 5 })
    .toFile(destination);
}

export async function compareImages(referenceFile, previewFile, canvas) {
  const [referenceBytes, previewBytes] = await Promise.all([
    readFile(referenceFile),
    readFile(previewFile),
  ]);
  const referenceMetadata = await sharp(referenceBytes).metadata();
  if (
    !referenceMetadata.width ||
    !referenceMetadata.height ||
    referenceMetadata.width * canvas.heightPx !==
      referenceMetadata.height * canvas.widthPx
  ) {
    throw new Error("Reference image aspect ratio does not match the book canvas.");
  }
  const [reference, preview] = await Promise.all([
    sharp(referenceBytes)
      .rotate()
      .resize(canvas.widthPx, canvas.heightPx, { fit: "fill" })
      .removeAlpha()
      .toColourspace("srgb")
      .raw()
      .toBuffer(),
    sharp(previewBytes)
      .rotate()
      .resize(canvas.widthPx, canvas.heightPx, { fit: "fill" })
      .removeAlpha()
      .toColourspace("srgb")
      .raw()
      .toBuffer(),
  ]);
  let totalDifference = 0;
  let maximumDifference = 0;
  for (let index = 0; index < reference.length; index += 1) {
    const difference = Math.abs(reference[index] - preview[index]);
    totalDifference += difference;
    maximumDifference = Math.max(maximumDifference, difference);
  }
  const channels = reference.length;
  return {
    meanDifferencePercent: Number(
      ((totalDifference / (channels * 255)) * 100).toFixed(3),
    ),
    maximumChannelDifference: maximumDifference,
    comparedChannels: channels,
  };
}

export async function importProjectPreviews(project, rows) {
  const projectRoot = projectDirectory(project.project.slug);
  const sourceRoot = await resolveSourceFolder(project);
  const pattern = project.artSource?.sourcePattern ?? "{variant}/{variant}/{page}.jpg";
  const results = [];
  for (const row of rows) {
    if (!row.present || !row.aspectMatches) continue;
    const source = await resolveContainedFile(sourceRoot, row.source);
    const destination = path.join(
      projectRoot,
      "source",
      "art",
      "preview",
      row.variant,
      `${row.page}.webp`,
    );
    const page = project.pages.find((item) => item.id === row.pageId) ??
      project.pages.find((item) => item.number === row.page);
    await generatePreview({ ...project, canvas: page?.canvas ?? project.canvas }, source, destination);
    results.push({
      variant: row.variant,
      page: row.page,
      preview: path.relative(projectRoot, destination).replaceAll("\\", "/"),
      sourcePattern: fillPattern(pattern, {
        variant: row.variant,
        page: row.page,
      }),
    });
  }
  return results;
}

export async function validateFontCoverage(file) {
  const fontkit = await import("fontkit");
  const bytes = await import("node:fs/promises").then(({ readFile }) => readFile(file));
  const font = fontkit.create(bytes);
  const missing = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"]
    .filter((character) => font.glyphForCodePoint(character.codePointAt(0)).id === 0);
  return {
    family: font.familyName,
    postscriptName: font.postscriptName,
    missing,
  };
}

export { fillPattern, orientedDimensions, resolveContainedFile };
