import { createHash } from "node:crypto";
import { readdir, readFile, realpath } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { BookPackageManifestSchema } from "./schema/bookPackage.js";
import { getCharacterPortraitVariants, getExpectedArtFiles, getStoryPages, getVariants, variantLabel } from "./variants.js";

const ASPECT_TOLERANCE = 0.001;
const MAX_PREVIEW_LONG_EDGE = 2560;

function addIssue(issues, severity, pathName, message) {
  issues.push({ severity, path: pathName, message });
}

function uniqueness(items, getId, label, issues, pathName) {
  const seen = new Set();
  items.forEach((item, index) => {
    const id = getId(item);
    if (seen.has(id)) {
      addIssue(issues, "error", `${pathName}[${index}]`, `Duplicate ${label} "${id}".`);
    }
    seen.add(id);
  });
}

async function resolvePackageFile(root, relativePath) {
  const resolved = path.resolve(root, relativePath);
  const actualRoot = await realpath(root);
  const actualFile = await realpath(resolved);
  if (!actualFile.startsWith(`${actualRoot}${path.sep}`)) {
    throw new Error(`Package file escapes package root: ${relativePath}`);
  }
  return actualFile;
}

async function listFiles(directory, prefix = "") {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isSymbolicLink()) {
      throw new Error(`Package must not contain symbolic links: ${relative}`);
    }
    if (entry.isDirectory()) {
      files.push(...(await listFiles(path.join(directory, entry.name), relative)));
    } else if (entry.isFile()) {
      files.push(relative);
    }
  }
  return files;
}

function validateSemantics(manifest, issues) {
  uniqueness(manifest.characters, (item) => item.id, "character ID", issues, "characters");
  uniqueness(manifest.fonts, (item) => item.id, "font ID", issues, "fonts");
  uniqueness(manifest.pages, (item) => item.id, "page ID", issues, "pages");
  const storyPageNumbers = new Set();
  manifest.pages.forEach((page, index) => {
    if (page.type === "dedication") return;
    const number = String(page.number);
    if (storyPageNumbers.has(number)) {
      addIssue(issues, "error", `pages[${index}]`, `Duplicate page number "${number}".`);
    }
    storyPageNumbers.add(number);
  });
  uniqueness(manifest.book.coverColors, (item) => item.id, "cover color ID", issues, "book.coverColors");

  const characterIds = new Set(manifest.characters.map(({ id }) => id));
  const fontIds = new Set(manifest.fonts.map(({ id }) => id));
  const choiceIds = new Set(Object.keys(manifest.choices));
  const keyOrder = manifest.variants.keyOrder;
  uniqueness(keyOrder, (value) => value, "variant key choice", issues, "variants.keyOrder");

  for (const character of manifest.characters) {
    uniqueness(character.choices, (value) => value, "character choice", issues, `characters.${character.id}.choices`);
    if (character.nameField.maxLength < character.nameField.minLength) {
      addIssue(issues, "error", `characters.${character.id}.nameField`, "Maximum name length must be at least the minimum.");
    }
    try {
      new RegExp(character.nameField.pattern, "u");
    } catch {
      addIssue(issues, "error", `characters.${character.id}.nameField.pattern`, "Name pattern is not a valid regular expression.");
    }
    character.choices.forEach((choiceId) => {
      if (!choiceIds.has(choiceId)) {
        addIssue(issues, "error", `characters.${character.id}.choices`, `Unknown choice "${choiceId}".`);
      }
    });
  }

  for (const [choiceId, choice] of Object.entries(manifest.choices)) {
    uniqueness(choice.options, (option) => option.id, "option ID", issues, `choices.${choiceId}.options`);
    uniqueness(choice.options, (option) => option.code, "option code", issues, `choices.${choiceId}.options`);
  }

  keyOrder.forEach((choiceId) => {
    if (!choiceIds.has(choiceId)) {
      addIssue(issues, "error", "variants.keyOrder", `Unknown choice "${choiceId}".`);
    }
  });
  manifest.characters.forEach((character) => {
    character.choices.forEach((choiceId) => {
      if (!keyOrder.includes(choiceId)) {
        addIssue(issues, "error", "variants.keyOrder", `Character choice "${choiceId}" is missing from the variant key order.`);
      }
    });
  });

  const tokenPattern = /\{\{([a-z][a-z0-9_-]*)\.name\}\}/g;
  manifest.pages.forEach((page, pageIndex) => {
    const pageCharacters = page.characterIds ?? [];
    pageCharacters.forEach((characterId) => {
      if (!characterIds.has(characterId)) {
        addIssue(issues, "error", `pages[${pageIndex}].characterIds`, `Unknown character "${characterId}".`);
      }
    });
    if (page.type === "dedication" && page.lines.length) {
      addIssue(issues, "error", `pages[${pageIndex}].lines`, "Dedication pages must not contain text boxes.");
    }
    const lines = page.lines;
    const canvas = page.canvas ?? manifest.canvas;
    uniqueness(lines, (line) => line.id, "line ID", issues, `pages[${pageIndex}].lines`);
    lines.forEach((line, lineIndex) => {
      if (!fontIds.has(line.fontId)) {
        addIssue(issues, "error", `pages[${pageIndex}].lines[${lineIndex}].fontId`, `Unknown font "${line.fontId}".`);
      }
      const right = line.boxPt.x + line.boxPt.w;
      const bottom = line.boxPt.y + line.boxPt.h;
      if (right > canvas.widthPt || bottom > canvas.heightPt) {
        addIssue(issues, "error", `pages[${pageIndex}].lines[${lineIndex}].boxPt`, "Text box falls outside the canvas.");
      }
      for (const match of line.template.matchAll(tokenPattern)) {
        if (!characterIds.has(match[1])) {
          addIssue(issues, "error", `pages[${pageIndex}].lines[${lineIndex}].template`, `Unknown character token "${match[0]}".`);
        }
      }
    });
  });

  try {
    const variants = getVariants(manifest);
    uniqueness(variants, (variant) => variant.key, "variant key", issues, "variants");
  } catch (error) {
    addIssue(issues, "error", "variants", error.message);
  }

}

