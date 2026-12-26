import { request, multipart } from "../api.js";
import { formToProject } from "../form.js";

function tagEditor(container, values) {
  container.replaceChildren();
  values.forEach((value) => addTag(container, value));
  const add = document.createElement("button");
  add.type = "button";
  add.className = "add-tag";
  add.textContent = "+";
  add.setAttribute("aria-label", `Add ${container.id === "occasionTags" ? "occasion" : "recipient"}`);
  add.addEventListener("click", () => {
    const row = addTag(container, "");
    row.querySelector("input").focus();
  });
  container.append(add);
}
function addTag(container, value) {
  const row = document.createElement("span");
  row.className = "tag";
  const input = document.createElement("input");
  input.value = value;
  input.placeholder = "Tag";
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "remove-inline";
  remove.textContent = "Remove";
  remove.setAttribute("aria-label", "Remove tag");
  remove.addEventListener("click", () => row.remove());
  row.append(input, remove);
  container.insertBefore(row, container.querySelector(".add-tag"));
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && input.value.trim()) {
      event.preventDefault();
      const next = addTag(container, "");
      next.querySelector("input").focus();
    }
  });
  return row;
}
function tagValues(container) {
  return [...container.querySelectorAll("input")].map((input) => input.value.trim()).filter(Boolean);
}

export function fillDetails(project) {
  const book = project.project;
  document.querySelector("#bookName").value = book.title ?? "";
  document.querySelector("#bookDescription").value = book.description ?? "";
  document.querySelector("#bookAge").value = book.ageGroup ?? "";
  document.querySelector("#bookTheme").value = book.theme ?? "";
  document.querySelector("#bookIsNew").checked = book.isNew === true;
  document.querySelector("#bookTrending").checked = book.trending === true;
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
  const count = Math.max(0, Number(document.querySelector("#characterCount").value) || 0);
  const current = project.characters ?? [];
  for (let index = 0; index < count; index += 1) {
    const character = current[index] ?? { id: `c${index + 1}`, label: index === 0 ? "Child" : `Character ${index + 1}`, gender: "child", nameField: { maxLength: 30 }, choices: [] };
    const row = document.createElement("div");
    row.className = "character-row";
    row.innerHTML = `<label>Label <input class="character-label"></label><label>Gender <select class="character-gender"><option value="child">Child</option><option value="boy">Boy</option><option value="girl">Girl</option><option value="male">Male</option><option value="female">Female</option><option value="none">None</option><option value="both">Both</option><option value="adult">Adult</option></select></label><label>Maximum name length <input class="character-max" type="number" min="2" value="30"></label><label class="check-label"><input class="character-spectacled" type="checkbox"> Spectacled</label>`;
    row.querySelector(".character-label").value = character.label;
    row.querySelector(".character-gender").value = character.gender;
    row.querySelector(".character-max").value = character.nameField?.maxLength ?? 30;
    row.querySelector(".character-spectacled").checked = character.spectacled === true;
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
    row.innerHTML = `<label><input type="checkbox" class="format-enabled"> ${format}</label><label>Price in ₹ <input class="format-price" type="number" min="0" step="0.01"></label><span></span><span></span>`;
    row.querySelector(".format-enabled").checked = value.enabled;
    row.querySelector(".format-price").value = ((value.pricePaise ?? 0) / 100).toFixed(2);
    row.dataset.format = format;
    container.append(row);
  });
}

function renderCoverColors(colors, project) {
  const container = document.querySelector("#coverColors");
  container.replaceChildren();
  const list = document.createElement("div");
  list.className = "cover-color-list";
  container.append(list);
  const values = colors.length ? colors : [{ id: "default", label: "Default", color: "#ffffff" }];
  values.forEach((color, index) => addCoverColor(list, color, index, project));
  const add = document.createElement("button");
  add.type = "button";
  add.className = "add-inline";
  add.textContent = "+";
  add.setAttribute("aria-label", "Add cover colour");
  add.addEventListener("click", () => addCoverColor(list, {
    id: `color${list.children.length + 1}`,
    label: "",
    color: "#ffffff",
  }, list.children.length, project));
  container.append(add);
}
function addCoverColor(container, color, index, project) {
  const row = document.createElement("div");
  row.className = "cover-color-row";
  row.innerHTML = `<input class="cover-color-label" placeholder="Colour name" aria-label="Cover colour name"><input class="cover-color-value" type="color" aria-label="Cover colour"><label>Front cover image <input class="cover-front-image" type="file" accept="image/*"></label><label>Back cover image <input class="cover-back-image" type="file" accept="image/*"></label><button type="button" class="remove-inline">Remove</button>`;
  row.querySelector(".cover-color-label").value = color.label;
  row.querySelector(".cover-color-value").value = color.color;
  row.dataset.id = color.id || `color${index + 1}`;
  row.dataset.frontImage = color.frontImage || "";
  row.dataset.backImage = color.backImage || "";
  const bindCoverImage = (input, side) => {
    input.addEventListener("change", async () => {
      const file = input.files?.[0];
      if (!file || !project) return;
      try {
        const uploaded = await multipart(`/api/projects/${encodeURIComponent(project.project.slug)}/upload`, file, { folder: "reference" });
        row.dataset[side === "front" ? "frontImage" : "backImage"] = uploaded.path;
      } catch (error) {
        document.querySelector("#detailsStatus").textContent = error.message;
      }
    });
  };
  bindCoverImage(row.querySelector(".cover-front-image"), "front");
  bindCoverImage(row.querySelector(".cover-back-image"), "back");
  row.querySelector("button").addEventListener("click", () => row.remove());
  container.append(row);
}

