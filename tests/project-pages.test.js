import { afterEach, describe, expect, it } from "vitest";
import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { createProject, projectDirectory, readProject, saveProject } from "../src/lib/project.js";

const slugs = [];

afterEach(async () => {
  await Promise.all(slugs.splice(0).map((slug) =>
    rm(projectDirectory(slug), { recursive: true, force: true }),
  ));
});

describe("project page numbering", () => {
  it("renumbers story pages on draft load and save without moving artwork between page IDs", async () => {
    const slug = `page-number-test-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    slugs.push(slug);
    const sourcePath = (id) => `source/art/original/variant/variant/${id}.png`;
    const project = {
      project: { slug },
      pages: [
        {
          id: "dedication",
          number: 1,
          type: "dedication",
          artVariants: { dedication: sourcePath("dedication") },
        },
        {
          id: "story-a",
          number: 8,
          type: "story",
          artVariants: { variant: sourcePath("story-a") },
        },
        {
          id: "story-b",
          number: 8,
          type: "story",
          artVariants: { variant: sourcePath("story-b") },
        },
      ],
    };
    await createProject(project);

    const file = path.join(projectDirectory(slug), "project.json");
    const legacyDraft = JSON.parse(await readFile(file, "utf8"));
    legacyDraft.pages[1].number = 12;
    legacyDraft.pages[2].number = 12;
    await writeFile(file, JSON.stringify(legacyDraft));

    const loaded = await readProject(slug);
    expect(loaded.pages.map(({ id, number }) => [id, number])).toEqual([
      ["dedication", 1],
      ["story-a", 1],
      ["story-b", 2],
    ]);
    expect(loaded.pages.map(({ id, artVariants }) => [id, artVariants])).toEqual([
      ["dedication", { dedication: sourcePath("dedication") }],
      ["story-a", { variant: sourcePath("story-a") }],
      ["story-b", { variant: sourcePath("story-b") }],
    ]);

    loaded.pages[1].number = 7;
    loaded.pages[2].number = 7;
    const saved = await saveProject(slug, loaded);
    expect(saved.pages.map(({ id, number }) => [id, number])).toEqual([
      ["dedication", 1],
      ["story-a", 1],
      ["story-b", 2],
    ]);
    expect(saved.pages[1].artVariants.variant).toBe(sourcePath("story-a"));
    expect(saved.pages[2].artVariants.variant).toBe(sourcePath("story-b"));
  });
});