export function validatePush(project) {
  const target = Number(project.targetPageCount);
  if (!Number.isSafeInteger(target) || target < 1) {
    throw new Error("Page count: Enter a positive target page count.");
  }
  const storyPageCount = getStoryPages(project.pages ?? []).length;
  if (storyPageCount !== target) {
    throw new Error(`Page count: Expected exactly ${target} story page(s), but found ${storyPageCount}.`);
  }
  const dedication = project.pages?.find((page) => page.type === "dedication");
  if (!dedication) throw new Error("Dedication page: Every book must contain one dedication page.");
  if (!Object.values(dedication.artVariants ?? {}).length) {
    throw new Error("Dedication page: Upload one dedication image.");
  }
  for (const page of project.pages ?? []) {
    const variants = getVariants(project, page);
    const missing = variants.filter(({ key }) => !page.artVariants?.[key]);
    if (missing.length) {
      throw new Error(`Page ${page.number}: Missing variants: ${missing.map(({ options }) => variantLabel(project, options)).join(", ")}.`);
    }
    for (const character of project.characters ?? []) {
      const portraits = character.portraits ?? {};
      const missing = getCharacterPortraitVariants(project, character.id)
        .filter(({ key }) => !portraits[key]?.source && !portraits[key]?.preview);
      if (missing.length) {
        const names = missing.map(({ options }) =>
          Object.values(options).map((option) => option.label).join(" · "),
        ).join("; ");
        throw new Error(`${character.label}: Missing portraits: ${names}.`);
      }
    }
  }
}

export function validatePage(project, pageId) {
  const page = project.pages?.find((item) => item.id === pageId);
  if (!page) throw new Error("Page not found.");
  const issues = [];
  if (page.type === "dedication" && page.lines?.length) {
    issues.push({ severity: "error", path: "lines", message: "Dedication pages must not contain text boxes." });
  }
  const fontIds = new Set((project.fonts ?? []).map(({ id }) => id));
  for (const line of page.lines ?? []) {
    if (!fontIds.has(line.fontId)) {
      issues.push({ severity: "error", path: `lines.${line.id}.fontId`, message: `Unknown font "${line.fontId}".` });
    }
    const right = line.boxPt.x + line.boxPt.w;
    const bottom = line.boxPt.y + line.boxPt.h;
    const canvas = page.canvas ?? project.canvas;
    if (right > canvas.widthPt || bottom > canvas.heightPt) {
      issues.push({ severity: "error", path: `lines.${line.id}.boxPt`, message: "Text box falls outside the canvas." });
    }
  }
  const variants = getVariants(project, page);
  const missing = variants.filter(({ key }) => !page.artVariants?.[key]);
  if (missing.length) {
    issues.push({ severity: "error", path: "artVariants", message: `Missing variants: ${missing.map(({ options }) => variantLabel(manifest, options)).join(", ")}.` });
  }
  return issues;
}

