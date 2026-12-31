import { createHash } from "node:crypto";
import { access, mkdir, readFile, readdir, realpath, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import express from "express";
import multer from "multer";
import sharp from "sharp";
import {
  BUILDER_VERSION,
  PROJECT_ROOT,
  WORKSPACE_ROOT,
  createProject,
  projectDirectory,
  readProject,
  resolveInside,
  saveProject,
  validateSlug,
} from "../lib/project.js";
import {
  compareImages,
  createPageCanvas,
  getConfiguredFile,
  importProjectPreviews,
  resolveContainedFile,
  scanProjectArt,
  validateFontCoverage,
} from "../lib/art.js";
import { exportBookPackage, publishBookPackage } from "../lib/export.js";
import { validateBookPackage, validatePage } from "../lib/validate.js";
import { getVariants } from "../lib/variants.js";

const app = express();
const port = Number(process.env.PORT ?? 4177);
app.disable("x-powered-by");
app.use("/lib", express.static(path.join(PROJECT_ROOT, "src", "lib")));
app.use(express.json({ limit: "20mb" }));
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024, files: 10 },
});

function jsonError(response, error, status = 400) {
  response.status(status).json({
    error: error instanceof Error ? error.message : "The builder request failed.",
  });
}

async function orientedDimensions(bytes) {
  const { info } = await sharp(bytes).rotate().toBuffer({ resolveWithObject: true });
  if (!info.width || !info.height) throw new Error("The image is invalid.");
  return { width: info.width, height: info.height };
}

function emptyProject(slug) {
  return {
    schemaVersion: 1,
    targetPageCount: 10,
    project: {
      id: `book-${slug}`,
      slug,
      title: "Untitled book",
      titleTemplate: "{{c1.name}} and the story",
      description: "A personalized storybook.",
      ageGroup: "Ages 3–7",
      theme: "Story",
      occasions: [],
      isNew: false,
      trending: false,
      formats: { softcover: { pricePaise: 0, enabled: true } },
      coverColors: [{ id: "default", label: "Default", color: "#ffffff" }],
      coverImage: "covers/cover.webp",
      galleryImages: [],
    },
    canvas: {
      kind: "spread",
      widthPx: 2560,
      heightPx: 1280,
      widthPt: 1280,
      heightPt: 640,
      safeMarginPt: 32,
    },
    fonts: [],
    characters: [{
      id: "c1",
      label: "Child",
      gender: "child",
      spectacled: false,
      nameField: { minLength: 2, maxLength: 10, pattern: "^[\\p{L} '\\-]+$", casing: "none" },
      choices: ["hairColor", "skinColor", "hairstyles", "spectacles"],
    }],
    choices: {
      hairColor: { label: "Hair colour", options: [{ id: "default", label: "Default", code: "A1", swatch: "#ffffff" }] },
      skinColor: { label: "Skin colour", options: [{ id: "default", label: "Default", code: "A1", swatch: "#ffffff" }] },
      hairstyles: { label: "Hairstyles", options: [{ id: "default", label: "Default", code: "A1" }] },
      spectacles: { label: "Spectacles", options: [{ id: "no", label: "No", code: "S0" }, { id: "yes", label: "Yes", code: "S1" }] },
    },
    variants: { keyOrder: ["skinColor", "hairColor", "hairstyles"], separator: "_" },
    pages: [{
      id: "page-dedication",
      number: 1,
      type: "dedication",
      characterIds: [],
      artVariants: {},
      printArtVariants: {},
      lines: [],
      storyText: "",
    }],
    artSource: {
      sourceFolder: "source/art/original",
      sourcePattern: "{variant}/{variant}/{pageId}.jpg",
      maxPreviewWidth: 2560,
      galleryPageNumbers: [],
    },
  };
}

async function listProjects() {
  await mkdir(WORKSPACE_ROOT, { recursive: true });
  const entries = await import("node:fs/promises").then(({ readdir }) => readdir(WORKSPACE_ROOT, { withFileTypes: true }));
  const projects = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(entry.name)) continue;
    try {
      const project = await readProject(entry.name);
      projects.push({
        slug: project.project.slug,
        title: project.project.title,
        updatedAt: project.updatedAt ?? project.createdAt ?? "",
      });
    } catch {
      continue;
    }
  }
  return projects.sort((a, b) => a.slug.localeCompare(b.slug));
}

