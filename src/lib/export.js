import { createHash } from "node:crypto";
import {
  copyFile,
  mkdir,
  readdir,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { createChecksums, validateBookPackage } from "./validate.js";
import {
  fillPattern,
  generatePortraitPreview,
  generatePreview,
  resolveContainedFile,
} from "./art.js";
import { getVariants } from "./variants.js";
import { projectDirectory, resolveSourceFolder } from "./project.js";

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
    ...(project.artSource?.portraitSourcePattern
      ? {
          portraitArt: {
            preview: "covers/portraits/{variant}.webp",
            print: "art/print/{variant}/portrait.jpg",
          },
        }
      : {}),
    pages: project.pages.map((page) => ({
      id: page.id,
      number: page.number,
      storyText: page.storyText ?? "",
      art: "art/preview/{variant}/{page}.webp",
      printArt: "art/print/{variant}/{page}.jpg",
      lines: page.lines,
    })),
    build: {
      builderVersion: "0.1.0",
      version,
      createdAt,
      contentHash,
    },
  };
}

async function writeProjectFonts(project, packageDirectory, projectRoot) {
  const fonts = [];
  for (const font of project.fonts ?? []) {
    if (!/^[a-z][a-z0-9_-]*$/i.test(font.id)) {
      throw new Error(`Font ID "${font.id}" contains unsupported path characters.`);
    }
    const output = { id: font.id, family: font.family, web: null, print: null };
    for (const format of ["web", "print"]) {
      const sourcePath = font[format];
      if (!sourcePath) continue;
      const source = path.resolve(projectRoot, sourcePath);
      if (!source.startsWith(`${projectRoot}${path.sep}`)) {
        throw new Error(`Font path escapes project workspace: ${sourcePath}`);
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

async function writeCoverAssets(project, packageDirectory, sourceFolder) {
  const coverSource = project.artSource?.coverSource;
  if (!coverSource) throw new Error("Set a cover image source before exporting.");
  const coverFile = await resolveContainedFile(sourceFolder, coverSource);
  const coverDestination = path.join(packageDirectory, "covers", "cover.webp");
  await generatePreview(project, coverFile, coverDestination);

  const galleryImages = [];
  for (const pageNumber of project.artSource?.galleryPageNumbers ?? []) {
    const page = project.pages.find((item) => item.number === pageNumber);
    if (!page) throw new Error(`Gallery page ${pageNumber} does not exist.`);
    const relative = fillPattern(
      project.artSource.sourcePattern,
      {
        variant: getVariants(project)[0].key,
        page: page.number,
      },
    );
    const source = await resolveContainedFile(sourceFolder, relative);
    const src = `covers/page-${page.number}.webp`;
    await generatePreview(project, source, path.join(packageDirectory, src));
    galleryImages.push({
      src,
      alt: `Illustration from ${project.project.title}, page ${page.number}`,
    });
  }
  return { coverImage: "covers/cover.webp", galleryImages };
}

export async function exportBookPackage(project, { version } = {}) {
  const projectRoot = projectDirectory(project.project.slug);
  const sourceFolder = await resolveSourceFolder(project);
  const variants = getVariants(project);
  if (
    !Array.isArray(project.pages) ||
    !project.pages.length ||
    project.pages.some(
      (page) => !Number.isSafeInteger(page.number) || page.number < 1,
    )
  ) {
    throw new Error("Every page must have a positive integer page number.");
  }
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
  const name = `${project.project.slug}-v${exportVersion}`;
  const packageDirectory = path.join(exportsRoot, name);
  await mkdir(packageDirectory, { recursive: false });

  try {
    for (const { key } of variants) {
      for (const page of project.pages) {
        const sourceRelative = fillPattern(
          project.artSource?.sourcePattern ?? "{variant}/{variant}/{page}.jpg",
          { variant: key, page: page.number },
        );
        const source = await resolveContainedFile(sourceFolder, sourceRelative);
        const preview = path.join(
          packageDirectory,
          "art",
          "preview",
          key,
          `${page.number}.webp`,
        );
        await generatePreview(project, source, preview);

        const print = path.join(
          packageDirectory,
          "art",
          "print",
          key,
          `${page.number}.jpg`,
        );
        await mkdir(path.dirname(print), { recursive: true });
        await copyFile(source, print);
      }
      if (project.artSource?.portraitSourcePattern) {
        const portraitRelative = fillPattern(
          project.artSource.portraitSourcePattern,
          { variant: key },
        );
        const portraitSource = await resolveContainedFile(sourceFolder, portraitRelative);
        await generatePortraitPreview(
          portraitSource,
          path.join(packageDirectory, "covers", "portraits", `${key}.webp`),
        );
        const portraitPrint = path.join(
          packageDirectory,
          "art",
          "print",
          key,
          "portrait.jpg",
        );
        await mkdir(path.dirname(portraitPrint), { recursive: true });
        await copyFile(portraitSource, portraitPrint);
      }
    }

    const coverAssets = await writeCoverAssets(project, packageDirectory, sourceFolder);
    const fonts = await writeProjectFonts(project, packageDirectory, projectRoot);
    const metadata = {
      ...project.project,
      coverImage: coverAssets.coverImage,
      galleryImages: coverAssets.galleryImages,
    };
    await mkdir(path.join(packageDirectory, "report"), { recursive: true });
    await generateContactSheet(project, packageDirectory, variants[0].key);
    const baseManifest = makeManifest(
      { ...project, project: metadata, fonts },
      exportVersion,
      project.createdAt ?? "2026-01-01T00:00:00.000Z",
      "0".repeat(64),
    );
    const assetChecksums = await createChecksums(packageDirectory);
    const contentHash = digest(
      JSON.stringify({
        ...baseManifest,
        build: { builderVersion: "0.1.0", version: exportVersion },
        assets: assetChecksums,
      }),
    );
    const manifest = makeManifest(
      { ...project, project: metadata, fonts },
      exportVersion,
      project.createdAt ?? "2026-01-01T00:00:00.000Z",
      contentHash,
    );
    await writeFile(
      path.join(packageDirectory, "manifest.json"),
      `${JSON.stringify(manifest, null, 2)}\n`,
    );
    await writeFile(
      path.join(packageDirectory, "report", "validation.json"),
      `${JSON.stringify({ generatedAt: manifest.build.createdAt, issues: [] }, null, 2)}\n`,
    );
    await writeFile(
      path.join(packageDirectory, "checksums.json"),
      `${JSON.stringify(await createChecksums(packageDirectory), null, 2)}\n`,
    );

    const issues = await validateBookPackage(packageDirectory);
    await writeFile(
      path.join(packageDirectory, "report", "validation.json"),
      `${JSON.stringify({ generatedAt: manifest.build.createdAt, issues }, null, 2)}\n`,
    );
    await writeFile(
      path.join(packageDirectory, "checksums.json"),
      `${JSON.stringify(await createChecksums(packageDirectory), null, 2)}\n`,
    );
    const finalIssues = await validateBookPackage(packageDirectory);
    if (finalIssues.some((issue) => issue.severity === "error")) {
      const details = finalIssues
        .map((issue) => `${issue.path}: ${issue.message}`)
        .join("\n");
      throw new Error(`Package validation failed:\n${details}`);
    }
    return { directory: packageDirectory, manifest, issues: finalIssues };
  } catch (error) {
    const { rm } = await import("node:fs/promises");
    await rm(packageDirectory, { recursive: true, force: true });
    throw error;
  }
}

export async function publishBookPackage(packageDirectory, options = {}) {
  if (options.adapter === "firebase") {
    throw new Error("Not implemented: Firebase is not configured yet");
  }
  if (options.adapter !== "local") {
    throw new Error("Choose a supported publish adapter: local or firebase.");
  }
  const { readBuilderConfig, PROJECT_ROOT } = await import("./project.js");
  const config = await readBuilderConfig();
  const storefrontRoot = config.storefrontRoot;
  if (!storefrontRoot) throw new Error("Set storefrontRoot in builder.config.json before local publishing.");
  const { spawn } = await import("node:child_process");
  const importer = path.resolve(storefrontRoot, "scripts", "import-book-package.mjs");
  const absolutePackage = path.resolve(packageDirectory);
  const command = process.execPath;
  await new Promise((resolve, reject) => {
    const child = spawn(command, [importer, absolutePackage], {
      cwd: storefrontRoot,
      stdio: "inherit",
      shell: false,
    });
    child.once("error", reject);
    child.once("exit", (code) =>
      code === 0 ? resolve() : reject(new Error(`Storefront importer exited with status ${code}.`)),
    );
  });
  return { adapter: "local", packageDirectory: absolutePackage, projectRoot: PROJECT_ROOT };
}

export async function generateContactSheet(project, packageDirectory, variant) {
  const columns = Math.min(3, project.pages.length);
  const rows = Math.ceil(project.pages.length / columns);
  const cellWidth = 480;
  const cellHeight = 300;
  const cells = [];
  for (const [index, page] of project.pages.entries()) {
    const pageFile = path.join(
      packageDirectory,
      "art",
      "preview",
      variant,
      `${page.number}.webp`,
    );
    const label = Buffer.from(
      `<svg width="${cellWidth}" height="38"><rect width="100%" height="100%" fill="#f4edf7"/><text x="14" y="26" font-family="sans-serif" font-size="16" fill="#24152e">Page ${page.number}</text></svg>`,
    );
    const thumbnail = await sharp(pageFile)
      .resize(cellWidth - 24, cellHeight - 52, { fit: "contain" })
      .png()
      .toBuffer();
    const cell = await sharp({
      create: {
        width: cellWidth,
        height: cellHeight,
        channels: 4,
        background: "#ffffff",
      },
    })
      .composite([
        { input: label, left: 0, top: 0 },
        { input: thumbnail, left: 12, top: 44 },
      ])
      .png()
      .toBuffer();
    cells.push({
      input: cell,
      left: (index % columns) * cellWidth,
      top: Math.floor(index / columns) * cellHeight,
    });
  }
  const destination = path.join(packageDirectory, "report", "contact-sheet.webp");
  await sharp({
    create: {
      width: columns * cellWidth,
      height: rows * cellHeight,
      channels: 4,
      background: "#ffffff",
    },
  })
    .composite(cells)
    .webp({ quality: 88, effort: 5 })
    .toFile(destination);
  return destination;
}

