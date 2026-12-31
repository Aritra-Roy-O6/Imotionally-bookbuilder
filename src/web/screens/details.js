import { request, multipart } from "../api.js";
import { formToProject, shortId } from "../form.js";
import { getCharacterPortraitVariants, getStoryPages } from "../../lib/variants.js";

let detailsProjectRef;
let draftSaveQueue = Promise.resolve();
let draftSaveRevision = 0;
let activePortraitUploads = 0;

function updatePortraitUploadLock(change) {
  activePortraitUploads += change;
  const disabled = activePortraitUploads > 0;
  document.querySelectorAll(
    "#saveDetails, #pushBook, #addCharacter, #characterCount, #appearanceOptions input, #appearanceOptions select, #appearanceOptions button",
  ).forEach((control) => control.disabled = disabled);
}

function tagEditor(container, values) {
  container.replaceChildren();
  values.forEach((value) => addTag(container, value));
  const add = document.createElement("button");
  add.type = "button";
  add.className = "add-tag";
  add.textContent = "+";
  add.addEventListener("click", () => addTag(container, "").querySelector("input").focus());
  container.append(add);
}

function parseDimensions(value) {
  try {
    const dimensions = JSON.parse(value || "{}");
    return dimensions.width && dimensions.height
      ? { width: dimensions.width, height: dimensions.height }
      : undefined;
  } catch {
    return undefined;
  }
}

function addTag(container, value) {
  const row = document.createElement("span");
  row.className = "tag";
  const input = document.createElement("input");
  input.value = value;
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "remove-inline";
  remove.textContent = "Remove";
  remove.addEventListener("click", () => row.remove());
  row.append(input, remove);
  container.insertBefore(row, container.querySelector(".add-tag"));
  return row;
}

function tagValues(container) {
  return [...container.querySelectorAll("input")].map((input) => input.value.trim()).filter(Boolean);
}

function errorFor(id, message) {
  const element = document.querySelector(`#${id}`);
  if (element) element.textContent = message;
}

export function fillDetails(project) {
  const book = project.project;
  document.querySelector("#bookName").value = book.title ?? "";
  document.querySelector("#bookDescription").value = book.description ?? "";
  document.querySelector("#bookAge").value = book.ageGroup ?? "";
  document.querySelector("#bookTheme").value = book.theme ?? "";
  document.querySelector("#titleTemplate").value = book.titleTemplate ?? "";
  document.querySelector("#bookIsNew").checked = book.isNew === true;
  document.querySelector("#bookTrending").checked = book.trending === true;
  document.querySelector("#bookFeatured").checked = book.featured === true;
  const dedication = (project.pages ?? []).find((page) => page.type === "dedication");
  const dedicationPath = dedication?.artVariants?.dedication;
  document.querySelector("#dedicationThumbnail").src = dedicationPath
    ? `/api/projects/${encodeURIComponent(project.project.slug)}/file?path=${encodeURIComponent(dedicationPath)}`
    : "";
  document.querySelector("#targetPages").value = project.targetPageCount ?? 10;
  document.querySelector("#characterCount").value = project.characters?.length ?? 0;
  tagEditor(document.querySelector("#occasionTags"), book.occasions ?? []);
  tagEditor(document.querySelector("#recipientTags"), book.recipients ?? []);
  renderCharacters(project);
  renderFormats(book.formats ?? {});
  renderCoverColors(book.coverColors ?? [], project);
  renderAppearance(project);
  updatePageProgress(project);
}

function renderCharacters(project) {
  const container = document.querySelector("#characters");
  container.replaceChildren();
  const count = Math.max(1, Number(document.querySelector("#characterCount").value) || 1);
  const current = project.characters ?? [];
  for (let index = 0; index < count; index += 1) {
    const character = current[index] ?? {
      id: `c${index + 1}`,
      label: index === 0 ? "Child" : `Character ${index + 1}`,
      gender: "child",
      spectacled: false,
      nameField: { maxLength: 10 },
    };
    const row = document.createElement("div");
    row.className = "character-row";
    row.innerHTML = `<label>Label <input class="character-label"><span class="field-error"></span></label><label>Gender <select class="character-gender"><option value="child">Child</option><option value="boy">Boy</option><option value="girl">Girl</option><option value="male">Male</option><option value="female">Female</option><option value="none">None</option><option value="both">Both</option><option value="adult">Adult</option></select></label><label>Maximum name length <input class="character-max" type="number" min="2" max="10" step="1"><span class="field-error"></span></label>`;
    row.querySelector(".character-label").value = character.label;
    row.querySelector(".character-gender").value = character.gender;
    row.querySelector(".character-max").value = character.nameField?.maxLength ?? 10;
    row.dataset.id = character.id || `c${index + 1}`;
    container.append(row);
  }
}