async function serveWorkspaceFile(request, response) {
  const slug = validateSlug(request.params.slug);
  const root = projectDirectory(slug);
  const relative = request.query.path;
  const file = resolveInside(root, relative);
  const actualRoot = await realpath(root);
  const actualFile = await realpath(file);
  if (!actualFile.startsWith(`${actualRoot}${path.sep}`)) {
    throw new Error("Requested file is outside the project workspace.");
  }
  const mime = {
    ".json": "application/json",
    ".webp": "image/webp",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".ttf": "font/ttf",
    ".otf": "font/otf",
  }[path.extname(actualFile).toLowerCase()] ?? "application/octet-stream";
  response.set("Cache-Control", "no-store");
  response.type(mime).sendFile(actualFile);
}

app.get("/api/projects", async (_request, response) => {
  try {
    response.json(await listProjects());
  } catch (error) {
    jsonError(response, error, 500);
  }
});

app.post("/api/projects", async (request, response) => {
  try {
    const slug = validateSlug(request.body?.project?.slug);
    const project = await createProject(request.body ?? emptyProject(slug));
    response.status(201).json(project);
  } catch (error) {
    jsonError(response, error);
  }
});

app.get("/api/projects/:slug", async (request, response) => {
  try {
    response.json(await readProject(request.params.slug));
  } catch (error) {
    jsonError(response, error, error.code === "ENOENT" ? 404 : 400);
  }
});

app.put("/api/projects/:slug", async (request, response) => {
  try {
    const project = {
      ...request.body,
      updatedAt: new Date().toISOString(),
    };
    response.json(await saveProject(request.params.slug, project));
  } catch (error) {
    jsonError(response, error);
  }
});

app.delete("/api/projects/:slug", async (request, response) => {
  try {
    const slug = validateSlug(request.params.slug);
    await rm(projectDirectory(slug), { recursive: true, force: true });
    response.json({ deleted: slug });
  } catch (error) {
    jsonError(response, error, 400);
  }
});

app.get("/api/projects/:slug/file", (request, response) =>
  serveWorkspaceFile(request, response).catch((error) => jsonError(response, error, 404)),
);

app.get("/api/fonts", async (_request, response) => {
  try {
    const fontsDirectory = path.join(PROJECT_ROOT, "public", "fonts");
    await mkdir(fontsDirectory, { recursive: true });
    const entries = await readdir(fontsDirectory, { withFileTypes: true });
    const grouped = new Map();
    for (const entry of entries.filter((entry) => entry.isFile() && /\.(woff2?|ttf|otf)$/i.test(entry.name))) {
      const stem = entry.name.replace(/\.[^.]+$/, "");
      const id = stem.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      if (!id) continue;
      const family = stem.replace(/[-_]+/g, " ").trim();
      const file = `/public/fonts/${encodeURIComponent(entry.name)}`;
      const value = grouped.get(id) ?? { id, family, web: null, print: null, file };
      const storedFile = `public/fonts/${entry.name}`;
      if (/\.woff2?$/.test(entry.name)) value.web = storedFile;
      else value.print = storedFile;
      if (!value.file || /\.woff2?$/.test(entry.name)) value.file = file;
      grouped.set(id, value);
    }
    const fonts = [...grouped.values()].map((entry) => ({
      id: entry.id,
      family: entry.family,
      web: entry.web ?? entry.print ?? null,
      print: entry.print ?? entry.web ?? null,
      file: entry.file,
    }));
    response.json(fonts);
  } catch (error) {
    jsonError(response, error, 500);
  }
});

app.post("/api/projects/:slug/upload", upload.single("file"), async (request, response) => {
  try {
    const slug = validateSlug(request.params.slug);
    const file = request.file;
    if (!file) throw new Error("Choose a file to upload.");
    const original = path.basename(file.originalname);
    const extension = path.extname(original).toLowerCase();
    const base = path.basename(original, extension).replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-|-$/g, "") || "file";
    const name = `${base}-${Date.now().toString(36)}-${Math.random().toString(16).slice(2, 8)}${extension}`;
    if (!/^[a-zA-Z0-9._-]{1,120}$/.test(name)) throw new Error("Choose a file with a simple name.");
    if (![".woff", ".woff2", ".ttf", ".otf", ".png", ".jpg", ".jpeg", ".webp"].includes(extension)) {
      throw new Error("Choose a supported font or image file.");
    }
    const folder = String(request.body.folder ?? "reference");
    const relativeFolder = folder === "fonts" ? "source/fonts" : "source/reference";
    const root = projectDirectory(slug);
    const destination = resolveInside(root, `${relativeFolder}/${name}`);
    await mkdir(path.dirname(destination), { recursive: true });
    await writeFile(destination, file.buffer);
    const dimensions = [".png", ".jpg", ".jpeg", ".webp"].includes(extension)
      ? await orientedDimensions(file.buffer)
      : null;
    response.status(201).json({
      path: path.relative(root, destination).replaceAll("\\", "/"),
      dimensions,
      bytes: file.buffer.length,
      sha256: createHash("sha256").update(file.buffer).digest("hex"),
    });
  } catch (error) {
    jsonError(response, error);
  }
});

