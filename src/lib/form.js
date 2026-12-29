import { z } from "zod";

export const slugify = (value) =>
  String(value ?? "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

export function createDefaultProject(slug) {
  const safeSlug = slugify(slug);
  return {
    schemaVersion: 1,
    project: {
      id: `book-${safeSlug}`,
      slug: safeSlug,
      title: "",
      titleTemplate: "{{c1.name}} and the story",
      description: "",
      ageGroup: "",
      theme: "",
      occasions: [],
      recipients: [],
      featured: false,
      isNew: false,
      trending: false,
      published: false,
      formats: {
        softcover: { pricePaise: 0, enabled: true },
        hardcover: { pricePaise: 0, enabled: false },
        ebook: { pricePaise: 0, enabled: false },
      },
      coverColors: [{ id: "default", label: "Default", color: "#ffffff" }],
      coverImage: "covers/cover.webp",
      galleryImages: [],
    },
    canvas: {
      kind: "page",
      widthPx: 1280,
      heightPx: 1280,
      widthPt: 1280,
      heightPt: 1280,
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
      maxPreviewWidth: 1280,
      galleryPageNumbers: [],
    },
  };
}

export function formToProject(existing, form) {
  const slug = existing.project.slug;
  const characters = form.characters.map((character, index) => ({
    id: character.id || `c${index + 1}`,
    label: character.label.trim(),
    gender: character.gender,
    spectacled: character.spectacled === true,
    nameField: {
      minLength: 2,
      maxLength: Math.max(2, Number(character.maxNameLength) || 30),
      pattern: "^[A-Za-z]+$",
      casing: "none",
    },
    choices: character.choiceId ? [character.choiceId] : [],
  }));

  const choices = {};
  form.appearanceOptions.forEach((choice, index) => {
    const choiceId = choice.id || `appearance${index + 1}`;
    choices[choiceId] = {
      label: choice.name.trim() || "Appearance",
      options: choice.choices.length
        ? choice.choices.map((option, optionIndex) => ({
            id: slugify(option.label) || `option-${optionIndex + 1}`,
            label: option.label.trim(),
            code: option.code || `${String.fromCharCode(65 + index)}${optionIndex + 1}`,
            swatch: option.swatch || undefined,
            image: option.image || undefined,
          }))
        : [{ id: "default", label: "Default", code: "A1", swatch: "#ffffff" }],
    };
  });
  if (!Object.keys(choices).length) {
    choices.hairColor = { label: "Hair colour", options: [{ id: "default", label: "Default", code: "A1", swatch: "#ffffff" }] };
    choices.skinColor = { label: "Skin colour", options: [{ id: "default", label: "Default", code: "A1", swatch: "#ffffff" }] };
    choices.hairstyles = { label: "Hairstyles", options: [{ id: "default", label: "Default", code: "A1" }] };
    choices.facialHair = { label: "Facial hair", options: [{ id: "none", label: "None", code: "F1" }] };
    choices.spectacles = { label: "Spectacles", options: [{ id: "no", label: "No", code: "S0" }, { id: "yes", label: "Yes", code: "S1" }] };
  }
  for (const character of characters) {
    character.choices = Object.keys(choices);
  }
  const keyOrder = [...new Set(characters.flatMap((character) => character.choices))]
    .filter((choiceId) => choiceId !== "spectacles" || characters.some((character) => character.spectacled));
  const formats = {};
  for (const format of ["softcover", "hardcover", "ebook"]) {
    const enabled = form.formats?.[format]?.enabled ?? false;
    formats[format] = {
      pricePaise: Math.max(0, Math.round(Number(form.formats?.[format]?.pricePaise ?? 0) * 100)),
      enabled,
    };
  }

  return {
    ...existing,
    project: {
      ...existing.project,
      id: existing.project.id || `book-${slug}`,
      slug,
      title: form.title.trim(),
      titleTemplate: form.titleTemplate || `{{${characters[0]?.id ?? "c1"}.name}} and the story`,
      description: form.description.trim(),
      ageGroup: form.ageGroup.trim(),
      theme: form.theme.trim(),
      isNew: form.isNew,
      trending: form.trending,
      occasions: form.occasions,
      recipients: form.recipients,
      formats,
      coverColors: form.coverColors,
      coverImage: existing.project.coverImage || "covers/cover.webp",
      galleryImages: existing.project.galleryImages || [],
    },
    characters,
    choices,
    variants: { keyOrder: keyOrder.length ? keyOrder : ["skinColor", "hairColor", "hairstyles", "facialHair"], separator: "_" },
  };
}
