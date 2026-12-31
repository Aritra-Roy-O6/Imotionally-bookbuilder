import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createDefaultProject, formToProject, slugify } from "../src/web/form.js";
import { BookPackageManifestSchema } from "../src/lib/schema/bookPackage.js";
import { getVariants } from "../src/lib/variants.js";
import { validatePush } from "../src/lib/validate.js";
import { projectDirectory, readProject } from "../src/lib/project.js";

describe("authoring form conversion", () => {
  it("creates stable IDs and an schema-valid draft manifest conversion", () => {
    const project = createDefaultProject("My Moon Book");
    const updated = formToProject(project, {
      title: "My Moon Book",
      titleTemplate: "{{c1.name}} and the Moon",
      description: "A moon story.",
      ageGroup: "Ages 3-7",
      theme: "Moon",
      occasions: ["Birthday"],
      recipients: ["Child"],
      characters: [{ id: "c1", label: "Child", gender: "child", maxNameLength: 12 }],
      formats: {
        softcover: { enabled: true, pricePaise: 499 },
        hardcover: { enabled: false, pricePaise: 799 },
        ebook: { enabled: false, pricePaise: 299 },
      },
      coverColors: [{ id: "default", label: "Default", color: "#ffffff" }],
      appearanceOptions: [{
        id: "skin",
        name: "Skin tone",
        choices: [{ label: "Warm", code: "S1", swatch: "#d2a679" }],
      }],
    });

    expect(slugify("My Moon Book")).toBe("my-moon-book");
    expect(updated.project.formats.softcover.pricePaise).toBe(49900);
    expect(updated.characters[0].nameField.maxLength).toBe(10);
    expect(updated.variants.keyOrder).toContain("skin");
  });

  it("keeps generated projects with the always-present dedication page outside the export-only manifest schema", () => {
    const project = createDefaultProject("draft");
    expect(project.pages).toEqual([expect.objectContaining({
      id: "page-dedication",
      type: "dedication",
      characterIds: [],
    })]);
    expect(project.choices.facialHair).toBeUndefined();
    expect(project.variants.keyOrder).not.toContain("facialHair");
  });

  it("builds several variants for two characters with spectacles", () => {
    const project = createDefaultProject("two-characters");
    const updated = formToProject(project, {
      title: "Two Characters",
      titleTemplate: "{{c1.name}} and {{c2.name}}",
      description: "Two characters.",
      ageGroup: "Ages 3-7",
      theme: "Adventure",
      occasions: [],
      recipients: [],
      characters: [
        { id: "c1", label: "Child", gender: "child", spectacled: true, maxNameLength: 10 },
        { id: "c2", label: "Friend", gender: "child", spectacled: true, maxNameLength: 10 },
      ],
      formats: {},
      coverColors: [],
      appearanceOptions: [
        { id: "hair_c1", characterId: "c1", baseId: "hair", name: "Hair", choices: [
          { label: "Dark", code: "H1" }, { label: "Light", code: "H2" },
        ] },
        { id: "hair_c2", characterId: "c2", baseId: "hair", name: "Hair", choices: [
          { label: "Dark", code: "H1" }, { label: "Light", code: "H2" },
        ] },
      ],
    });
    expect(updated.choices.spectacles_c1).toBeTruthy();
    expect(updated.choices.spectacles_c2).toBeTruthy();
    expect(getVariants(updated, { characterIds: ["c1", "c2"] })).toHaveLength(16);
  });

  it("keeps spectacles option IDs stable across details saves", () => {
    const form = {
      title: "Spectacles",
      titleTemplate: "A story",
      description: "A story.",
      ageGroup: "Ages 3-7",
      theme: "Adventure",
      occasions: [],
      recipients: [],
      characters: [{ id: "c1", label: "Child", gender: "child", spectacled: true, maxNameLength: 10 }],
      formats: {},
      coverColors: [],
      appearanceOptions: [],
    };
    const first = formToProject(createDefaultProject("spectacles"), form);
    const second = formToProject(first, form);
    const ids = first.choices.spectacles_c1.options.map(({ id }) => id);

    expect(ids).not.toEqual(["no", "yes"]);
    expect(second.choices.spectacles_c1.options.map(({ id }) => id)).toEqual(ids);
    expect(getVariants(second, { characterIds: ["c1"] }).map(({ key }) => key)).toEqual(ids);
  });

  it("migrates legacy spectacle IDs through portrait and page artwork keys", async () => {
    const slug = `migration-test-${Date.now().toString(36)}`;
    const directory = projectDirectory(slug);
    const legacy = {
      project: { slug },
      variants: { keyOrder: ["spectacles_c1"], separator: "_" },
      characters: [{
        id: "c1",
        choices: ["spectacles_c1"],
        portraits: { no: { preview: "portrait.webp", print: "portrait.png" } },
      }],
      choices: {
        spectacles_c1: {
          label: "Spectacles",
          options: [
            { id: "no", label: "No", code: "S0" },
            { id: "yes", label: "Yes", code: "S1" },
          ],
        },
      },
      pages: [{
        id: "page-one",
        number: 1,
        characterIds: ["c1"],
        artVariants: { no: "source/art/original/no/no/page-one.png" },
        printArtVariants: { no: "source/art/original/no/no/page-one.png" },
      }],
    };
    await mkdir(directory, { recursive: true });
    await writeFile(path.join(directory, "project.json"), JSON.stringify(legacy));
    try {
      const migrated = await readProject(slug);
      const noId = migrated.choices.spectacles_c1.options[0].id;

      expect(noId).not.toBe("no");
      expect(migrated.characters[0].portraits).toHaveProperty(noId);
      expect(migrated.pages[0].artVariants).toHaveProperty(noId);
      expect(migrated.pages[0].printArtVariants).toHaveProperty(noId);
      expect((await readProject(slug)).choices.spectacles_c1.options[0].id).toBe(noId);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("rejects a wrong target page count", () => {
    expect(() => validatePush({ targetPageCount: 2, pages: [{}] }))
      .toThrow("Expected exactly 2 story page(s), but found 1.");
  });
});