function renderFormats(formats) {
  const container = document.querySelector("#formats");
  container.replaceChildren();
  ["softcover", "hardcover", "ebook"].forEach((format) => {
    const value = formats[format] ?? { enabled: format === "softcover", pricePaise: 0 };
    const row = document.createElement("div");
    row.className = "format-row";
    row.innerHTML = `<label><input type="checkbox" class="format-enabled"> ${format}</label><label>Price in ₹ <input class="format-price" type="number" min="0" step="0.01"></label>`;
    row.querySelector(".format-enabled").checked = value.enabled;
    row.querySelector(".format-price").value = ((value.pricePaise ?? 0) / 100).toFixed(2);
    row.dataset.format = format;
    container.append(row);
  });
}

function renderCoverColors(colors, project) {
  const container = document.querySelector("#coverColors");
  container.replaceChildren();
  const values = colors.length ? colors : [{ id: "default", label: "Default", color: "#ffffff" }];
  values.forEach((color, index) => addCoverColor(container, color, index, project));
  const add = document.createElement("button");
  add.type = "button";
  add.className = "add-inline";
  add.textContent = "+";
  add.addEventListener("click", () => addCoverColor(container, {
    id: `color${container.children.length + 1}`,
    label: "",
    color: "#ffffff",
  }, container.children.length, project));
  container.append(add);
}

function updateCoverDefaultBadges(container) {
  [...container.querySelectorAll(".cover-color-row")].forEach((row, index) => {
    row.querySelector(".cover-default-badge").textContent = index === 0 ? "Default" : "";
  });
}

