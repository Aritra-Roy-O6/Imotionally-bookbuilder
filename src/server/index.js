import { createHash } from "node:crypto";
import { access, mkdir, readFile, readdir, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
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
  getConfiguredFile,
  importProjectPreviews,
  resolveContainedFile,
  scanProjectArt,
  validateFontCoverage,
} from "../lib/art.js";
import { exportBookPackage, publishBookPackage } from "../lib/export.js";
import { validateBookPackage } from "../lib/validate.js";
import { getVariants } from "../lib/variants.js";

const app = express();
const port = Number(process.env.PORT ?? 4177);
app.disable("x-powered-by");
app.use(express.json({ limit: "20mb" }));
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 12 * 1024 * 1024, files: 10 },
});

function jsonError(response, error, status = 400) {
  response.status(status).json({
    error: error instanceof Error ? error.message : "The builder request failed.",
  });
}

function emptyProject(slug) {
  return {
    schemaVersion: 1,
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
    fonts: [{ id: "serif", family: "serif", web: null, print: null }],
    characters: [{
      id: "c1",
      label: "Child",
      gender: "child",
      spectacled: false,
      nameField: { minLength: 2, maxLength: 30, pattern: "^[A-Za-z]+$", casing: "none" },
      choices: ["hairColor", "skinColor", "hairstyles", "facialHair", "spectacles"],
    }],
    choices: {
      hairColor: { label: "Hair colour", options: [{ id: "default", label: "Default", code: "A1", swatch: "#ffffff" }] },
      skinColor: { label: "Skin colour", options: [{ id: "default", label: "Default", code: "A1", swatch: "#ffffff" }] },
      hairstyles: { label: "Hairstyles", options: [{ id: "default", label: "Default", code: "A1" }] },
      facialHair: { label: "Facial hair", options: [{ id: "none", label: "None", code: "F1" }] },
      spectacles: { label: "Spectacles", options: [{ id: "no", label: "No", code: "S0" }, { id: "yes", label: "Yes", code: "S1" }] },
    },
    variants: { keyOrder: ["skinColor", "hairColor", "hairstyles", "facialHair"], separator: "_" },
    pages: [],
    artSource: {
      sourceFolder: "source/art/original",
      sourcePattern: "{variant}/{variant}/{page}.jpg",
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

async function seedDemoProjects() {
  const saraDirectory = projectDirectory("sara-and-the-little-fairy");
  try {
    await stat(saraDirectory);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    try {
      const sample = JSON.parse(await readFile(path.join(PROJECT_ROOT, "samples", "sara", "project.json"), "utf8"));
      await createProject(sample);
    } catch (seedError) {
      if (seedError.code !== "ENOENT" && seedError.code !== "EEXIST") throw seedError;
    }
  }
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
    const fonts = entries
      .filter((entry) => entry.isFile() && /\.(woff2?|ttf|otf)$/i.test(entry.name))
      .map((entry, index) => {
        const name = entry.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim();
        const family = name || `Font ${index + 1}`;
        return {
          id: `public-font-${index + 1}`,
          family,
          file: `/public/fonts/${encodeURIComponent(entry.name)}`,
        };
      });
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
    const name = path.basename(file.originalname);
    if (!/^[a-zA-Z0-9._-]{1,120}$/.test(name)) throw new Error("Choose a file with a simple name.");
    const extension = path.extname(name).toLowerCase();
    if (![".woff", ".woff2", ".ttf", ".otf", ".png", ".jpg", ".jpeg", ".webp"].includes(extension)) {
      throw new Error("Choose a supported font or image file.");
    }
    const folder = String(request.body.folder ?? "reference");
    const relativeFolder = folder === "fonts" ? "source/fonts" : "source/reference";
    const root = projectDirectory(slug);
    const destination = resolveInside(root, `${relativeFolder}/${name}`);
    await mkdir(path.dirname(destination), { recursive: true });
    await writeFile(destination, file.buffer);
    response.status(201).json({
      path: path.relative(root, destination).replaceAll("\\", "/"),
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
    const metadata = await sharp(file.buffer).metadata();
    if (!metadata.width || !metadata.height) throw new Error("The cover image is invalid.");
    const root = projectDirectory(slug);
    const project = await readProject(slug);
    const relative = `source/art/original/covers/${side === "back" ? "back-" : ""}cover.webp`;
    const destination = resolveInside(root, relative);
    await mkdir(path.dirname(destination), { recursive: true });
    await sharp(file.buffer).webp({ quality: 88 }).toFile(destination);
    if (side === "back") {
      project.project.coverBackImage = "covers/back-cover.webp";
      project.artSource.coverBackSource = "covers/back-cover.webp";
    } else {
      project.project.coverImage = "covers/cover.webp";
      project.artSource.coverSource = "covers/cover.webp";
    }
    await saveProject(slug, project);
    response.status(201).json({ path: relative, width: metadata.width, height: metadata.height });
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
    const pageNumber = Number(request.body.page);
    if (!/^[A-Za-z0-9_-]{1,200}$/.test(variant)) throw new Error("The page variant key is invalid.");
    if (!Number.isSafeInteger(pageNumber) || pageNumber < 1) throw new Error("The page number is invalid.");

    const metadata = await sharp(file.buffer).metadata();
    if (!metadata.width || !metadata.height) throw new Error("The page image is invalid.");
    const project = await readProject(slug);
    if (!project.artSource?.sourceFolder) project.artSource = { ...(project.artSource ?? {}), sourceFolder: "source/art/original" };
    if (!project.artSource.sourcePattern) project.artSource.sourcePattern = "{variant}/{variant}/{page}.jpg";

    const isFirstSizedImage = project.artSource?.canvasSizeSource !== "first-upload";
    if (isFirstSizedImage) {
      project.canvas.widthPx = metadata.width;
      project.canvas.heightPx = metadata.height;
      project.canvas.widthPt = 1280;
      project.canvas.heightPt = Number(((1280 * metadata.height) / metadata.width).toFixed(3));
      project.artSource.canvasSizeSource = "first-upload";
    } else if (metadata.width !== project.canvas.widthPx || metadata.height !== project.canvas.heightPx) {
      throw new Error(`Page size mismatch: every page must be ${project.canvas.widthPx} by ${project.canvas.heightPx}px.`);
    }

    const root = projectDirectory(slug);
    const relative = `source/art/original/${variant}/${variant}/${pageNumber}.jpg`;
    const destination = resolveInside(root, relative);
    await mkdir(path.dirname(destination), { recursive: true });
    await sharp(file.buffer).jpeg({ quality: 92 }).toFile(destination);
    await saveProject(slug, project);
    response.status(201).json({
      path: relative,
      width: metadata.width,
      height: metadata.height,
      canvas: project.canvas,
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
      ...(await compareImages(reference, preview, project.canvas)),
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

app.post("/api/projects/:slug/publish", async (request, response) => {
  try {
    const project = await readProject(request.params.slug);
    const packageName = path.basename(String(request.body?.packageName ?? ""));
    const packageDirectory = resolveInside(
      path.join(projectDirectory(project.project.slug), "exports"),
      packageName,
    );
    await access(packageDirectory);
    const result = await publishBookPackage(packageDirectory, { adapter: "local" });
    response.json(result);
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

seedDemoProjects()
  .catch((error) => process.stderr.write(`Demo seed warning: ${error.message}\n`))
  .finally(() => {
    app.listen(port, "127.0.0.1", () => {
      process.stdout.write(`Book Builder listening at http://127.0.0.1:${port}\n`);
    });
  });
