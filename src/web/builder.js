const $ = (selector) => document.querySelector(selector);
const projectList = $("#projectList");
const workspace = $("#workspace");
const controls = [
  "bookTitle",
  "titleTemplate",
  "bookDescription",
  "bookAge",
  "bookTheme",
  "bookFeatured",
  "bookPublished",
  "recipientsJson",
  "canvasKind",
  "canvasWidthPx",
  "canvasHeightPx",
  "canvasWidthPt",
  "canvasHeightPt",
  "canvasSafeMarginPt",
  "sourceFolder",
  "sourcePattern",
  "portraitSourcePattern",
  "coverSource",
  "galleryPageNumbers",
  "maxPreviewWidth",
  "formatsJson",
  "coverColorsJson",
  "occasionsJson",
  "charactersJson",
  "choicesJson",
  "keyOrder",
  "variantSeparator",
];
let project = null;
let selectedLineId = "";
let matrix = [];
let saveTimer;
let fontTimer;
let history = [];
let future = [];
let isRendering = false;

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}
const page = selectedPage();
if (page) page.storyText = $("#storyText").value;

function slugify(value) {
  return value.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

async function request(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Builder request failed.");
  return result;
}

function selectedPage() {
  return project?.pages.find((page) => page.id === $("#pageSelect").value);
}

function getVariants() {
  const order = project.variants.keyOrder;
  return order.reduce((entries, choiceId) => {
    const choice = project.choices[choiceId];
    if (!choice?.options?.length) return [];
    return entries.flatMap((parts) =>
      choice.options.map((option) => [...parts, option]),
    );
  }, [[]]).map((options) => ({
    key: options.map((option) => option.code).join(project.variants.separator),
    options,
  }));
}

function tokenReplace(template) {
  const names = Object.fromEntries(project.characters.map((character) => {
    const rule = character.nameField;
    const mode = $("#sampleName").value;
    const custom = $("#customName").value || "Ari";
    const name = mode === "shortest"
      ? "A".repeat(rule.minLength)
      : mode === "longest"
        ? "A".repeat(rule.maxLength)
        : custom;
    return [character.id, applyCasing(name, rule.casing)];
  }));
  return template.replace(/\{\{([a-z][a-z0-9_-]*)\.name\}\}/g, (token, id) =>
    names[id] ?? token,
  );
}

function applyCasing(value, casing) {
  if (casing === "upper") return value.toUpperCase();
  if (casing === "lower") return value.toLowerCase();
  if (casing === "title") return value.replace(/\b\p{L}/gu, (letter) => letter.toUpperCase());
  return value;
}

function captureHistory() {
  if (!project || isRendering) return;
  const snapshot = clone(project);
  if (
    history.length &&
    JSON.stringify(history[history.length - 1]) === JSON.stringify(snapshot)
  ) {
    return;
  }
  history.push(snapshot);
  if (history.length > 50) history.shift();
  future = [];
  $("#undo").disabled = history.length < 2;
  $("#redo").disabled = future.length === 0;
}

function updateFromForm() {
  if (!project) return;
  project.project.title = $("#bookTitle").value;
  project.project.titleTemplate = $("#titleTemplate").value;
  project.project.description = $("#bookDescription").value;
  project.project.ageGroup = $("#bookAge").value;
  project.project.theme = $("#bookTheme").value;
  project.project.featured = $("#bookFeatured").checked;
  project.project.published = $("#bookPublished").checked;
  project.canvas = {
    ...project.canvas,
    kind: $("#canvasKind").value,
    widthPx: Number($("#canvasWidthPx").value),
    heightPx: Number($("#canvasHeightPx").value),
    widthPt: Number($("#canvasWidthPt").value),
    heightPt: Number($("#canvasHeightPt").value),
    safeMarginPt: Number($("#canvasSafeMarginPt").value),
  };
  project.artSource = {
    ...project.artSource,
    sourceFolder: $("#sourceFolder").value.trim(),
    sourcePattern: $("#sourcePattern").value.trim(),
    portraitSourcePattern: $("#portraitSourcePattern").value.trim(),
    coverSource: $("#coverSource").value.trim(),
    galleryPageNumbers: $("#galleryPageNumbers").value
      .split(",")
      .map((value) => Number(value.trim()))
      .filter((value) => Number.isSafeInteger(value) && value > 0),
    maxPreviewWidth: Number($("#maxPreviewWidth").value),
  };
  try {
    project.project.formats = JSON.parse($("#formatsJson").value || "{}");
    project.project.coverColors = JSON.parse($("#coverColorsJson").value || "[]");
    project.project.occasions = JSON.parse($("#occasionsJson").value || "[]");
    project.project.recipients = JSON.parse($("#recipientsJson").value || "[]");
    project.characters = JSON.parse($("#charactersJson").value || "[]");
    project.choices = JSON.parse($("#choicesJson").value || "{}");
    project.variants.keyOrder = $("#keyOrder").value.split(",").map((value) => value.trim()).filter(Boolean);
    project.variants.separator = $("#variantSeparator").value;
  } catch {
    $("#saveStatus").textContent = "JSON fields have invalid JSON; fix them before saving.";
    return;
  }
  renderVariants();
  renderCanvas();
  $("#projectJson").value = JSON.stringify(project, null, 2);
  scheduleSave();
}

function fillForm() {
  isRendering = true;
  $("#bookTitle").value = project.project.title;
  $("#titleTemplate").value = project.project.titleTemplate;
  $("#bookSlug").value = project.project.slug;
  $("#bookDescription").value = project.project.description;
  $("#bookAge").value = project.project.ageGroup;
  $("#bookTheme").value = project.project.theme;
  $("#bookFeatured").checked = Boolean(project.project.featured);
  $("#bookPublished").checked = Boolean(project.project.published);
  $("#canvasKind").value = project.canvas.kind;
  $("#canvasWidthPx").value = project.canvas.widthPx;
  $("#canvasHeightPx").value = project.canvas.heightPx;
  $("#canvasWidthPt").value = project.canvas.widthPt;
  $("#canvasHeightPt").value = project.canvas.heightPt;
  $("#canvasSafeMarginPt").value = project.canvas.safeMarginPt;
  $("#sourceFolder").value = project.artSource?.sourceFolder ?? "";
  $("#sourcePattern").value = project.artSource?.sourcePattern ?? "{variant}/{variant}/{page}.jpg";
  $("#portraitSourcePattern").value =
    project.artSource?.portraitSourcePattern ??
    project.artSource?.portraitPattern ??
    "";
  $("#coverSource").value = project.artSource?.coverSource ?? "";
  $("#galleryPageNumbers").value =
    (project.artSource?.galleryPageNumbers ?? []).join(", ");
  $("#maxPreviewWidth").value = project.artSource?.maxPreviewWidth ?? project.canvas.widthPx;
  $("#formatsJson").value = JSON.stringify(project.project.formats, null, 2);
  $("#coverColorsJson").value = JSON.stringify(project.project.coverColors, null, 2);
  $("#occasionsJson").value = JSON.stringify(project.project.occasions, null, 2);
  $("#recipientsJson").value = JSON.stringify(project.project.recipients ?? [], null, 2);
  $("#charactersJson").value = JSON.stringify(project.characters, null, 2);
  $("#choicesJson").value = JSON.stringify(project.choices, null, 2);
  $("#keyOrder").value = project.variants.keyOrder.join(", ");
  $("#variantSeparator").value = project.variants.separator;
  $("#projectJson").value = JSON.stringify(project, null, 2);
  $("#pageSelect").replaceChildren(...project.pages.map((page) => new Option(
    `${page.number}: ${page.id}`,
    page.id,
  )));
  $("#storyText").value = project.pages[0]?.storyText ?? "";
  selectedLineId = project.pages[0]?.lines[0]?.id ?? "";
  renderVariants();
  renderFonts();
  renderCanvas();
  workspace.hidden = false;
  isRendering = false;
}

function renderVariants() {
  if (!project) return;
  const variants = getVariants();
  $("#variantSelect").replaceChildren(...variants.map(({ key }) => new Option(key, key)));
  $("#variantSummary").textContent = `${variants.length} variants: ${variants.map(({ key }) => key).join(", ")}`;
}

function setLineValue(lineId, field, value) {
  const page = selectedPage();
  const line = page?.lines.find((entry) => entry.id === lineId);
  if (!line) return;
  captureHistory();
  if (field.startsWith("boxPt.")) {
    line.boxPt[field.slice(6)] = Number(value);
  } else if (field === "sizePt" || field === "lineHeightPt") {
    line[field] = Number(value);
  } else {
    line[field] = value;
  }
  renderCanvas();
  $("#projectJson").value = JSON.stringify(project, null, 2);
  scheduleSave();
}

function renderLineControls(line) {
  const container = $("#lineControls");
  container.replaceChildren();
  if (!line) return;
  const page = selectedPage();
  const row = document.createElement("fieldset");
  const legend = document.createElement("legend");
  legend.textContent = `Line: ${line.id}`;
  row.append(legend);
  const fields = [
    ["X pt", "boxPt.x", line.boxPt.x],
    ["Y pt", "boxPt.y", line.boxPt.y],
    ["Width pt", "boxPt.w", line.boxPt.w],
    ["Height pt", "boxPt.h", line.boxPt.h],
    ["Size pt", "sizePt", line.sizePt],
    ["Line height pt", "lineHeightPt", line.lineHeightPt],
  ];
  fields.forEach(([label, field, value]) => {
    const input = document.createElement("input");
    input.type = "number";
    input.step = "0.5";
    input.value = value;
    input.addEventListener("change", () => setLineValue(line.id, field, input.value));
    row.append(makeLabel(label, input));
  });
  const template = document.createElement("textarea");
  template.value = line.template;
  template.addEventListener("change", () => setLineValue(line.id, "template", template.value));
  row.append(makeLabel("Template", template));
  const color = document.createElement("input");
  color.type = "color";
  color.value = line.color;
  color.addEventListener("input", () => setLineValue(line.id, "color", color.value));
  row.append(makeLabel("Text colour", color));
  row.append(selectField("Font", project.fonts.map((font) => [font.id, font.family]), line.fontId, (value) => setLineValue(line.id, "fontId", value)));
  row.append(selectField("Align", ["left", "center", "right"].map((value) => [value, value]), line.align, (value) => setLineValue(line.id, "align", value)));
  row.append(selectField("Vertical align", ["top", "middle", "bottom"].map((value) => [value, value]), line.valign, (value) => setLineValue(line.id, "valign", value)));
  const character = document.createElement("select");
  character.append(...project.characters.map((entry) => new Option(entry.id, entry.id)));
  const tokenButton = document.createElement("button");
  tokenButton.type = "button";
  tokenButton.textContent = "Insert {{c1.name}}";
  tokenButton.addEventListener("click", () => {
    const tokenId = character.value;
    template.setRangeText(`{{${tokenId}.name}}`, template.selectionStart, template.selectionEnd, "end");
    setLineValue(line.id, "template", template.value);
    renderLineControls(line);
  });
  row.append(makeLabel("Character token", character), tokenButton);
  const targetPage = document.createElement("select");
  targetPage.append(...project.pages.filter((entry) => entry.id !== page.id).map((entry) => new Option(`${entry.number}: ${entry.id}`, entry.id)));
  const copyButton = document.createElement("button");
  copyButton.type = "button";
  copyButton.textContent = "Copy line to page";
  copyButton.addEventListener("click", () => {
    const destination = project.pages.find((entry) => entry.id === targetPage.value);
    if (!destination) return;
    captureHistory();
    destination.lines.push({ ...clone(line), id: `${line.id}-copy-${Date.now().toString(36)}` });
    renderCanvas();
    scheduleSave();
  });
  row.append(targetPage, copyButton);
  container.append(row);
}

function makeLabel(text, field) {
  const label = document.createElement("label");
  label.append(document.createTextNode(text), field);
  return label;
}

function selectField(labelText, choices, selected, update) {
  const select = document.createElement("select");
  select.append(...choices.map(([value, label]) => new Option(label, value)));
  select.value = selected;
  select.addEventListener("change", () => update(select.value));
  return makeLabel(labelText, select);
}

function renderCanvas() {
  if (!project) return;
  const page = selectedPage();
  const variant = $("#variantSelect").value || getVariants()[0]?.key;
  const canvas = $("#editorCanvas");
  const image = $("#pageImage");
  canvas.style.aspectRatio = `${project.canvas.widthPx} / ${project.canvas.heightPx}`;
  canvas.style.width = "100%";
  const previewPath = `source/art/preview/${variant}/${page?.number}.webp`;
  image.src = `/api/projects/${encodeURIComponent(project.project.slug)}/file?path=${encodeURIComponent(previewPath)}`;
  image.onerror = () => {
    image.removeAttribute("src");
    image.alt = "Generate previews to view page artwork.";
  };
  canvas.querySelectorAll(".line-box,.guide,.reference-overlay").forEach((node) => node.remove());
  if ($("#safeGuide").checked) {
    const margin = project.canvas.safeMarginPt;
    const guide = document.createElement("div");
    guide.className = "guide";
    guide.style.inset = `${(margin / project.canvas.heightPt) * 100}% ${(margin / project.canvas.widthPt) * 100}%`;
    canvas.append(guide);
  }
  if ($("#centerGuide").checked) {
    const guide = document.createElement("div");
    guide.className = "guide";
    guide.style.left = "50%";
    guide.style.top = "0";
    guide.style.height = "100%";
    guide.style.width = "0";
    canvas.append(guide);
  }
  if (project.artSource?.referenceImage) {
    const reference = document.createElement("img");
    reference.className = "reference-overlay";
    reference.src = `/api/projects/${encodeURIComponent(project.project.slug)}/file?path=${encodeURIComponent(project.artSource.referenceImage)}`;
    reference.alt = "Temporary reference image";
    reference.style.cssText = `position:absolute;inset:0;width:100%;height:100%;opacity:${$("#referenceOpacity").value};pointer-events:none;`;
    canvas.append(reference);
  }
  page?.lines.forEach((line) => {
    const box = document.createElement("div");
    box.className = `line-box ${line.id === selectedLineId ? "selected" : ""}`;
    const name = project.characters[0]?.nameField;
    const text = tokenReplace(line.template);
    box.textContent = text;
    box.dataset.lineId = line.id;
    box.style.left = `${(line.boxPt.x / project.canvas.widthPt) * 100}%`;
    box.style.top = `${(line.boxPt.y / project.canvas.heightPt) * 100}%`;
    box.style.width = `${(line.boxPt.w / project.canvas.widthPt) * 100}%`;
    box.style.height = `${(line.boxPt.h / project.canvas.heightPt) * 100}%`;
    box.style.display = "flex";
    box.style.alignItems = ({ top: "flex-start", middle: "center", bottom: "flex-end" })[line.valign];
    box.style.justifyContent = ({ left: "flex-start", center: "center", right: "flex-end" })[line.align];
    box.style.textAlign = line.align;
    box.style.color = line.color;
    box.style.fontFamily = `"${project.fonts.find((font) => font.id === line.fontId)?.family ?? "serif"}",serif`;
    box.style.fontSize = `${(line.sizePt / project.canvas.widthPt) * 100}cqw`;
    box.style.lineHeight = String(line.lineHeightPt / line.sizePt);
    const handle = document.createElement("span");
    handle.className = "resize-handle";
    box.append(handle);
    box.addEventListener("pointerdown", (event) => startDrag(event, line, handle));
    box.addEventListener("click", () => {
      selectedLineId = line.id;
      renderLineControls(line);
      renderCanvas();
    });
    canvas.append(box);
    if (line.id === selectedLineId) renderLineControls(line);
    const overflowing = box.scrollWidth > box.clientWidth + 1 || box.scrollHeight > box.clientHeight + 1;
    const safe = name && (
      line.boxPt.x < project.canvas.safeMarginPt ||
      line.boxPt.y < project.canvas.safeMarginPt ||
      line.boxPt.x + line.boxPt.w > project.canvas.widthPt - project.canvas.safeMarginPt ||
      line.boxPt.y + line.boxPt.h > project.canvas.heightPt - project.canvas.safeMarginPt
    );
    if (line.id === selectedLineId && (overflowing || safe)) {
      $("#overflowWarning").textContent = [
        overflowing ? "Sample name may overflow this text box." : "",
        safe ? "Text box crosses the configured safe margin." : "",
      ].filter(Boolean).join(" ");
    }
  });
  if (!page?.lines.some((line) => line.id === selectedLineId)) {
    selectedLineId = "";
    $("#lineControls").replaceChildren();
    $("#overflowWarning").textContent = "";
  }
}

function startDrag(event, line, handle) {
  if (event.button !== 0) return;
  event.preventDefault();
  captureHistory();
  const canvas = $("#editorCanvas");
  const rect = canvas.getBoundingClientRect();
  const startX = event.clientX;
  const startY = event.clientY;
  const initial = clone(line.boxPt);
  const resizing = event.target === handle;
  const onMove = (moveEvent) => {
    const deltaX = ((moveEvent.clientX - startX) / rect.width) * project.canvas.widthPt;
    const deltaY = ((moveEvent.clientY - startY) / rect.height) * project.canvas.heightPt;
    line.boxPt = resizing
      ? { ...initial, w: Math.max(1, initial.w + deltaX), h: Math.max(1, initial.h + deltaY) }
      : { ...initial, x: Math.max(0, initial.x + deltaX), y: Math.max(0, initial.y + deltaY) };
    renderCanvas();
  };
  const onUp = () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    renderCanvas();
    $("#projectJson").value = JSON.stringify(project, null, 2);
    scheduleSave();
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp, { once: true });
}

