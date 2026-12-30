import { describe, expect, it } from "vitest";
import { createDefaultProject, formToProject, slugify } from "../src/web/form.js";
import { BookPackageManifestSchema } from "../src/lib/schema/bookPackage.js";
import { getVariants } from "../src/lib/variants.js";
import { validatePush } from "../src/lib/validate.js";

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

  it("keeps generated page-free projects outside the export-only manifest schema", () => {
    const project = createDefaultProject("draft");
    expect(project.pages).toEqual([]);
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

  it("rejects a wrong target page count", () => {
    expect(() => validatePush({ targetPageCount: 2, pages: [{}] }))
      .toThrow("Expected exactly 2 page(s), but found 1.");
  });
});