function addCoverColor(container, color, index, project) {
  const row = document.createElement("div");
  row.className = "cover-color-row";
  row.innerHTML = `
    <div class="cover-card-header">
      <label>Colour name <input class="cover-color-label" placeholder="Colour name"></label>
      <label>Colour <input class="cover-color-value" type="color"></label>
      <span class="cover-default-badge"></span>
    </div>
    <div class="cover-sides">
      <section class="cover-side">
        <h4>Front</h4>
        <div class="cover-side-content">
          <label>Front image <input class="cover-front-image" type="file" accept="image/*"></label>
          <span class="cover-file-name front-file-name"></span>
          <img class="cover-thumbnail front-thumbnail" alt="Front cover thumbnail">
          <button type="button" class="remove-side remove-front">Remove front</button>
        </div>
      </section>
      <section class="cover-side">
        <h4>Back</h4>
        <div class="cover-side-content">
          <label>Back image <input class="cover-back-image" type="file" accept="image/*"></label>
          <span class="cover-file-name back-file-name"></span>
          <img class="cover-thumbnail back-thumbnail" alt="Back cover thumbnail">
          <button type="button" class="remove-side remove-back">Remove back</button>
        </div>
      </section>
    </div>
    <div class="cover-card-actions">
      <button type="button" class="move-cover">Move up</button>
      <button type="button" class="move-cover-down">Move down</button>
      <button type="button" class="remove-inline">Remove colour</button>
    </div>`;
  row.querySelector(".cover-color-label").value = color.label;
  row.querySelector(".cover-color-value").value = color.color;
  row.dataset.id = color.id || `color${index + 1}`;
  row.dataset.frontImage = color.frontImage || "";
  row.dataset.backImage = color.backImage || "";
  row.dataset.frontDimensions = JSON.stringify(color.frontDimensions ?? {});
  row.dataset.backDimensions = JSON.stringify(color.backDimensions ?? {});
  const fileUrl = (relative) =>
    relative ? `/api/projects/${encodeURIComponent(project.project.slug)}/file?path=${encodeURIComponent(relative)}` : "";
  const frontThumbnail = row.querySelector(".front-thumbnail");
  const backThumbnail = row.querySelector(".back-thumbnail");
  frontThumbnail.src = fileUrl(color.frontImage);
  backThumbnail.src = fileUrl(color.backImage);
  row.querySelector(".front-file-name").textContent = color.frontImage
    ? `Current: ${color.frontImage.split("/").pop()}` : "No front image";
  row.querySelector(".back-file-name").textContent = color.backImage
    ? `Current: ${color.backImage.split("/").pop()}` : "No back image";
  row.querySelector(".cover-default-badge").textContent = index === 0 ? "Default" : "";
  const bind = (input, side) => input.addEventListener("change", async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      const uploaded = await multipart(`/api/projects/${encodeURIComponent(project.project.slug)}/upload`, file, { folder: "reference" });
      row.dataset[`${side}Image`] = uploaded.path;
      row.dataset[`${side}Dimensions`] = JSON.stringify(uploaded.dimensions ?? {});
      const thumbnail = row.querySelector(`.${side}-thumbnail`);
      thumbnail.src = URL.createObjectURL(file);
      row.querySelector(`.${side}-file-name`).textContent = `Selected: ${file.name}`;
      await saveDraft(detailsProjectRef);
    } catch (error) {
      document.querySelector("#detailsStatus").textContent = error.message;
    }
  });
  bind(row.querySelector(".cover-front-image"), "front");
  bind(row.querySelector(".cover-back-image"), "back");
  for (const side of ["front", "back"]) {
    row.querySelector(`.remove-${side}`).addEventListener("click", async () => {
      row.dataset[`${side}Image`] = "";
      row.dataset[`${side}Dimensions`] = "{}";
      const input = row.querySelector(`.cover-${side}-image`);
      input.value = "";
      const thumbnail = row.querySelector(`.${side}-thumbnail`);
      thumbnail.src = "";
      row.querySelector(`.${side}-file-name`).textContent = `No ${side} image`;
      await saveDraft(detailsProjectRef);
    });
  }
  row.querySelector(".remove-inline").addEventListener("click", () => {
    if (container.children.length <= 2) return;
    row.remove();
    updateCoverDefaultBadges(container);
  });
  row.querySelector(".move-cover").addEventListener("click", () => {
    if (row.previousElementSibling?.classList.contains("cover-color-row")) row.before(row.previousElementSibling);
    updateCoverDefaultBadges(container);
  });
  row.querySelector(".move-cover-down").addEventListener("click", () => {
    const next = row.nextElementSibling;
    if (next?.classList.contains("cover-color-row")) row.after(next);
    updateCoverDefaultBadges(container);
  });
  container.insertBefore(row, container.querySelector(".add-inline"));
}