function renderFonts() {
  $("#fontsList").replaceChildren(...project.fonts.map((font) => {
    const item = document.createElement("p");
    item.textContent = `${font.id}: ${font.family} · web ${font.web ? "uploaded" : "fallback"} · print ${font.print ? "uploaded" : "fallback"}`;
    return item;
  }));
}

function scheduleSave() {
  clearTimeout(saveTimer);
  $("#saveStatus").textContent = "Unsaved changes";
  saveTimer = setTimeout(saveProject, 650);
}

async function saveProject() {
  if (!project) return false;
  $("#saveStatus").textContent = "Saving…";
  try {
    project = await request(`/api/projects/${encodeURIComponent(project.project.slug)}`, {
      method: "PUT",
      body: JSON.stringify(project),
    });
    $("#projectJson").value = JSON.stringify(project, null, 2);
    $("#saveStatus").textContent = "Saved";
    return true;
  } catch (error) {
    $("#saveStatus").textContent = error.message;
    return false;
  }
}

async function refreshProjects() {
  const items = await request("/api/projects");
  projectList.replaceChildren(...items.map((item) => new Option(`${item.title} (${item.slug})`, item.slug)));
  const requestedProject = new URLSearchParams(window.location.search).get("project");
  if (requestedProject && items.some((item) => item.slug === requestedProject)) {
    projectList.value = requestedProject;
    await openProject(requestedProject);
  } else if (!project && items.length) {
    projectList.value = items[0].slug;
  }
}

