import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const BUILDER_VERSION = "0.1.0";
export const PROJECT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
export const WORKSPACE_ROOT = path.join(PROJECT_ROOT, "workspace");
export const CONFIG_PATH = path.join(PROJECT_ROOT, "builder.config.json");

export function validateSlug(value) {
  if (typeof value !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)) {
    throw new Error("Project slug must use lowercase letters, numbers, and hyphens.");
  }
  return value;
}

export function resolveInside(base, relative) {
  if (
    typeof relative !== "string" ||
    !relative ||
    path.isAbsolute(relative) ||
    relative.split(/[\\/]+/).includes("..")
  ) {
    throw new Error("File path must be relative and remain inside its workspace.");
  }
  const resolved = path.resolve(base, relative);
  if (resolved !== base && !resolved.startsWith(`${base}${path.sep}`)) {
    throw new Error("File path escapes its workspace.");
  }
  return resolved;
}

export function projectDirectory(slug) {
  return path.join(WORKSPACE_ROOT, validateSlug(slug));
}

export async function readBuilderConfig() {
  try {
    return JSON.parse(await readFile(CONFIG_PATH, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return { allowedSourceRoots: [] };
    throw new Error(`Builder configuration is invalid: ${error.message}`);
  }
}

export async function resolveSourceFolder(project) {
  const configured = project.artSource?.sourceFolder;
  if (typeof configured !== "string" || !configured) {
    throw new Error("Set an art source folder before scanning or exporting.");
  }
  const projectRoot = projectDirectory(project.project.slug);
  const config = await readBuilderConfig();
  const allowedRoots = [projectRoot, ...(config.allowedSourceRoots ?? [])]
    .map((entry) => path.resolve(PROJECT_ROOT, entry));
  const candidate = path.isAbsolute(configured)
    ? path.resolve(configured)
    : path.resolve(projectRoot, configured);
  const allowed = allowedRoots.some(
    (root) => candidate === root || candidate.startsWith(`${root}${path.sep}`),
  );
  if (!allowed) {
    throw new Error("Art source folder must be inside the project workspace or a configured allowed source root.");
  }
  return candidate;
}

export async function readProject(slug) {
  const directory = projectDirectory(slug);
  const project = JSON.parse(await readFile(path.join(directory, "project.json"), "utf8"));
  if (project.project?.slug !== slug) {
    throw new Error("Project slug does not match its workspace directory.");
  }
  const firstCover = project.project?.coverColors?.[0];
  if (firstCover && project.artSource?.coverSource) {
    firstCover.frontImage ??= project.artSource.coverSource;
  }
  if (firstCover && project.artSource?.coverBackSource) {
    firstCover.backImage ??= project.artSource.coverBackSource;
  }
  return project;
}

export async function saveProject(slug, project) {
  validateSlug(slug);
  if (project?.project?.slug !== slug) {
    throw new Error("Project slug cannot be changed while saving.");
  }
  const directory = projectDirectory(slug);
  await mkdir(path.join(directory, "backups"), { recursive: true });
  const file = path.join(directory, "project.json");
  try {
    const current = await readFile(file);
    const backupName = `${Date.now()}-${Math.random().toString(16).slice(2)}.json`;
    const backup = path.join(directory, "backups", backupName);
    await writeFile(backup, current, { flag: "wx" });
    const { readdir, stat } = await import("node:fs/promises");
    const backups = await readdir(path.join(directory, "backups"));
    const items = await Promise.all(
      backups.map(async (name) => ({
        name,
        modified: (await stat(path.join(directory, "backups", name))).mtimeMs,
      })),
    );
    const sorted = items.sort((a, b) => b.modified - a.modified);
    await Promise.all(sorted.slice(10).map(({ name }) =>
      rm(path.join(directory, "backups", name), { force: true }),
    ));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const temporary = `${file}.tmp`;
  await writeFile(temporary, `${JSON.stringify(project, null, 2)}\n`);
  await rename(temporary, file);
  return project;
}

export async function createProject(project) {
  const slug = validateSlug(project?.project?.slug);
  const directory = projectDirectory(slug);
  await mkdir(WORKSPACE_ROOT, { recursive: true });
  await mkdir(directory, { recursive: false });
  await mkdir(path.join(directory, "source"), { recursive: true });
  await mkdir(path.join(directory, "backups"), { recursive: true });
  const initial = {
    ...project,
    createdAt: new Date().toISOString(),
  };
  try {
    await writeFile(path.join(directory, "project.json"), `${JSON.stringify(initial, null, 2)}\n`, { flag: "wx" });
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
  return initial;
}

export function readFilePath(directory, relative) {
  return resolveInside(directory, relative);
}