function renderAppearance(project) {
  const container = document.querySelector("#appearanceOptions");
  container.replaceChildren();
  const count = Math.max(1, Number(document.querySelector("#characterCount").value) || 1);
  const characters = [...(project.characters ?? [])];
  while (characters.length < count) {
    const index = characters.length;
    characters.push({
      id: `c${index + 1}`,
      label: index === 0 ? "Child" : `Character ${index + 1}`,
      spectacled: false,
    });
  }
  const sections = [
    ["hairColor", "Hair colour", true],
    ["skinColor", "Skin colour", true],
    ["hairstyles", "Hairstyles", false],
    ["facialHair", "Facial hair", false],
  ];
  for (const character of characters.slice(0, count)) {
    const card = document.createElement("div");
    card.className = "card character-appearance";
    card.dataset.characterId = character.id;
    card.innerHTML = `<strong>${character.label} (${character.id})</strong>`;
    for (const [baseId, label, withColour] of sections) {
      const choiceId = `${baseId}_${character.id}`;
      const choice = project.choices?.[choiceId] ?? project.choices?.[baseId] ?? { options: [] };
      const defaults = choice.options?.length
        ? choice.options
        : baseId === "facialHair" ? [] : [{ id: "default", label: "Default", code: "A1", swatch: "#ffffff" }];
      const createSection = () => {
        const section = document.createElement("div");
        section.className = "card";
        section.dataset.baseId = baseId;
        section.dataset.choiceId = choiceId;
        section.innerHTML = `<strong>${label}</strong><div class="choice-options"></div><button type="button" class="add-inline add-choice">+</button>`;
        const options = section.querySelector(".choice-options");
        defaults.forEach((option) => addOptionRow(options, option, withColour, project));
        section.querySelector(".add-choice").addEventListener("click", () => {
          const index = options.children.length + 1;
          addOptionRow(options, {
            id: shortId("opt"),
            label: baseId === "facialHair" ? `Facial hair ${index}` : "",
            code: baseId === "facialHair" ? `F${index}` : String(index),
            swatch: "#ffffff",
          }, withColour, project);
        });
        return section;
      };
      if (baseId === "facialHair" && defaults.length === 0) {
        const add = document.createElement("button");
        add.type = "button";
        add.className = "secondary add-facial-hair";
        add.textContent = "Add facial hair";
        add.addEventListener("click", () => {
          const section = createSection();
          addOptionRow(section.querySelector(".choice-options"), {
            id: shortId("opt"),
            label: "Beard",
            code: "F1",
          }, withColour, project);
          add.replaceWith(section);
        });
        card.append(add);
      } else {
        card.append(createSection());
      }
    }
    const spectacles = document.createElement("label");
    spectacles.textContent = "Spectacles";
    const select = document.createElement("select");
    select.className = "character-spectacles";
    select.replaceChildren(new Option("No", "no"), new Option("Yes", "yes"));
    select.value = character.spectacled ? "yes" : "no";
    const spectaclesChoice = project.choices?.[`spectacles_${character.id}`] ?? project.choices?.spectacles;
    const spectaclesOptionId = (code, label) => {
      const previousId = spectaclesChoice?.options?.find((option) => option.code === code)?.id;
      const labelId = label.toLowerCase();
      return previousId && previousId !== labelId ? previousId : shortId("opt");
    };
    select.dataset.noOptionId = spectaclesOptionId("S0", "No");
    select.dataset.yesOptionId = spectaclesOptionId("S1", "Yes");
    spectacles.append(select);
    card.append(spectacles);
    renderPortraitGrid(card, project, character.id);
    card.addEventListener("input", (event) => {
      if (event.target.matches(".option-name")) renderPortraitGrid(card, project, character.id);
    });
    card.addEventListener("change", (event) => {
      if (event.target.matches(".character-spectacles")) renderPortraitGrid(card, project, character.id);
    });
    card.addEventListener("click", (event) => {
      if (event.target.closest(".add-facial-hair, .add-choice, .option-row .remove-inline")) {
        setTimeout(() => renderPortraitGrid(card, project, character.id), 0);
      }
    });
    container.append(card);
  }
}

