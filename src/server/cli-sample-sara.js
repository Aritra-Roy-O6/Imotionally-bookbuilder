import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { exportBookPackage } from "../lib/export.js";
import { importProjectPreviews, scanProjectArt } from "../lib/art.js";
import {
  CONFIG_PATH,
  PROJECT_ROOT,
  createProject,
  projectDirectory,
  saveProject,
} from "../lib/project.js";

const sourceFolder = process.argv[2];
if (!sourceFolder) {
  process.stderr.write(
    "Usage: npm run sample:sara -- <folder-containing-H1-variant-art> [storefront-root]\n",
  );
  process.exitCode = 2;
} else {
  const absoluteSource = path.resolve(sourceFolder);
  const storefrontRoot = path.resolve(
    process.argv[3] ?? path.resolve(absoluteSource, "..", ".."),
  );
  let config = { allowedSourceRoots: [] };
  try {
    config = JSON.parse(await readFile(CONFIG_PATH, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  config.storefrontRoot = storefrontRoot;
  const roots = new Set((config.allowedSourceRoots ?? []).map((entry) => path.resolve(PROJECT_ROOT, entry)));
  roots.add(absoluteSource);
  config.allowedSourceRoots = [...roots];
  await writeFile(CONFIG_PATH, `${JSON.stringify(config, null, 2)}\n`);

  const project = JSON.parse(
    await readFile(path.join(PROJECT_ROOT, "samples", "sara", "project.json"), "utf8"),
  );
  project.artSource.sourceFolder = absoluteSource;
  project.artSource.coverSource = "CoverBook.jpg";
  project.artSource.galleryPageNumbers = [1, 2, 3];
  project.createdAt = "2026-12-25T00:00:00.000Z";

  await mkdir(projectDirectory(project.project.slug), { recursive: true });
  try {
    await createProject(project);
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    await saveProject(project.project.slug, project);
  }
  const savedProject = await import("../lib/project.js").then(({ readProject }) =>
    readProject(project.project.slug),
  );
  const artMatrix = await scanProjectArt(savedProject);
  const imported = await importProjectPreviews(savedProject, artMatrix);

  const result = await exportBookPackage(project);
  process.stdout.write(
    `Created Sara package ${result.manifest.build.version} at ${result.directory}\n`,
  );
  process.stdout.write(`Opened editable project workspace for ${project.project.slug} (${imported.length} previews generated).\n`);
  if (result.issues.length) process.stdout.write(`${JSON.stringify(result.issues, null, 2)}\n`);
}