async function openProject(slug) {
  project = await request(`/api/projects/${encodeURIComponent(slug)}`);
  history = [clone(project)];
  future = [];
  fillForm();
}

async function fileUpload(file, folder) {
  const data = btoa(String.fromCharCode(...new Uint8Array(await file.arrayBuffer())));
  return request(`/api/projects/${encodeURIComponent(project.project.slug)}/upload`, {
    method: "POST",
    body: JSON.stringify({ name: file.name, data, folder }),
  });
}

function setStatus(id, message) {
  $(id).textContent = message;
}

$("#openProject").addEventListener("click", () => {
  if (projectList.value) openProject(projectList.value).catch((error) => setStatus("#saveStatus", error.message));
});

$("#createProject").addEventListener("click", async () => {
  const slug = slugify($("#newSlug").value);
  if (!slug) return setStatus("#saveStatus", "Enter a valid project slug.");
  try {
    const blank = {
      schemaVersion: 1,
      project: {
        id: `book-${slug}`,
        slug,
        title: "Untitled book",
        titleTemplate: "{{c1.name}} and the story",
        description: "A personalized storybook.",
        ageGroup: "Ages 3–7",
        theme: "Story",
        occasions: [],
        recipients: [],
        featured: false,
        published: false,
        formats: { softcover: { pricePaise: 120000, enabled: true } },
        coverColors: [{ id: "default", label: "Default", color: "#ffffff" }],
        coverImage: "covers/cover.webp",
        galleryImages: [],
      },
      canvas: { kind: "spread", widthPx: 2560, heightPx: 1280, widthPt: 1280, heightPt: 640, safeMarginPt: 32 },
      fonts: [{ id: "serif", family: "serif", web: null, print: null }],
      characters: [{ id: "c1", label: "Child", gender: "child", nameField: { minLength: 2, maxLength: 30, pattern: "^[A-Za-z]+$", casing: "none" }, choices: ["appearance"] }],
      choices: { appearance: { label: "Appearance", options: [{ id: "default", label: "Default", code: "A1" }] } },
      variants: { keyOrder: ["appearance"], separator: "_" },
      pages: [{ id: "page-1", number: 1, lines: [] }],
      artSource: { sourceFolder: "source/art/original", sourcePattern: "{variant}/{variant}/{page}.jpg", maxPreviewWidth: 2560, galleryPageNumbers: [] },
    };
    await request("/api/projects", { method: "POST", body: JSON.stringify(blank) });
    await refreshProjects();
    await openProject(slug);
  } catch (error) {
    setStatus("#saveStatus", error.message);
  }
});