function renderAppearance(project) {
  const container = document.querySelector("#appearanceOptions");
  container.replaceChildren();
  const sections = [
    ["hairColor", "Hair colour", true],
    ["skinColor", "Skin colour", true],
    ["hairstyles", "Hairstyles", false],
    ["facialHair", "Facial hair", false],
  ];
  sections.forEach(([id, label, withColour]) => {
    const card = document.createElement("div");
    card.className = "card";
    card.dataset.choiceId = id;
    card.innerHTML = `<strong>${label}</strong><div class="choice-options"></div><button type="button" class="add-inline add-choice" aria-label="Add ${label} option">+</button>`;
    const options = card.querySelector(".choice-options");
    const choice = project.choices?.[id] ?? { options: [] };
    const defaults = choice.options?.length ? choice.options : [
      { id: "default", label: "Default", code: "A1", swatch: "#ffffff" },
    ];
    defaults.forEach((option) => addOptionRow(options, option, withColour, project));
    card.querySelector(".add-choice").addEventListener("click", () => addOptionRow(options, {
      label: "",
      code: `${options.children.length + 1}`,
      swatch: "#ffffff",
    }, withColour, project));
    container.append(card);
  });
  if (project.characters?.length) {
    const specsCard = document.createElement("div");
    specsCard.className = "card spectacles-card";
    specsCard.dataset.choiceId = "spectacles";
    specsCard.innerHTML = `<strong>Spectacles</strong><div class="spectacles-options"></div>`;
    const options = specsCard.querySelector(".spectacles-options");
    project.characters.forEach((character) => {
      const label = document.createElement("label");
      label.className = "spectacles-option";
      label.textContent = `${character.label} (${character.id})`;
      const select = document.createElement("select");
      select.className = "character-spectacles";
      select.dataset.characterId = character.id;
      select.replaceChildren(new Option("No", "no"), new Option("Yes", "yes"));
      select.value = character.spectacled ? "yes" : "no";
      select.addEventListener("change", () => {
        const row = [...document.querySelectorAll(".character-row")]
          .find((item) => item.dataset.id === character.id);
        if (row) row.querySelector(".character-spectacled").checked = select.value === "yes";
      });
      label.append(select);
      options.append(label);
    });
    container.append(specsCard);
  }
}
function addOptionRow(container, option, withColour = true, project = null) {
  const row = document.createElement("div");
  row.className = "option-row";
  const hairstyleImage = withColour ? "" : `<label>Image <input class="option-image" type="file" accept="image/*"><img class="option-image-preview" alt=""></label>`;
  row.innerHTML = `<label>Name <input class="option-name"></label>${withColour ? '<label>Colour <input class="option-swatch" type="color"></label>' : hairstyleImage}<button type="button" class="remove-inline">Remove</button><span></span>`;
  row.querySelector(".option-name").value = option.label;
  const swatch = row.querySelector(".option-swatch");
  if (swatch) swatch.value = option.swatch || "#ffffff";
  const image = row.querySelector(".option-image");
  const preview = row.querySelector(".option-image-preview");
  if (option.image && project) {
    row.dataset.image = option.image;
    preview.src = `/api/projects/${encodeURIComponent(project.project.slug)}/file?path=${encodeURIComponent(option.image)}`;
  }
  if (image) {
    image.addEventListener("change", async () => {
      const file = image.files?.[0];
      if (!file || !project) return;
      try {
        const uploaded = await multipart(`/api/projects/${encodeURIComponent(project.project.slug)}/upload`, file, { folder: "reference" });
        row.dataset.image = uploaded.path;
        preview.src = `/api/projects/${encodeURIComponent(project.project.slug)}/file?path=${encodeURIComponent(uploaded.path)}`;
      } catch (error) {
        document.querySelector("#detailsStatus").textContent = error.message;
      }
    });
  }
  row.querySelector("button").addEventListener("click", () => row.remove());
  container.append(row);
}

export function updatePageProgress(project) {
  const target = Number(document.querySelector("#targetPages").value) || 0;
  document.querySelector("#pageProgress").textContent = `${project.pages?.length ?? 0} of ${target} added`;
}