function renderPortraitGrid(card, project, characterId) {
  project = detailsProjectRef?.value ?? project;
  const grid = document.createElement("div");
  grid.className = "portrait-grid";
  const character = project.characters?.find((item) => item.id === characterId);
  const synthetic = {
    ...project,
    characters: [{ id: characterId, choices: [] }],
    choices: {},
    variants: { keyOrder: [], separator: "_" },
  };
  card.querySelectorAll(".card[data-choice-id]").forEach((section) => {
    const choiceId = section.dataset.choiceId;
    const optionRows = [...section.querySelectorAll(".option-row")];
    if (section.dataset.baseId === "facialHair" && optionRows.length === 0) return;
    synthetic.choices[choiceId] = {
      label: section.querySelector("strong").textContent,
      options: optionRows.map((row) => ({
        id: row.dataset.id,
        label: row.querySelector(".option-name").value,
        code: row.dataset.code || "A1",
      })),
    };
  });
  const spectaclesId = `spectacles_${characterId}`;
  const spectaclesSelect = card.querySelector(".character-spectacles");
  if (spectaclesSelect?.value === "yes") {
    synthetic.choices[spectaclesId] = {
      label: "Spectacles",
      options: [
        { id: spectaclesSelect.dataset.noOptionId, label: "No", code: "S0" },
        { id: spectaclesSelect.dataset.yesOptionId, label: "Yes", code: "S1" },
      ],
    };
  }
  synthetic.variants.keyOrder = Object.keys(synthetic.choices);
  synthetic.characters[0].choices = synthetic.variants.keyOrder;
  const variants = getCharacterPortraitVariants(synthetic, characterId);
  const portraits = character?.portraits ?? {};
  const uploaded = variants.filter(({ key }) => portraits[key]?.source || portraits[key]?.preview).length;
  const warning = document.createElement("p");
  warning.textContent = `${uploaded} of ${variants.length} uploaded${variants.length > 30 ? " — more than 30 combinations" : ""}`;
  grid.append(warning);
  for (const variant of variants) {
    const label = document.createElement("div");
    label.className = "portrait-row portrait-card";
    label.dataset.variantKey = variant.key;
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.className = "portrait-file";
    const attributes = Object.entries(variant.options).map(([choiceId, option]) =>
      `${synthetic.choices[choiceId]?.label ?? choiceId}: ${option.label}`,
    ).join(" · ");
    const description = document.createElement("span");
    description.textContent = attributes;
    const thumbnail = document.createElement("img");
    thumbnail.className = "portrait-thumbnail";
    const fileName = document.createElement("span");
    fileName.className = "portrait-file-name";
    const current = portraits[variant.key]?.source || portraits[variant.key]?.preview;
    if (current) {
      thumbnail.src = `/api/projects/${encodeURIComponent(project.project.slug)}/file?path=${encodeURIComponent(current)}`;
      fileName.textContent = `Current: ${current.split("/").pop()}`;
    } else {
      fileName.textContent = "No portrait uploaded";
    }
    input.addEventListener("change", async () => {
      const file = input.files?.[0];
      input.value = "";
      if (!file) return;
      input.disabled = true;
      fileName.textContent = `Uploading: ${file.name}`;
      updatePortraitUploadLock(1);
      try {
        const uploadedFile = await multipart(
          `/api/projects/${encodeURIComponent(detailsProjectRef.value.project.slug)}/upload`,
          file,
          { folder: "reference" },
        );
        const currentCharacter = detailsProjectRef.value.characters?.find((item) => item.id === characterId);
        if (!currentCharacter) throw new Error(`Character ${characterId} is no longer available.`);
        currentCharacter.portraits ??= {};
        const uploadedPortrait = { source: uploadedFile.path, dimensions: uploadedFile.dimensions };
        currentCharacter.portraits[variant.key] = uploadedPortrait;
        await saveDraft(detailsProjectRef);
        const latestCharacter = detailsProjectRef.value.characters?.find((item) => item.id === characterId);
        if (!latestCharacter) throw new Error(`Character ${characterId} is no longer available.`);
        if (latestCharacter.portraits?.[variant.key]?.source !== uploadedFile.path) {
          latestCharacter.portraits ??= {};
          latestCharacter.portraits[variant.key] = uploadedPortrait;
          await saveDraft(detailsProjectRef);
        }
        document.querySelector("#detailsStatus").textContent = `Portrait uploaded and saved: ${file.name}`;
        renderPortraitGrid(card, detailsProjectRef.value, characterId);
      } catch (error) {
        input.disabled = false;
        fileName.textContent = `Upload failed: ${file.name}`;
        document.querySelector("#detailsStatus").textContent = error.message;
      } finally {
        updatePortraitUploadLock(-1);
      }
    });
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "remove-inline";
    remove.textContent = "Remove";
    remove.addEventListener("click", () => {
      if (!confirm("Remove this portrait?")) return;
      const currentCharacter = detailsProjectRef.value.characters?.find((item) => item.id === characterId);
      delete currentCharacter?.portraits?.[variant.key];
      renderPortraitGrid(card, detailsProjectRef.value, characterId);
    });
    label.append(thumbnail, input, fileName, description, remove);
    grid.append(label);
  }
  card.querySelector(".portrait-grid")?.remove();
  card.append(grid);
}