$("#saveProject").addEventListener("click", () => {
  updateFromForm();
  saveProject();
});

controls.forEach((id) => {
  $(`#${id}`).addEventListener("focus", captureHistory);
  $(`#${id}`).addEventListener("input", () => {
    updateFromForm();
  });
  $(`#${id}`).addEventListener("change", updateFromForm);
});

$("#pageSelect").addEventListener("change", () => {
  const page = selectedPage();
  selectedLineId = page?.lines[0]?.id ?? "";
  $("#storyText").value = page?.storyText ?? "";
  renderCanvas();
});
$("#storyText").addEventListener("focus", captureHistory);
$("#storyText").addEventListener("input", updateFromForm);
$("#variantSelect").addEventListener("change", renderCanvas);
["sampleName", "customName", "safeGuide", "centerGuide", "referenceOpacity"].forEach((id) =>
  $(`#${id}`).addEventListener("input", renderCanvas),
);

$("#addLine").addEventListener("click", () => {
  const page = selectedPage();
  if (!page) return;
  captureHistory();
  const id = `line-${Date.now().toString(36)}`;
  page.lines.push({
    id,
    template: "{{c1.name}}",
    fontId: project.fonts[0]?.id ?? "serif",
    boxPt: { x: 64, y: 64, w: 400, h: 40 },
    align: "left",
    valign: "top",
    sizePt: 24,
    lineHeightPt: 28,
    color: "#000000",
  });
  selectedLineId = id;
  renderCanvas();
  scheduleSave();
});