export function bindDetails(projectRef, callbacks) {
  document.querySelector("#addCharacter").addEventListener("click", () => {
    const input = document.querySelector("#characterCount");
    input.value = String((Number(input.value) || 0) + 1);
    renderCharacters(projectRef.value);
  });
  document.querySelector("#characterCount").addEventListener("change", () => {
    renderCharacters(projectRef.value);
    const count = Math.max(1, Number(document.querySelector("#characterCount").value) || 1);
    while (projectRef.value.characters.length < count) {
      const index = projectRef.value.characters.length;
      projectRef.value.characters.push({
        id: `c${index + 1}`,
        label: index === 0 ? "Child" : `Character ${index + 1}`,
        gender: "child",
        spectacled: false,
        nameField: { minLength: 2, maxLength: 30, pattern: "^[A-Za-z]+$", casing: "none" },
        choices: ["hairColor", "skinColor", "hairstyles", "facialHair", "spectacles"],
      });
    }
    if (projectRef.value.characters.length > count) {
      projectRef.value.characters = projectRef.value.characters.slice(0, count);
    }
  });
  document.querySelector("#targetPages").addEventListener("input", () => updatePageProgress(projectRef.value));
  document.querySelector("#frontCoverImage").addEventListener("change", async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    try {
      await multipart(`/api/projects/${encodeURIComponent(projectRef.value.project.slug)}/cover-upload`, file, { side: "front" });
      projectRef.value = await request(`/api/projects/${encodeURIComponent(projectRef.value.project.slug)}`);
      callbacks.status("Front cover uploaded.");
    } catch (error) { callbacks.status(error.message); }
  });
  document.querySelector("#backCoverImage").addEventListener("change", async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    try {
      await multipart(`/api/projects/${encodeURIComponent(projectRef.value.project.slug)}/cover-upload`, file, { side: "back" });
      projectRef.value = await request(`/api/projects/${encodeURIComponent(projectRef.value.project.slug)}`);
      callbacks.status("Back cover uploaded.");
    } catch (error) { callbacks.status(error.message); }
  });
  document.querySelector("#saveDetails").addEventListener("click", async () => {
    try {
      const form = collectDetails(projectRef.value);
      const updated = formToProject(projectRef.value, form);
      updated.targetPageCount = Number(document.querySelector("#targetPages").value) || 10;
      projectRef.value = await request(`/api/projects/${encodeURIComponent(updated.project.slug)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updated),
      });
      fillDetails(projectRef.value);
      callbacks.status("Details saved.");
    } catch (error) { callbacks.status(error.message); }
  });
}

function collectDetails(project) {
  const characters = [...document.querySelectorAll(".character-row")].map((row) => ({
    id: row.dataset.id,
    label: row.querySelector(".character-label").value,
    gender: row.querySelector(".character-gender").value,
    maxNameLength: Number(row.querySelector(".character-max").value),
    spectacled: row.querySelector(".character-spectacled").checked,
  }));
  const formats = {};
  document.querySelectorAll(".format-row").forEach((row) => {
    formats[row.dataset.format] = {
      enabled: row.querySelector(".format-enabled").checked,
      pricePaise: Number(row.querySelector(".format-price").value),
    };
  });
  const appearanceOptions = [...document.querySelectorAll("#appearanceOptions .card")]
    .filter((card) => card.dataset.choiceId !== "spectacles")
    .map((card) => ({
    id: card.dataset.choiceId,
    name: card.dataset.choiceId === "hairColor"
      ? "Hair colour"
      : card.dataset.choiceId === "skinColor"
        ? "Skin colour"
        : card.dataset.choiceId === "hairstyles"
          ? "Hairstyles"
          : "Facial hair",
    choices: [...card.querySelectorAll(".option-row")].map((row, index) => ({
      label: row.querySelector(".option-name").value,
      code: `${index + 1}`,
      swatch: row.querySelector(".option-swatch")?.value,
      image: row.dataset.image || undefined,
    })),
  }));
  const titleTemplate = project.project.titleTemplate || `{{${characters[0]?.id || "c1"}.name}} and the story`;
  return {
    title: document.querySelector("#bookName").value,
    titleTemplate,
    description: document.querySelector("#bookDescription").value,
    ageGroup: document.querySelector("#bookAge").value,
    theme: document.querySelector("#bookTheme").value,
    isNew: document.querySelector("#bookIsNew").checked,
    trending: document.querySelector("#bookTrending").checked,
    occasions: tagValues(document.querySelector("#occasionTags")),
    recipients: tagValues(document.querySelector("#recipientTags")),
    characters,
    formats,
    coverColors: [...document.querySelectorAll(".cover-color-row")].map((row, index) => ({
      id: row.dataset.id || `color${index + 1}`,
      label: row.querySelector(".cover-color-label").value.trim() || `Colour ${index + 1}`,
      color: row.querySelector(".cover-color-value").value,
      frontImage: row.dataset.frontImage || undefined,
      backImage: row.dataset.backImage || undefined,
    })),
    appearanceOptions,
  };
}
