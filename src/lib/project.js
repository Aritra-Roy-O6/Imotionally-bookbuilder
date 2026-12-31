import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renumberStoryPages } from "./pageVariants.js";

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
  let changed = false;
  if (project.project?.slug !== slug) {
    throw new Error("Project slug does not match its workspace directory.");
  }
  if (project.artSource?.sourcePattern?.includes("{page}") && !project.artSource.sourcePattern.includes("{pageId}")) {
    project.artSource.sourcePattern = project.artSource.sourcePattern.replaceAll("{page}", "{pageId}");
    changed = true;
  }
  const optionIdByCode = new Map();
  const optionIdById = new Map();
  for (const [choiceId, choice] of Object.entries(project.choices ?? {})) {
    for (const option of choice.options ?? []) {
      const previousId = option.id;
      const labelId = String(option.label ?? "").toLowerCase().trim()
        .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      if (!option.id || option.id === labelId) {
        option.id = `opt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
        changed = true;
      }
      if (previousId) optionIdById.set(`${choiceId}:${previousId}`, option.id);
      optionIdById.set(`${choiceId}:${option.id}`, option.id);
      optionIdByCode.set(`${choiceId}:${option.code}`, option.id);
    }
  }
  const migrateKey = (key, slots) => key.split(project.variants?.separator ?? "_")
    .map((part, index) => {
      const slot = slots[index];
      if (!slot) return part;
      const prefix = slot.characterId ? `${slot.characterId}-` : "";
      const hasPrefix = Boolean(prefix && part.startsWith(prefix));
      const token = hasPrefix ? part.slice(prefix.length) : part;
      const id = optionIdById.get(`${slot.choiceId}:${token}`) ??
        optionIdByCode.get(`${slot.choiceId}:${token}`);
      return id ? `${hasPrefix ? prefix : ""}${id}` : part;
    })
    .join(project.variants?.separator ?? "_");
  for (const character of project.characters ?? []) {
    const portraits = {};
    const slots = (project.variants?.keyOrder ?? [])
      .filter((choiceId) => character.choices?.includes(choiceId))
      .map((choiceId) => ({ choiceId, characterId: character.id }));
    for (const [key, value] of Object.entries(character.portraits ?? {})) {
      const migrated = migrateKey(key, slots);
      portraits[migrated] = value;
      if (migrated !== key) changed = true;
    }
    character.portraits = portraits;
  }
  for (const page of project.pages ?? []) {
    if (!page.id) {
      page.id = `page-${page.number}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
      changed = true;
    }
    const selected = (page.characterIds ?? project.characters?.map(({ id }) => id) ?? [])
      .map((id) => project.characters?.find((item) => item.id === id))
      .filter(Boolean);
    const slots = [];
    for (const choiceId of project.variants?.keyOrder ?? []) {
      const owners = selected.filter((character) => character.choices?.includes(choiceId));
      if (owners.length) for (const owner of owners) slots.push({ choiceId, characterId: owner.id });
      else if (!project.characters?.length) slots.push({ choiceId, characterId: "" });
    }
    const migrated = Object.fromEntries(Object.entries(page.artVariants ?? {})
      .map(([key, value]) => [migrateKey(key, slots), value]));
    const beforeArt = JSON.stringify(page.artVariants ?? {});
    page.artVariants = migrated;
    if (JSON.stringify(migrated) !== beforeArt) changed = true;
    for (const [key, value] of Object.entries(page.artVariants ?? {})) {
      const match = value.match(/^source\/art\/original\/([^/]+)\/[^/]+\/(\d+)(\.[^.]+)$/);
      if (match && Number(match[2]) === page.number) {
        const next = `source/art/original/${match[1]}/${match[1]}/${page.id}${match[3]}`;
        const source = path.join(directory, value);
        const destination = path.join(directory, next);
        try {
          await mkdir(path.dirname(destination), { recursive: true });
          await rename(source, destination);
        } catch (error) {
          if (error.code !== "ENOENT") throw error;
        }
        page.artVariants[key] = next;
      }
    }
    const printMigrated = Object.fromEntries(Object.entries(page.printArtVariants ?? {})
      .map(([key, value]) => [migrateKey(key, slots), value]));
    const beforePrint = JSON.stringify(page.printArtVariants ?? {});
    page.printArtVariants = printMigrated;
    if (JSON.stringify(printMigrated) !== beforePrint) changed = true;
    for (const [key, value] of Object.entries(page.printArtVariants ?? {})) {
      const match = value.match(/^source\/art\/original\/([^/]+)\/[^/]+\/(\d+)(\.[^.]+)$/);
      if (match && Number(match[2]) === page.number) {
        const next = `source/art/original/${match[1]}/${match[1]}/${page.id}${match[3]}`;
        const source = path.join(directory, value);
        const destination = path.join(directory, next);
        try {
          await mkdir(path.dirname(destination), { recursive: true });
          await rename(source, destination);
        } catch (error) {
          if (error.code !== "ENOENT") throw error;
        }
        page.printArtVariants[key] = next;
      }
    }
  }
  if (renumberStoryPages(project.pages)) changed = true;
  const firstCover = project.project?.coverColors?.[0];
  if (firstCover && project.artSource?.coverSource) {
    firstCover.frontImage ??= project.artSource.coverSource;
  }
  if (firstCover && project.artSource?.coverBackSource) {
    firstCover.backImage ??= project.artSource.coverBackSource;
  }
  if (changed) await writeFile(path.join(directory, "project.json"), `${JSON.stringify(project, null, 2)}\n`);
  return project;
}

export async function saveProject(slug, project) {
  validateSlug(slug);
  if (project?.project?.slug !== slug) {
    throw new Error("Project slug cannot be changed while saving.");
  }
  renumberStoryPages(project.pages);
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
  renumberStoryPages(project.pages);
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