app.post("/api/projects/:slug/cover-upload", upload.single("file"), async (request, response) => {
  try {
    const slug = validateSlug(request.params.slug);
    const file = request.file;
    if (!file) throw new Error("Choose a cover image.");
    const side = request.body.side === "back" ? "back" : "front";
    const dimensions = await orientedDimensions(file.buffer);
    const root = projectDirectory(slug);
    const project = await readProject(slug);
    const extension = path.extname(file.originalname).toLowerCase() || ".jpg";
    const relative = `source/art/original/covers/${side === "back" ? "back-" : ""}cover${extension}`;
    const destination = resolveInside(root, relative);
    await mkdir(path.dirname(destination), { recursive: true });
    await writeFile(destination, file.buffer);
    if (side === "back") {
      project.project.coverBackImage = "covers/back-cover.webp";
      project.artSource.coverBackSource = relative;
      project.coverDimensions ??= {};
      project.coverDimensions.back = dimensions;
    } else {
      project.project.coverImage = "covers/cover.webp";
      project.artSource.coverSource = relative;
      project.coverDimensions ??= {};
      project.coverDimensions.front = dimensions;
    }
    await saveProject(slug, project);
    response.status(201).json({ path: relative, ...dimensions });
  } catch (error) {
    jsonError(response, error);
  }
});

app.post("/api/projects/:slug/page-upload", upload.single("file"), async (request, response) => {
  try {
    const slug = validateSlug(request.params.slug);
    const file = request.file;
    if (!file) throw new Error("Choose a page image.");
    const variant = String(request.body.variant ?? "").trim();
    const pageId = String(request.body.pageId ?? "").trim();
    const pageNumber = Number(request.body.page);
    if (!/^[A-Za-z0-9_-]{1,200}$/.test(variant)) throw new Error("The page variant key is invalid.");
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(pageId)) throw new Error("The page id is invalid.");
    if (!Number.isSafeInteger(pageNumber) || pageNumber < 1) throw new Error("The page number is invalid.");

    const dimensions = await orientedDimensions(file.buffer);
    const project = await readProject(slug);
    if (!project.artSource?.sourceFolder) project.artSource = { ...(project.artSource ?? {}), sourceFolder: "source/art/original" };
    if (!project.artSource.sourcePattern) project.artSource.sourcePattern = "{variant}/{variant}/{pageId}.jpg";

    let pageRecord = project.pages?.find((item) => item.id === pageId);
    if (!pageRecord) {
      const characterIds = String(request.body.characterIds ?? "").split(",").filter(Boolean);
      const knownCharacterIds = new Set((project.characters ?? []).map(({ id }) => id));
      if (characterIds.some((id) => !knownCharacterIds.has(id))) {
        throw new Error("The page contains an unknown character.");
      }
      pageRecord = {
        id: pageId,
        number: pageNumber,
        type: "story",
        characterIds,
        artVariants: {},
        printArtVariants: {},
        lines: [],
        storyText: "",
      };
      project.pages ??= [];
      project.pages.push(pageRecord);
    }
    let pageCanvas = pageRecord.canvas ?? createPageCanvas(dimensions, project.canvas);
    if (pageRecord) {
      pageRecord.canvas ??= pageCanvas;
      pageRecord.artDimensions ??= {};
      pageRecord.artDimensions[variant] = dimensions;
    }
    const root = projectDirectory(slug);
    const extension = path.extname(file.originalname).toLowerCase() || ".jpg";
    const relative = `source/art/original/${variant}/${variant}/${pageId}${extension}`;
    const destination = resolveInside(root, relative);
    pageRecord.artVariants ??= {};
    pageRecord.printArtVariants ??= {};
    pageRecord.artVariants[variant] = relative;
    pageRecord.printArtVariants[variant] = relative;
    if (!project.artSource.sourceDimensions) {
      project.artSource.sourceDimensions = dimensions;
      project.artSource.canvasSizeSource = "first-upload";
      project.canvas = pageCanvas;
    }

    await mkdir(path.dirname(destination), { recursive: true });
    await writeFile(destination, file.buffer);
    await saveProject(slug, project);
    response.status(201).json({
      path: relative,
      ...dimensions,
      canvas: pageCanvas,
    });
  } catch (error) {
    jsonError(response, error);
  }
});