$("#duplicateLine").addEventListener("click", () => {
  const page = selectedPage();
  const line = page?.lines.find((entry) => entry.id === selectedLineId);
  if (!line) return;
  captureHistory();
  const copy = { ...clone(line), id: `${line.id}-copy-${Date.now().toString(36)}` };
  page.lines.push(copy);
  selectedLineId = copy.id;
  renderCanvas();
  scheduleSave();
});

$("#deleteLine").addEventListener("click", () => {
  const page = selectedPage();
  if (!page?.lines.some((entry) => entry.id === selectedLineId)) return;
  captureHistory();
  page.lines = page.lines.filter((entry) => entry.id !== selectedLineId);
  selectedLineId = page.lines[0]?.id ?? "";
  renderCanvas();
  scheduleSave();
});

$("#copyLine").addEventListener("click", () => {
  const targetId = prompt("Copy selected line to page number:");
  const destination = project.pages.find((page) => String(page.number) === targetId);
  const source = selectedPage()?.lines.find((line) => line.id === selectedLineId);
  if (!destination || !source) return;
  captureHistory();
  destination.lines.push({ ...clone(source), id: `${source.id}-copy-${Date.now().toString(36)}` });
  scheduleSave();
});

$("#undo").addEventListener("click", () => {
  if (history.length < 2) return;
  future.push(history.pop());
  project = clone(history.at(-1));
  fillForm();
});

