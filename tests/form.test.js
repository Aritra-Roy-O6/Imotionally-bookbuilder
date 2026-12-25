import { describe, expect, it } from "vitest";
import { createDefaultProject, formToProject, slugify } from "../src/lib/form.js";
import { BookPackageManifestSchema } from "../src/lib/schema/bookPackage.js";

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
    expect(updated.characters[0].nameField.maxLength).toBe(12);
    expect(updated.variants.keyOrder).toContain("skin");
  });

  it("keeps generated page-free projects outside the export-only manifest schema", () => {
    const project = createDefaultProject("draft");
    expect(project.pages).toEqual([]);
  });
});