function addOptionRow(container, option, withColour, project) {
  const row = document.createElement("div");
  row.className = "option-row";
  row.innerHTML = `<label>Name <input class="option-name"></label>${withColour ? '<label>Colour <input class="option-swatch" type="color"></label>' : '<label>Image <input class="option-image" type="file" accept="image/*"><img class="option-thumbnail" alt="Option thumbnail"><button type="button" class="remove-option-image">Remove image</button></label>'}<button type="button" class="remove-inline">Remove</button>`;
  row.querySelector(".option-name").value = option.label;
  row.dataset.code = option.code ?? "";
  row.dataset.id = option.id || shortId("opt");
  row.dataset.image = option.image ?? "";
  row.dataset.imageDimensions = JSON.stringify(option.imageDimensions ?? {});
  const swatch = row.querySelector(".option-swatch");
  if (swatch) swatch.value = option.swatch || "#ffffff";
  const image = row.querySelector(".option-image");
  const thumbnail = row.querySelector(".option-thumbnail");
  const optionFileName = document.createElement("span");
  optionFileName.className = "option-file-name";
  if (thumbnail) {
    thumbnail.after(optionFileName);
    if (option.image) optionFileName.textContent = `Current: ${option.image.split("/").pop()}`;
    else optionFileName.textContent = "No image";
  }
  if (thumbnail && option.image) thumbnail.src = `/api/projects/${encodeURIComponent(project.project.slug)}/file?path=${encodeURIComponent(option.image)}`;
  if (image) image.addEventListener("change", async () => {
    const file = image.files?.[0];
    if (!file) return;
    try {
      const uploaded = await multipart(`/api/projects/${encodeURIComponent(project.project.slug)}/upload`, file, { folder: "reference" });
      row.dataset.image = uploaded.path;
      row.dataset.imageDimensions = JSON.stringify(uploaded.dimensions ?? {});
      if (thumbnail) {
        thumbnail.src = URL.createObjectURL(file);
        optionFileName.textContent = `Selected: ${file.name}`;
      }
      await saveDraft(detailsProjectRef);
    } catch (error) {
      document.querySelector("#detailsStatus").textContent = error.message;
    }
  });
  row.querySelector(".remove-option-image")?.addEventListener("click", async () => {
    row.dataset.image = "";
    row.dataset.imageDimensions = "{}";
    image.value = "";
    thumbnail.src = "";
    optionFileName.textContent = "No image";
    await saveDraft(detailsProjectRef);
  });
  row.querySelector(".option-row > .remove-inline").addEventListener("click", () => row.remove());
  container.append(row);
}

export function updatePageProgress(project) {
  const target = Number(document.querySelector("#targetPages").value) || 0;
  document.querySelector("#pageProgress").textContent = `${getStoryPages(project.pages ?? []).length} of ${target} added`;
}


function collectDetails(project) {
  const characters = [...document.querySelectorAll(".character-row")].map((row) => ({
    id: row.dataset.id,
    label: row.querySelector(".character-label").value,
    gender: row.querySelector(".character-gender").value,
    maxNameLength: Number(row.querySelector(".character-max").value),
    spectacled: false,
    portraits: project.characters?.find((item) => item.id === row.dataset.id)?.portraits ?? {},
  }));
  const formats = {};
  document.querySelectorAll(".format-row").forEach((row) => {
    formats[row.dataset.format] = {
      enabled: row.querySelector(".format-enabled").checked,
      pricePaise: Number(row.querySelector(".format-price").value),
    };
  });
  const appearanceOptions = [];
  document.querySelectorAll(".character-appearance").forEach((characterCard) => {
    const characterId = characterCard.dataset.characterId;
    const spectacles = characterCard.querySelector(".character-spectacles");
    const character = characters.find((item) => item.id === characterId);
    if (character) {
      character.spectacled = spectacles.value === "yes";
      character.spectaclesOptionIds = {
        no: spectacles.dataset.noOptionId,
        yes: spectacles.dataset.yesOptionId,
      };
    }
    characterCard.querySelectorAll(".card[data-choice-id]").forEach((section) => {
      appearanceOptions.push({
        characterId,
        baseId: section.dataset.baseId,
        id: section.dataset.choiceId,
        name: section.querySelector("strong").textContent,
        choices: [...section.querySelectorAll(".option-row")].map((row, index) => ({
          id: row.dataset.id || undefined,
          label: row.querySelector(".option-name").value,
          code: row.dataset.code || `${index + 1}`,
          swatch: row.querySelector(".option-swatch")?.value,
          image: row.dataset.image || undefined,
          imageDimensions: parseDimensions(row.dataset.imageDimensions),
        })),
      });
    });
  });
  return {
    title: document.querySelector("#bookName").value,
    titleTemplate: document.querySelector("#titleTemplate").value,
    description: document.querySelector("#bookDescription").value,
    ageGroup: document.querySelector("#bookAge").value,
    theme: document.querySelector("#bookTheme").value,
    isNew: document.querySelector("#bookIsNew").checked,
    trending: document.querySelector("#bookTrending").checked,
    occasions: tagValues(document.querySelector("#occasionTags")),
    recipients: tagValues(document.querySelector("#recipientTags")),
    characters,
    formats,
    featured: document.querySelector("#bookFeatured").checked,
    coverColors: [...document.querySelectorAll(".cover-color-row")].map((row, index) => ({
      id: row.dataset.id || `color${index + 1}`,
      label: row.querySelector(".cover-color-label").value.trim() || `Colour ${index + 1}`,
      color: row.querySelector(".cover-color-value").value,
      frontImage: row.dataset.frontImage || undefined,
      backImage: row.dataset.backImage || undefined,
      frontDimensions: parseDimensions(row.dataset.frontDimensions),
      backDimensions: parseDimensions(row.dataset.backDimensions),
    })),
    appearanceOptions,
  };
}