async function validateFiles(packageDir, manifest, issues) {
  const requiredFiles = new Set([
    "manifest.json",
    manifest.book.coverImage,
    ...manifest.book.galleryImages.map(({ src }) => src),
    ...manifest.fonts.flatMap((font) => [font.web, font.print].filter(Boolean)),
    manifest.book.coverPrint,
    manifest.book.coverBackPrint,
    ...manifest.book.coverColors.flatMap((color) => [color.frontPrint, color.backPrint].filter(Boolean)),
    ...Object.values(manifest.choices).flatMap((choice) =>
      choice.options.flatMap((option) => [option.imagePrint].filter(Boolean)),
    ),
    ...getExpectedArtFiles(manifest),
  ].filter(Boolean));
  const allFiles = await listFiles(packageDir);
  const fileSet = new Set(allFiles);
  requiredFiles.forEach((file) => {
    if (!fileSet.has(file)) {
      addIssue(issues, "error", file, "Required package file is missing.");
    }
  });

  const pagePreviews = manifest.pages.flatMap((page) => {
    const keys = page.variantKey
      ? [page.variantKey]
      : getVariants(manifest, page).map(({ key }) => key);
    return keys.map((key) => ({
      relative: `art/preview/${key}/${page.id}.webp`,
      dimensions: page.artDimensions?.[key] ??
        page.canvas?.sourceDimensions ??
        (page.canvas
          ? { width: page.canvas.widthPx, height: page.canvas.heightPx }
          : { width: manifest.canvas.widthPx, height: manifest.canvas.heightPx }),
    }));
  });
  for (const { relative, dimensions } of pagePreviews) {
    if (!fileSet.has(relative)) continue;
    try {
      const file = await resolvePackageFile(packageDir, relative);
      const metadata = await sharp(await readFile(file)).metadata();
      const actualAspect = metadata.width / metadata.height;
      const expectedAspect = dimensions.width / dimensions.height;
      if (Math.max(metadata.width, metadata.height) > MAX_PREVIEW_LONG_EDGE) {
        addIssue(issues, "error", relative, `Image long edge must be at most ${MAX_PREVIEW_LONG_EDGE}px.`);
      }
      if (!metadata.width || !metadata.height || Math.abs(actualAspect - expectedAspect) > ASPECT_TOLERANCE) {
        addIssue(issues, "error", relative, "Preview aspect ratio must match its source image dimensions.");
      }

      for (const [side, relative, dimensions] of [
        ["front", manifest.book.coverImage, manifest.book.coverDimensions?.front],
        ["back", manifest.book.coverBackImage, manifest.book.coverDimensions?.back],
      ]) {
        if (!relative || !fileSet.has(relative)) continue;
        try {
          const metadata = await sharp(await readFile(await resolvePackageFile(packageDir, relative))).metadata();
          const longEdge = Math.max(metadata.width, metadata.height);
          if (longEdge > MAX_PREVIEW_LONG_EDGE) {
            addIssue(issues, "error", relative, "Cover preview long edge must be at most 2560 pixels.");
          }
          if (dimensions) {
            const sourceAspect = dimensions.width / dimensions.height;
            const previewAspect = metadata.width / metadata.height;
            if (Math.abs(sourceAspect - previewAspect) > ASPECT_TOLERANCE) {
              addIssue(issues, "error", relative, "Cover preview aspect ratio does not match its stored dimensions.");
            }
          }
        } catch (error) {
          addIssue(issues, "error", relative, `Cover preview could not be validated: ${error.message}`);
        }
      }
    } catch (error) {
      addIssue(issues, "error", relative, `Image could not be validated: ${error.message}`);
    }
  }

  const checksumsFile = path.join(packageDir, "checksums.json");
  if (!fileSet.has("checksums.json")) {
    addIssue(issues, "error", "checksums.json", "Checksum manifest is missing.");
    return;
  }
  let checksums;
  try {
    checksums = JSON.parse(await readFile(checksumsFile, "utf8"));
  } catch {
    addIssue(issues, "error", "checksums.json", "Checksum manifest is invalid JSON.");
    return;
  }
  const checkableFiles = allFiles.filter((file) => file !== "checksums.json");
  checkableFiles.forEach((file) => {
    if (typeof checksums[file] !== "string" || !/^[a-f0-9]{64}$/i.test(checksums[file])) {
      addIssue(issues, "error", file, "File has no valid SHA-256 checksum.");
    }
  });
  for (const [relative, checksum] of Object.entries(checksums)) {
    if (!fileSet.has(relative) || relative === "checksums.json") {
      addIssue(issues, "error", relative, "Checksum references a missing or self-referential file.");
      continue;
    }
    try {
      const file = await resolvePackageFile(packageDir, relative);
      const actual = createHash("sha256").update(await readFile(file)).digest("hex");
      if (actual !== checksum.toLowerCase()) {
        addIssue(issues, "error", relative, "SHA-256 checksum does not match.");
      }
    } catch (error) {
      addIssue(issues, "error", relative, error.message);
    }
  }
}

export async function validateBookPackage(packageDir, inputManifest) {
  const issues = [];
  let manifest = inputManifest;
  if (!manifest) {
    try {
      manifest = JSON.parse(await readFile(path.join(packageDir, "manifest.json"), "utf8"));
    } catch (error) {
      return [{ severity: "error", path: "manifest.json", message: `Could not read manifest: ${error.message}` }];
    }
  }
  const parsed = BookPackageManifestSchema.safeParse(manifest);
  if (!parsed.success) {
    parsed.error.issues.forEach((issue) =>
      addIssue(issues, "error", issue.path.join("."), issue.message),
    );
    return issues;
  }
  validateSemantics(parsed.data, issues);
  if (issues.some((issue) => issue.severity === "error")) return issues;
  await validateFiles(packageDir, parsed.data, issues);
  return issues;
}

export async function createChecksums(packageDir) {
  const files = (await listFiles(packageDir))
    .filter((file) => file !== "checksums.json")
    .sort();
  const checksums = {};
  for (const relative of files) {
    const file = await resolvePackageFile(packageDir, relative);
    checksums[relative] = createHash("sha256")
      .update(await readFile(file))
      .digest("hex");
  }
  return checksums;
}

export function packageVariants(manifest) {
  return getVariants(manifest);
}
