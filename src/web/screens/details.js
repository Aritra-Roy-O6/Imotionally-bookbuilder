import { request, multipart } from "../api.js";
import { formToProject } from "../form.js";

function tagEditor(container, values) {
  container.replaceChildren();
  values.forEach((value) => addTag(container, value));
  addTag(container, "");
}
function addTag(container, value) {
  const row = document.createElement("span");
  row.className = "tag";
  const input = document.createElement("input");
  input.value = value;
  input.placeholder = "Add tag";
  const remove = document.createElement("button");
  remove.type = "button";
  remove.textContent = "×";
  remove.addEventListener("click", () => row.remove());
  row.append(input, remove);
  container.append(row);
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && input.value.trim()) {
      event.preventDefault();
      addTag(container, "");
      container.lastElementChild.querySelector("input").focus();
    }
  });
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
  document.querySelector("#targetPages").value = project.targetPageCount ?? 10;
  document.querySelector("#characterCount").value = project.characters?.length ?? 1;
  tagEditor(document.querySelector("#occasionTags"), book.occasions ?? []);
  tagEditor(document.querySelector("#recipientTags"), book.recipients ?? []);
  renderCharacters(project);
  renderFormats(book.formats ?? {});
  renderCoverColors(book.coverColors ?? []);
  renderAppearance(project);
  updatePageProgress(project);
}

function renderCharacters(project) {
  const container = document.querySelector("#characters");
  container.replaceChildren();
  const count = Math.max(1, Number(document.querySelector("#characterCount").value) || 1);
  const current = project.characters ?? [];
  for (let index = 0; index < count; index += 1) {
    const character = current[index] ?? { id: `c${index + 1}`, label: index === 0 ? "Child" : `Character ${index + 1}`, gender: "child", nameField: { maxLength: 30 }, choices: [] };
    const row = document.createElement("div");
    row.className = "character-row";
    row.innerHTML = `<label>Label <input class="character-label"></label><label>Gender <select class="character-gender"><option value="child">Child</option><option value="boy">Boy</option><option value="girl">Girl</option><option value="male">Male</option><option value="female">Female</option><option value="none">None</option><option value="both">Both</option><option value="adult">Adult</option></select></label><label>Maximum name length <input class="character-max" type="number" min="2" value="30"></label><span></span>`;
    row.querySelector(".character-label").value = character.label;
    row.querySelector(".character-gender").value = character.gender;
    row.querySelector(".character-max").value = character.nameField?.maxLength ?? 30;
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

function renderCoverColors(colors) {
  const container = document.querySelector("#coverColors");
  container.replaceChildren();
  const color = colors[0] ?? { id: "default", label: "Default", color: "#ffffff" };
  const row = document.createElement("div");
  row.innerHTML = `<label>Cover colour <input id="coverColor" type="color"></label>`;
  row.querySelector("#coverColor").value = color.color;
  container.append(row);
}

function renderAppearance(project) {
  const container = document.querySelector("#appearanceOptions");
  container.replaceChildren();
  const entries = Object.entries(project.choices ?? {});
  if (!entries.length) {
    entries.push(["appearance", { label: "Appearance", options: [{ id: "default", label: "Default", code: "A1" }] }]);
  }
  entries.forEach(([id, choice], choiceIndex) => {
    const card = document.createElement("div");
    card.className = "card";
    card.dataset.choiceId = id;
    card.innerHTML = `<label>Option name <input class="choice-name"></label><div class="choice-options"></div><button type="button" class="secondary add-choice">Add choice</button>`;
    card.querySelector(".choice-name").value = choice.label;
    const options = card.querySelector(".choice-options");
    choice.options.forEach((option) => addOptionRow(options, option));
    card.querySelector(".add-choice").addEventListener("click", () => addOptionRow(options, { label: "", code: `${choiceIndex + 1}${options.children.length + 1}`, swatch: "#ffffff" }));
    container.append(card);
  });
}
function addOptionRow(container, option) {
  const row = document.createElement("div");
  row.className = "option-row";
  row.innerHTML = `<label>Name <input class="option-name"></label><label>Colour <input class="option-swatch" type="color"></label><button type="button" class="secondary">Remove</button><span></span>`;
  row.querySelector(".option-name").value = option.label;
  row.querySelector(".option-swatch").value = option.swatch || "#ffffff";
  row.querySelector("button").addEventListener("click", () => row.remove());
  container.append(row);
}

export function updatePageProgress(project) {
  const target = Number(document.querySelector("#targetPages").value) || 0;
  document.querySelector("#pageProgress").textContent = `${project.pages?.length ?? 0} of ${target} added`;
}

export function bindDetails(projectRef, callbacks) {
  document.querySelector("#characterCount").addEventListener("change", () => renderCharacters(projectRef.value));
  document.querySelector("#targetPages").addEventListener("input", () => updatePageProgress(projectRef.value));
  document.querySelector("#coverImage").addEventListener("change", async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    try {
      await multipart(`/api/projects/${encodeURIComponent(projectRef.value.project.slug)}/cover-upload`, file);
      callbacks.status("Cover image uploaded.");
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
  document.querySelector("#addAppearance").addEventListener("click", () => {
    const container = document.querySelector("#appearanceOptions");
    const id = `appearance${container.children.length + 1}`;
    const card = document.createElement("div");
    card.className = "card";
    card.dataset.choiceId = id;
    card.innerHTML = `<label>Option name <input class="choice-name" value="Appearance"></label><div class="choice-options"></div><button type="button" class="secondary add-choice">Add choice</button>`;
    addOptionRow(card.querySelector(".choice-options"), { label: "Default", code: "A1", swatch: "#ffffff" });
    card.querySelector(".add-choice").addEventListener("click", () => addOptionRow(card.querySelector(".choice-options"), { label: "", code: `A${card.querySelector(".choice-options").children.length + 1}`, swatch: "#ffffff" }));
    container.append(card);
  });
}

function collectDetails(project) {
  const characters = [...document.querySelectorAll(".character-row")].map((row) => ({
    id: row.dataset.id,
    label: row.querySelector(".character-label").value,
    gender: row.querySelector(".character-gender").value,
    maxNameLength: Number(row.querySelector(".character-max").value),
  }));
  const formats = {};
  document.querySelectorAll(".format-row").forEach((row) => {
    formats[row.dataset.format] = {
      enabled: row.querySelector(".format-enabled").checked,
      pricePaise: Number(row.querySelector(".format-price").value),
    };
  });
  const appearanceOptions = [...document.querySelectorAll("#appearanceOptions .card")].map((card) => ({
    id: card.dataset.choiceId,
    name: card.querySelector(".choice-name").value,
    choices: [...card.querySelectorAll(".option-row")].map((row, index) => ({
      label: row.querySelector(".option-name").value,
      code: `${card.dataset.choiceId.replace(/\D/g, "") || "1"}${index + 1}`,
      swatch: row.querySelector(".option-swatch").value,
    })),
  }));
  const titleTemplate = project.project.titleTemplate || `{{${characters[0]?.id || "c1"}.name}} and the story`;
  return {
    title: document.querySelector("#bookName").value,
    titleTemplate,
    description: document.querySelector("#bookDescription").value,
    ageGroup: document.querySelector("#bookAge").value,
    theme: document.querySelector("#bookTheme").value,
    occasions: tagValues(document.querySelector("#occasionTags")),
    recipients: tagValues(document.querySelector("#recipientTags")),
    characters,
    formats,
    coverColors: [{ id: "default", label: "Default", color: document.querySelector("#coverColor").value }],
    appearanceOptions,
  };
}