async function saveDraft(projectRef) {
  return queueProjectSave(projectRef, () => {
    const form = collectDetails(projectRef.value);
    const updated = formToProject(projectRef.value, form);
    updated.targetPageCount = Number(document.querySelector("#targetPages").value) || 10;
    return updated;
  });
}

function queueProjectSave(projectRef, createUpdated) {
  const revision = ++draftSaveRevision;
  const save = async () => {
    const updated = createUpdated();
    projectRef.value = updated;
    const saved = await request(`/api/projects/${encodeURIComponent(updated.project.slug)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(updated),
    });
    if (revision === draftSaveRevision) projectRef.value = saved;
    return projectRef.value;
  };
  const operation = draftSaveQueue.then(save, save);
  draftSaveQueue = operation.then(() => undefined, () => undefined);
  return operation;
}

function validateDetails() {
  let valid = true;
  const required = [
    ["bookName", "Enter a book name."],
    ["bookDescription", "Enter a description."],
    ["bookAge", "Enter an age group."],
    ["bookTheme", "Enter a theme."],
    ["titleTemplate", "Enter a title template."],
  ];
  required.forEach(([id, message]) => {
    const element = document.querySelector(`#${id}`);
    const error = document.querySelector(`#${id}Error`);
    const invalid = !element.value.trim();
    error.textContent = invalid ? message : "";
    valid = valid && !invalid;
  });
  document.querySelectorAll(".character-row").forEach((row) => {
    const label = row.querySelector(".character-label");
    const max = row.querySelector(".character-max");
    const labelError = label.parentElement.querySelector(".field-error");
    const maxError = max.parentElement.querySelector(".field-error");
    const labelInvalid = !label.value.trim();
    const maxValue = Number(max.value);
    const maxInvalid = !Number.isInteger(maxValue) || maxValue < 2 || maxValue > 10;
    labelError.textContent = labelInvalid ? "Enter a character label." : "";
    maxError.textContent = maxInvalid ? "Name length must be 2–10." : "";
    valid = valid && !labelInvalid && !maxInvalid;
  });
  const coverRows = [...document.querySelectorAll(".cover-color-row")];
  const completeCover = coverRows.some((row) =>
    row.querySelector(".cover-color-label").value.trim() &&
    row.dataset.frontImage &&
    row.dataset.backImage,
  );
  if (!completeCover) {
    document.querySelector("#detailsStatus").textContent = "Add one complete cover colour with front and back images.";
    valid = false;
  }
  return valid;
}

