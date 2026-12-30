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
      coverColors: [{ id: "default", label: "Default", color: "#ffffff", frontImage: "", backImage: "" }],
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
    fonts: [],
    characters: [{
      id: "c1",
      label: "Child",
      gender: "child",
      spectacled: false,
      nameField: { minLength: 2, maxLength: 10, pattern: "^[\\p{L} '\\-]+$", casing: "none" },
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
      maxLength: Math.min(10, Math.max(2, Number(character.maxNameLength) || 10)),
      pattern: "^[\\p{L} '\\-]+$",
      casing: "none",
    },
    choices: character.choiceId ? [character.choiceId] : [],
    portraits: character.portraits ?? existing.characters?.find((item) => item.id === character.id)?.portraits ?? {},
  }));

  const choices = {};
  const appearanceChoices = [];
  const globalChoiceIds = [];
  form.appearanceOptions.forEach((choice, index) => {
    const characterId = choice.characterId;
    const choiceId = choice.id || (characterId
      ? `${choice.baseId ?? "appearance"}_${characterId}`
      : `appearance${index + 1}`);
    choices[choiceId] = {
      label: choice.name.trim() || "Appearance",
      options: choice.choices.length
        ? choice.choices.map((option, optionIndex) => ({
            id: option.id || slugify(option.label) || `option-${optionIndex + 1}`,
            label: option.label.trim(),
            code: option.code || `${String.fromCharCode(65 + index)}${optionIndex + 1}`,
            swatch: option.swatch || undefined,
            image: option.image || undefined,
            imageDimensions: option.imageDimensions || undefined,
          }))
        : [{ id: "default", label: "Default", code: "A1", swatch: "#ffffff" }],
    };
    appearanceChoices.push({ characterId, choiceId });
    if (!characterId) globalChoiceIds.push(choiceId);
  });
  for (const character of characters) {
    const own = appearanceChoices
      .filter((entry) => entry.characterId === character.id)
      .map(({ choiceId }) => choiceId);
    const spectaclesId = `spectacles_${character.id}`;
    if (character.spectacled) {
      choices[spectaclesId] = {
        label: "Spectacles",
        options: [
          { id: "no", label: "No", code: "S0" },
          { id: "yes", label: "Yes", code: "S1" },
        ],
      };
      own.push(spectaclesId);
    }
    character.choices = own.length
      ? own
      : globalChoiceIds.length
        ? globalChoiceIds
        : character.choices;
  }
  const keyOrder = [...new Set(characters.flatMap((character) => character.choices))];
  const formats = {};
  for (const format of ["softcover", "hardcover", "ebook"]) {
    formats[format] = {
      pricePaise: Math.max(0, Math.round(Number(form.formats?.[format]?.pricePaise ?? 0) * 100)),
      enabled: form.formats?.[format]?.enabled ?? false,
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
      featured: form.featured,
      dedicationPage: form.dedicationPage,
      coverImage: existing.project.coverImage || "covers/cover.webp",
      galleryImages: existing.project.galleryImages || [],
    },
    characters,
    choices,
    variants: { keyOrder: keyOrder.length ? keyOrder : ["appearance"], separator: "_" },
  };
}
