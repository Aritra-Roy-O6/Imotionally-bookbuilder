import { createHash } from "node:crypto";
import { access, mkdir, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import express from "express";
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
      nameField: { minLength: 2, maxLength: 30, pattern: "^[A-Za-z]+$", casing: "none" },
      choices: ["appearance"],
    }],
    choices: {
      appearance: { label: "Appearance", options: [{ id: "default", label: "Default", code: "A1" }] },
    },
    variants: { keyOrder: ["appearance"], separator: "_" },
    pages: [{
      id: "page-1",
      number: 1,
      lines: [{
        id: "line-1",
        template: "{{c1.name}}",
        fontId: "serif",
        boxPt: { x: 64, y: 64, w: 500, h: 32 },
        align: "left",
        valign: "top",
        sizePt: 24,
        lineHeightPt: 28,
        color: "#000000",
      }],
    }],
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

app.get("/api/projects/:slug/file", (request, response) =>
  serveWorkspaceFile(request, response).catch((error) => jsonError(response, error, 404)),
);

app.post("/api/projects/:slug/upload", async (request, response) => {
  try {
    const slug = validateSlug(request.params.slug);
    const name = path.basename(String(request.body?.name ?? ""));
    const data = request.body?.data;
    const folder = request.body?.folder;
    const extension = path.extname(name).toLowerCase();
    if (!name || !/^[a-zA-Z0-9._-]{1,120}$/.test(name) || ![".woff", ".woff2", ".ttf", ".otf", ".png", ".jpg", ".jpeg", ".webp"].includes(extension)) {
      throw new Error("Choose a supported font or image file.");
    }
    if (typeof data !== "string" || data.length > 16 * 1024 * 1024) {
      throw new Error("Uploaded file must be smaller than 12 MB.");
    }
    const relativeFolder = folder === "fonts" ? "source/fonts" : "source/reference";
    const root = projectDirectory(slug);
    const destination = resolveInside(root, `${relativeFolder}/${name}`);
    const bytes = Buffer.from(data, "base64");
    if (!bytes.length || bytes.length > 12 * 1024 * 1024) {
      throw new Error("Uploaded file must be smaller than 12 MB.");
    }
    await mkdir(path.dirname(destination), { recursive: true });
    const temporary = `${destination}.tmp`;
    await writeFile(temporary, bytes);
    await rename(temporary, destination);
    response.status(201).json({
      path: path.relative(root, destination).replaceAll("\\", "/"),
      bytes: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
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

app.post("/api/projects/:slug/publish/firebase", async (_request, response) => {
  try {
    await publishBookPackage("", { adapter: "firebase" });
    response.json({ published: true });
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