$("#redo").addEventListener("click", () => {
  const next = future.pop();
  if (!next) return;
  history.push(next);
  project = clone(next);
  fillForm();
});

window.addEventListener("keydown", (event) => {
  if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key) || !project || event.target.matches("input,textarea,select")) return;
  const line = selectedPage()?.lines.find((entry) => entry.id === selectedLineId);
  if (!line) return;
  event.preventDefault();
  captureHistory();
  const delta = event.shiftKey ? 5 : 0.5;
  if (event.key === "ArrowUp") line.boxPt.y = Math.max(0, line.boxPt.y - delta);
  if (event.key === "ArrowDown") line.boxPt.y += delta;
  if (event.key === "ArrowLeft") line.boxPt.x = Math.max(0, line.boxPt.x - delta);
  if (event.key === "ArrowRight") line.boxPt.x += delta;
  renderCanvas();
  scheduleSave();
});

$("#scanArt").addEventListener("click", async () => {
  try {
    updateFromForm();
    const result = await request(`/api/projects/${encodeURIComponent(project.project.slug)}/scan`, { method: "POST", body: "{}" });
    matrix = result.matrix;
    $("#artMatrix").replaceChildren(...matrix.map((item) => {
      const row = document.createElement("p");
      row.textContent = `${item.variant} · page ${item.page}: ${item.present ? `${item.width}×${item.height}px${item.aspectMatches ? "" : " · wrong aspect"}` : item.warning}`;
      return row;
    }));
  } catch (error) {
    setStatus("#artMatrix", error.message);
  }
});