export async function saveDetails(projectRef, callbacks) {
  if (activePortraitUploads) {
    throw new Error("Wait for portrait uploads to finish before saving details.");
  }
  await queueProjectSave(projectRef, () => {
    const form = collectDetails(projectRef.value);
    const updated = formToProject(projectRef.value, form);
    const discarded = updated.characters.flatMap((character) => {
      const old = projectRef.value.characters?.find((item) => item.id === character.id)?.portraits ?? {};
      const next = new Set(getCharacterPortraitVariants(updated, character.id).map(({ key }) => key));
      return Object.keys(old)
        .filter((key) => !next.has(key))
        .map((key) => ({ characterId: character.id, key }));
    });
    if (discarded.length && !confirm("Changing appearance choices will discard uploaded portraits. Continue?")) {
      throw new Error("Details: Appearance change cancelled.");
    }
    for (const { characterId, key } of discarded) {
      const character = updated.characters.find((item) => item.id === characterId);
      if (character?.portraits) delete character.portraits[key];
    }
    updated.targetPageCount = Number(document.querySelector("#targetPages").value) || 10;
    return updated;
  });
  renderAppearance(projectRef.value);
  callbacks?.status?.("Details saved.");
  return projectRef.value;
}

export function bindDetails(projectRef, callbacks) {
  detailsProjectRef = projectRef;
  document.querySelector("#addCharacter").addEventListener("click", () => {
    const input = document.querySelector("#characterCount");
    input.value = String((Number(input.value) || 0) + 1);
    renderCharacters(projectRef.value);
    const index = projectRef.value.characters?.length ?? 0;
    projectRef.value.characters ??= [];
    projectRef.value.characters.push({
      id: `c${index + 1}`,
      label: index === 0 ? "Child" : `Character ${index + 1}`,
      gender: "child",
      spectacled: false,
      nameField: { minLength: 2, maxLength: 10, pattern: "^[\\p{L} '\\-]+$", casing: "none" },
      choices: [],
      portraits: {},
    });
    renderAppearance(projectRef.value);
    saveDraft(projectRef).catch((error) => callbacks.status(error.message));
  });
  document.querySelector("#characterCount").addEventListener("change", () => {
    renderCharacters(projectRef.value);
    renderAppearance(projectRef.value);
  });
  document.querySelector("#targetPages").addEventListener("input", () => updatePageProgress(projectRef.value));
  document.querySelector("#dedicationPageImage").addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const project = projectRef.value;
      const page = project.pages?.find((item) => item.type === "dedication") ?? {
        id: "page-dedication",
        number: 1,
        type: "dedication",
        characterIds: [],
        artVariants: {},
        printArtVariants: {},
        lines: [],
        storyText: "",
      };
      const uploaded = await multipart(
        `/api/projects/${encodeURIComponent(projectRef.value.project.slug)}/page-upload`,
        file,
        { variant: "dedication", page: 1, pageId: page.id },
      );
      page.variantKey = "dedication";
      page.artVariants.dedication = uploaded.path;
      page.printArtVariants.dedication = uploaded.path;
      page.canvas = uploaded.canvas;
      page.artDimensions ??= {};
      page.artDimensions.dedication = { width: uploaded.width, height: uploaded.height };
      project.pages ??= [];
      if (!project.pages.includes(page)) project.pages.unshift(page);
      project.pages.forEach((item, index) => item.number = index + 1);
      project.canvas = uploaded.canvas ?? project.canvas;
      projectRef.value = await request(`/api/projects/${encodeURIComponent(project.project.slug)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(project),
      });
      document.querySelector("#dedicationThumbnail").src = URL.createObjectURL(file);
      document.querySelector("#detailsStatus").textContent = "Dedication image uploaded.";
    } catch (error) {
      document.querySelector("#detailsStatus").textContent = error.message;
    }
  });
  document.querySelector("#removeDedication").addEventListener("click", async () => {
    const project = projectRef.value;
    const page = project.pages?.find((item) => item.type === "dedication");
    if (!page) return;
    delete page.artVariants.dedication;
    delete page.printArtVariants.dedication;
    document.querySelector("#dedicationPageImage").value = "";
    document.querySelector("#dedicationThumbnail").src = "";
    projectRef.value = await request(`/api/projects/${encodeURIComponent(project.project.slug)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(project),
    });
    document.querySelector("#detailsStatus").textContent = "Dedication image removed.";
  });
  document.querySelector("#saveDetails").addEventListener("click", async () => {
    try {
      await saveDetails(projectRef, callbacks);
    } catch (error) {
      callbacks.status(error.message);
    }
  });
}