app.post("/api/projects/:slug/font-coverage", async (request, response) => {
  try {
    const root = projectDirectory(request.params.slug);
    const file = resolveInside(root, request.body?.path);
    const actualRoot = await realpath(root);
    const actualFile = await realpath(file);
    if (!actualFile.startsWith(`${actualRoot}${path.sep}`)) {
      throw new Error("Font file is outside the project workspace.");
    }
    response.json(await validateFontCoverage(actualFile));
  } catch (error) {
    jsonError(response, error);
  }
});

app.post("/api/projects/:slug/scan", async (request, response) => {
  try {
    const project = await readProject(request.params.slug);
    const matrix = await scanProjectArt(project);
    response.json({
      variants: new Set(matrix.map(({ variant }) => variant)).size,
      pages: project.pages.length,
      matrix,
    });
  } catch (error) {
    jsonError(response, error);
  }
});

app.post("/api/projects/:slug/import-art", async (request, response) => {
  try {
    const project = await readProject(request.params.slug);
    const matrix = await scanProjectArt(project);
    const imported = await importProjectPreviews(project, matrix);
    response.json({ imported });
  } catch (error) {
    jsonError(response, error);
  }
});

app.post("/api/projects/:slug/compare-reference", async (request, response) => {
  try {
    const slug = validateSlug(request.params.slug);
    const project = await readProject(slug);
    const { variant, pageNumber } = request.body ?? {};
    const variantExists = getVariants(project).some((entry) => entry.key === variant);
    const page = project.pages.find((entry) => entry.number === pageNumber);
    if (!variantExists || !page) {
      throw new Error("Choose a valid variant and page to compare.");
    }
    if (!project.artSource?.referenceImage) {
      throw new Error("Upload a reference image before running the comparison.");
    }
    const reference = await getConfiguredFile(
      project,
      project.artSource.referenceImage,
    );
    const preview = await resolveContainedFile(
      projectDirectory(slug),
      `source/art/preview/${variant}/${page.number}.webp`,
    );
    response.json({
      variant,
      page: page.number,
      ...(await compareImages(
        reference,
        preview,
        project.pages.find((item) => item.id === row.pageId)?.canvas ?? project.canvas,
      )),
    });
  } catch (error) {
    jsonError(response, error);
  }
});

app.post("/api/projects/:slug/export", async (request, response) => {
  try {
    const project = await readProject(request.params.slug);
    const result = await exportBookPackage(project);
    response.status(201).json({
      directory: path.relative(PROJECT_ROOT, result.directory).replaceAll("\\", "/"),
      version: result.manifest.build.version,
      contentHash: result.manifest.build.contentHash,
      issues: result.issues,
    });
  } catch (error) {
    jsonError(response, error);
  }
});

app.post("/api/projects/:slug/validate", async (request, response) => {
  let packageDirectory;
  try {
    const project = await readProject(request.params.slug);
    const result = await exportBookPackage(project);
    packageDirectory = result.directory;
    response.json({ issues: result.issues });
  } catch (error) {
    jsonError(response, error);
  } finally {
    if (packageDirectory) {
      await rm(packageDirectory, { recursive: true, force: true });
    }
  }
});

app.post("/api/projects/:slug/validate-page", async (request, response) => {
  try {
    const project = await readProject(request.params.slug);
    response.json({ issues: validatePage(project, request.body?.pageId) });
  } catch (error) {
    jsonError(response, error);
  }
});

app.post("/api/projects/:slug/publish/firebase", async (request, response) => {
  try {
    const project = await readProject(request.params.slug);
    const packageName = path.basename(String(request.body?.packageName ?? ""));
    const packageDirectory = resolveInside(
      path.join(projectDirectory(project.project.slug), "exports"),
      packageName,
    );
    await access(packageDirectory);
    const result = await publishBookPackage(packageDirectory, { adapter: "firebase" });
    response.json(result);
  } catch (error) {
    jsonError(response, error, 501);
  }
});

app.post("/api/validate-package", async (request, response) => {
  try {
    const directory = path.resolve(PROJECT_ROOT, String(request.body?.directory ?? ""));
    if (!directory.startsWith(`${WORKSPACE_ROOT}${path.sep}`)) {
      throw new Error("Package validation is limited to the builder workspace.");
    }
    const issues = await validateBookPackage(directory);
    response.json({ issues });
  } catch (error) {
    jsonError(response, error);
  }
});

app.use("/public", express.static(path.join(PROJECT_ROOT, "public"), {
  dotfiles: "deny",
  maxAge: 0,
}));

app.use(express.static(path.join(PROJECT_ROOT, "src", "web"), {
  dotfiles: "deny",
  index: "index.html",
  maxAge: 0,
}));

app.use((error, _request, response, _next) => {
  jsonError(response, error, 500);
});

app.listen(port, "127.0.0.1", () => {
  process.stdout.write(`Book Builder listening at http://127.0.0.1:${port}\n`);
});