$("#importPreviews").addEventListener("click", async () => {
  try {
    await updateFromForm();
    const result = await request(`/api/projects/${encodeURIComponent(project.project.slug)}/import-art`, { method: "POST", body: "{}" });
    setStatus("#artMatrix", `Generated ${result.imported.length} previews. Masters remain in their source folder.`);
    renderCanvas();
  } catch (error) {
    setStatus("#artMatrix", error.message);
  }
});

$("#compareReference").addEventListener("click", async () => {
  try {
    if (!(await saveProject())) return;
    const result = await request(
      `/api/projects/${encodeURIComponent(project.project.slug)}/compare-reference`,
      {
        method: "POST",
        body: JSON.stringify({
          variant: $("#variantSelect").value,
          pageNumber: selectedPage()?.number,
        }),
      },
    );
    $("#artMatrix").textContent =
      `Compared ${result.variant}, page ${result.page}: mean pixel difference ` +
      `${result.meanDifferencePercent}% (maximum channel difference ${result.maximumChannelDifference}/255).`;
  } catch (error) {
    setStatus("#artMatrix", error.message);
  }
});

$("#addFont").addEventListener("click", async () => {
  const id = $("#fontId").value.trim();
  const family = $("#fontFamily").value.trim();
  if (!/^[a-z0-9_-]+$/i.test(id) || !family) return setStatus("#fontReport", "Enter a font ID and family.");
  try {
    const entry = project.fonts.find((font) => font.id === id) ?? { id, family, web: null, print: null };
    entry.family = family;
    const webFile = $("#webFont").files[0];
    const printFile = $("#printFont").files[0];
    if (webFile) entry.web = (await fileUpload(webFile, "fonts")).path;
    if (printFile) entry.print = (await fileUpload(printFile, "fonts")).path;
    if (!project.fonts.some((font) => font.id === id)) project.fonts.push(entry);
    renderFonts();
    if (entry.web) {
      const coverage = await request(`/api/projects/${encodeURIComponent(project.project.slug)}/font-coverage`, {
        method: "POST",
        body: JSON.stringify({ path: entry.web }),
      });
      $("#fontReport").textContent = `${coverage.family}: missing glyphs ${coverage.missing.join(" ") || "none"}`;
    }
    $("#projectJson").value = JSON.stringify(project, null, 2);
    scheduleSave();
  } catch (error) {
    setStatus("#fontReport", error.message);
  }
});

$("#referenceFile").addEventListener("change", async () => {
  const file = $("#referenceFile").files[0];
  if (!file) return;
  try {
    const result = await fileUpload(file, "reference");
    project.artSource.referenceImage = result.path;
    await saveProject();
    renderCanvas();
  } catch (error) {
    setStatus("#overflowWarning", error.message);
  }
});

$("#validateProject").addEventListener("click", async () => {
  try {
    if (!(await saveProject())) return;
    const result = await request(`/api/projects/${encodeURIComponent(project.project.slug)}/validate`, { method: "POST", body: "{}" });
    $("#validationReport").textContent = JSON.stringify(result.issues, null, 2) || "No validation issues.";
    $("#exportResult").textContent = "";
  } catch (error) {
    setStatus("#validationReport", error.message);
  }
});

$("#exportProject").addEventListener("click", async () => {
  try {
    if (!(await saveProject())) return;
    const result = await request(`/api/projects/${encodeURIComponent(project.project.slug)}/export`, { method: "POST", body: "{}" });
    $("#exportResult").textContent = JSON.stringify(result, null, 2);
  } catch (error) {
    setStatus("#exportResult", error.message);
  }
});

$("#publishProject").addEventListener("click", async () => {
  try {
    const packageName = prompt("Export folder name, for example book-slug-v1:");
    if (!packageName) return;
    const result = await request(`/api/projects/${encodeURIComponent(project.project.slug)}/publish`, {
      method: "POST",
      body: JSON.stringify({ packageName }),
    });
    $("#exportResult").textContent = JSON.stringify(result, null, 2);
  } catch (error) {
    setStatus("#exportResult", error.message);
  }
});

$("#firebasePublish").addEventListener("click", async () => {
  try {
    await request(`/api/projects/${encodeURIComponent(project.project.slug)}/publish/firebase`, { method: "POST", body: "{}" });
  } catch (error) {
    setStatus("#exportResult", error.message);
  }
});

$("#applyJson").addEventListener("click", () => {
  try {
    const next = JSON.parse($("#projectJson").value);
    if (next.project?.slug !== project.project.slug) throw new Error("Project slug cannot be changed.");
    captureHistory();
    project = next;
    fillForm();
    scheduleSave();
  } catch (error) {
    setStatus("#saveStatus", error.message);
  }
});

$("#customName").addEventListener("input", renderCanvas);

refreshProjects().catch((error) => setStatus("#saveStatus", error.message));
