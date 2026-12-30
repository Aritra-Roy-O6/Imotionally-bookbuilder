import { request, multipart } from "../api.js";
import { getVariants } from "../../lib/variants.js";

export function bindEditor(projectRef) {
  let selectedPageId = "";
  let selectedLineId = "";
  let selectedVariantKey = "";
  let dirty = false;
  let pendingPage = null;
  let pendingPageIsNew = false;

  function project() {
    return projectRef.value;
  }

  function page() {
    return project()?.pages?.find((item) => item.id === selectedPageId);
  }

  function selectedLine() {
    return page()?.lines?.find((item) => item.id === selectedLineId);
  }

  function status(message) {
    document.querySelector("#pageStatus").textContent = message;
  }

  function renumberPages() {
    project().pages.forEach((item, index) => {
      item.number = index + 1;
    });
  }

  async function saveProject() {
    const current = project();
    current.updatedAt = new Date().toISOString();
    projectRef.value = await request(`/api/projects/${encodeURIComponent(current.project.slug)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(current),
    });
  }

  function warnIfDirty(action) {
    if (!dirty || confirm("Discard unsaved page edits?")) {
      dirty = false;
      action();
      return true;
    }
    return false;
  }

  function renderVariantSelect() {
    const currentPage = page();
    const select = document.querySelector("#variantSelect");
    if (!currentPage) {
      select.replaceChildren();
      return;
    }
    const variants = getVariants(project(), currentPage);
    select.replaceChildren(...variants.map(({ key, options }) => {
      const missing = !currentPage.artVariants?.[key];
      return new Option(`${variantLabel(options)}${missing ? " (missing)" : ""}`, key);
    }));
    if (!variants.some(({ key }) => key === selectedVariantKey)) {
      selectedVariantKey = variants[0]?.key ?? "";
    }
    select.value = selectedVariantKey;
  }

  function renderMissingVariants() {
    const container = document.querySelector("#missingVariants");
    container.replaceChildren();
    for (const item of project()?.pages ?? []) {
      const missing = getVariants(project(), item)
        .filter(({ key }) => !item.artVariants?.[key])
        .map(({ key }) => key);
      const row = document.createElement("div");
      row.textContent = missing.length
        ? `Page ${item.number}: missing ${missing.join(", ")}`
        : `Page ${item.number}: all variants present`;
      container.append(row);
    }
  }

  function renderPageCharacters() {
    const container = document.querySelector("#pageCharacters");
    container.replaceChildren();
    const currentPage = page();
    for (const character of project().characters ?? []) {
      const label = document.createElement("label");
      const input = document.createElement("input");
      input.type = "checkbox";
      input.value = character.id;
      input.checked = currentPage?.characterIds?.includes(character.id) ??
        (currentPage ? true : false);
      input.addEventListener("change", async () => {
        if (!currentPage) return;
        currentPage.characterIds = [...container.querySelectorAll("input:checked")].map((entry) => entry.value);
        selectedVariantKey = "";
        await saveProject();
        renderVariantSelect();
        renderMissingVariants();
      });
      label.append(input, ` ${character.label}`);
      container.append(label);
    }
  }

  function renderInsertNameButtons() {
    const container = document.querySelector("#insertNameButtons");
    container.replaceChildren();
    for (const character of project().characters ?? []) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = `Insert ${character.label} name`;
      button.addEventListener("click", () => insertName(character.id));
      container.append(button);
    }
  }

  function insertName(characterId) {
    const line = selectedLine();
    const box = document.querySelector(`[data-line-id="${line?.id ?? ""}"]`);
    if (!line || !box) {
      status("Select a text box before inserting a name.");
      return;
    }
    box.focus();
    const token = `{{${characterId}.name}}`;
    const selection = window.getSelection();
    const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
    if (range && box.contains(range.commonAncestorContainer)) {
      range.deleteContents();
      range.insertNode(document.createTextNode(token));
      range.collapse(false);
    } else {
      box.append(document.createTextNode(token));
    }
    line.template = box.innerText;
    dirty = true;
  }

  function clampBox(line, key, value) {
    const canvas = project().canvas;
    if (key === "x") line.boxPt.x = Math.min(Math.max(0, value), canvas.widthPt - line.boxPt.w);
    if (key === "y") line.boxPt.y = Math.min(Math.max(0, value), canvas.heightPt - line.boxPt.h);
    if (key === "w") line.boxPt.w = Math.min(Math.max(1, value), canvas.widthPt - line.boxPt.x);
    if (key === "h") line.boxPt.h = Math.min(Math.max(1, value), canvas.heightPt - line.boxPt.y);
  }

  function startMove(event, line, box, resize) {
    if (event.button !== 0) return;
    event.preventDefault();
    const canvas = document.querySelector("#editorCanvas");
    const rect = canvas.getBoundingClientRect();
    const startX = event.clientX;
    const startY = event.clientY;
    const initial = { ...line.boxPt };
    const move = (moveEvent) => {
      const deltaX = (moveEvent.clientX - startX) / rect.width * project().canvas.widthPt;
      const deltaY = (moveEvent.clientY - startY) / rect.height * project().canvas.heightPt;
      if (resize) {
        clampBox(line, "w", initial.w + deltaX);
        clampBox(line, "h", initial.h + deltaY);
      } else {
        clampBox(line, "x", initial.x + deltaX);
        clampBox(line, "y", initial.y + deltaY);
      }
      renderEditor();
      dirty = true;
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", () => window.removeEventListener("pointermove", move), { once: true });
  }

  function addBox(x, y) {
    const currentPage = page();
    if (!currentPage || currentPage.type === "dedication") {
      status("Dedication pages do not have text boxes.");
      return;
    }
    if (!project().fonts?.length) {
      status("Add a font in details before adding text.");
      return;
    }
    const canvas = project().canvas;
    const width = canvas.widthPt * 0.5;
    const height = canvas.heightPt * 0.12;
    const line = {
      id: `line-${Date.now().toString(36)}`,
      template: "",
      fontId: project().fonts[0].id,
      boxPt: {
        x: Math.min(Math.max(0, x ?? canvas.widthPt * 0.25), canvas.widthPt - width),
        y: Math.min(Math.max(0, y ?? canvas.heightPt * 0.25), canvas.heightPt - height),
        w: width,
        h: height,
      },
      align: "left",
      valign: "top",
      sizePt: canvas.widthPt * 0.018,
      lineHeightPt: canvas.widthPt * 0.0216,
      color: "#000000",
    };
    currentPage.lines ??= [];
    currentPage.lines.push(line);
    selectedLineId = line.id;
    dirty = true;
    renderEditor();
    const box = document.querySelector(`[data-line-id="${line.id}"]`);
    box?.focus();
  }

  function renderTextBox(line) {
    const canvas = document.querySelector("#editorCanvas");
    const box = document.createElement("div");
    box.className = `text-box${line.id === selectedLineId ? " selected" : ""}`;
    box.dataset.lineId = line.id;
    box.contentEditable = "true";
    box.spellcheck = true;
    box.textContent = line.template;
    box.style.left = `${line.boxPt.x / project().canvas.widthPt * 100}%`;
    box.style.top = `${line.boxPt.y / project().canvas.heightPt * 100}%`;
    box.style.width = `${line.boxPt.w / project().canvas.widthPt * 100}%`;
    box.style.height = `${line.boxPt.h / project().canvas.heightPt * 100}%`;
    box.style.fontSize = `${line.sizePt / project().canvas.widthPt * 100}cqw`;
    box.style.lineHeight = String(line.lineHeightPt / line.sizePt);
    box.style.textAlign = line.align;
    box.style.color = line.color;
    box.style.fontFamily = project().fonts.find((font) => font.id === line.fontId)?.family ?? "sans-serif";
    box.addEventListener("pointerdown", () => {
      selectedLineId = line.id;
      document.querySelectorAll(".text-box").forEach((item) => item.classList.remove("selected"));
      box.classList.add("selected");
      renderToolbar();
    });
    box.addEventListener("input", () => {
      line.template = box.innerText;
      dirty = true;
    });
    const drag = document.createElement("span");
    drag.className = "drag-handle";
    drag.addEventListener("pointerdown", (event) => startMove(event, line, box, false));
    const resize = document.createElement("span");
    resize.className = "resize-handle";
    resize.addEventListener("pointerdown", (event) => startMove(event, line, box, true));
    box.append(drag, resize);
    canvas.append(box);
  }

  function renderEditor(skipToolbar = false) {
    const currentPage = page();
    const canvas = document.querySelector("#editorCanvas");
    canvas.replaceChildren();
    if (!currentPage) return;
    canvas.style.aspectRatio = `${project().canvas.widthPx} / ${project().canvas.heightPx}`;
    const image = document.createElement("img");
    image.alt = `Page ${currentPage.number}`;
    const path = currentPage.artVariants?.[selectedVariantKey]
      ?.replaceAll("{variant}", selectedVariantKey)
      ?.replaceAll("{page}", String(currentPage.number));
    image.src = path
      ? `/api/projects/${encodeURIComponent(project().project.slug)}/file?path=${encodeURIComponent(path)}`
      : "";
    canvas.append(image);
    if (currentPage.type !== "dedication") {
      for (const line of currentPage.lines ?? []) renderTextBox(line);
    }
    if (!skipToolbar) renderToolbar();
  }

  function renderToolbar() {
    const font = document.querySelector("#textFont");
    font.replaceChildren(...project().fonts.map((entry) => new Option(entry.family, entry.id)));
    const line = selectedLine();
    if (line) {
      font.value = line.fontId;
      document.querySelector("#textSize").value = String(line.sizePt);
      document.querySelector("#textColor").value = line.color;
      document.querySelector("#textAlign").value = line.align;
    }
    document.querySelector("#pageType").value = page()?.type ?? "story";
  }

  function openPage(pageId) {
    const currentPage = project()?.pages?.find((item) => item.id === pageId);
    if (!currentPage) return;
    selectedPageId = pageId;
    selectedLineId = currentPage.lines?.[0]?.id ?? "";
    const variants = getVariants(project(), currentPage);
    const requestedVariant = selectedVariantKey;
    selectedVariantKey = variants.some(({ key }) => key === requestedVariant)
      ? requestedVariant
      : variants.find(({ key }) => currentPage.artVariants?.[key])?.key ?? variants[0]?.key ?? "";
    renderVariantSelect();
    renderPageCharacters();
    renderMissingVariants();
    renderInsertNameButtons();
    const missing = !currentPage.artVariants?.[selectedVariantKey];
    if (!project().fonts?.length && currentPage.lines?.length) {
      document.querySelector("#editorPanel").hidden = true;
      status("Add a font in details before editing text.");
      return;
    }
    document.querySelector("#editorPanel").hidden = missing;
    document.querySelector("#pageUploadPanel").hidden = !missing;
    if (missing) {
      pendingPage = currentPage;
      pendingPageIsNew = false;
      renderUploadVariants();
    } else {
      renderEditor();
    }
    renderCarousel();
  }

  function renderUploadVariants() {
    const select = document.querySelector("#uploadVariant");
    const variants = getVariants(project(), pendingPage);
    select.replaceChildren(...variants.map(({ key, options }) => new Option(
      `${variantLabel(options)}${pendingPage?.artVariants?.[key] ? " (present)" : " (missing)"}`,
      key,
    )));
    select.value = variants.some(({ key }) => key === selectedVariantKey)
      ? selectedVariantKey
      : variants[0]?.key ?? "";
  }

  function variantLabel(options) {
    const entries = Object.entries(options ?? {});
    if (!entries.length) return "Default";
    return entries.map(([choiceKey, option]) => {
      const dot = choiceKey.indexOf(".");
      const characterId = dot >= 0 ? choiceKey.slice(0, dot) : "";
      const choiceId = dot >= 0 ? choiceKey.slice(dot + 1) : choiceKey;
      const character = project().characters?.find((item) => item.id === characterId);
      const choice = project().choices?.[choiceId]?.label;
      const prefix = character ? `${character.label} ${choice ?? choiceId}` : choice ?? choiceId;
      return `${prefix}: ${option.label}`;
    }).join(" · ");
  }

  function renderCarousel() {
    const carousel = document.querySelector("#pageCarousel");
    carousel.replaceChildren();
    for (const [index, item] of (project()?.pages ?? []).entries()) {
      const card = document.createElement("div");
      card.className = "thumbnail";
      const variant = getVariants(project(), item)[0]?.key;
      const imagePath = item.artVariants?.[variant];
      card.innerHTML = `<img alt=""><strong></strong><button type="button" class="secondary up">Up</button><button type="button" class="secondary down">Down</button><button type="button" class="secondary delete">Delete</button>`;
      if (imagePath) card.querySelector("img").src = `/api/projects/${encodeURIComponent(project().project.slug)}/file?path=${encodeURIComponent(imagePath)}`;
      card.querySelector("strong").textContent = `Page ${item.number} · ${item.type ?? "story"}`;
      card.addEventListener("click", (event) => {
        if (event.target.tagName === "BUTTON") return;
        warnIfDirty(() => openPage(item.id));
      });
      card.querySelector(".up").addEventListener("click", async () => {
        if (index === 0) return;
        [project().pages[index - 1], project().pages[index]] = [project().pages[index], project().pages[index - 1]];
        renumberPages();
        await saveProject();
        renderCarousel();
      });
      card.querySelector(".down").addEventListener("click", async () => {
        if (index === project().pages.length - 1) return;
        [project().pages[index], project().pages[index + 1]] = [project().pages[index + 1], project().pages[index]];
        renumberPages();
        await saveProject();
        renderCarousel();
      });
      card.querySelector(".delete").addEventListener("click", async () => {
        if (!confirm("Delete this page?")) return;
        project().pages = project().pages.filter((entry) => entry.id !== item.id);
        renumberPages();
        await saveProject();
        renderCarousel();
        renderMissingVariants();
      });
      carousel.append(card);
    }
  }

  document.querySelector("#addPage").addEventListener("click", () => {
    if (!warnIfDirty(() => {})) return;
    const number = project().pages.length
      ? Math.max(...project().pages.map((item) => item.number)) + 1
      : 1;
    pendingPage = {
      id: `page-${number}`,
      number,
      type: "story",
      characterIds: project().characters.map(({ id }) => id),
      artVariants: {},
      printArtVariants: {},
      lines: [],
      storyText: "",
    };
    pendingPageIsNew = true;
    const list = document.querySelector("#newPageCharacters");
    list.replaceChildren(...project().characters.map((character) => {
      const label = document.createElement("label");
      const input = document.createElement("input");
      input.type = "checkbox";
      input.value = character.id;
      input.checked = true;
      label.append(input, ` ${character.label}`);
      return label;
    }));
    document.querySelector("#pageUploadPanel").hidden = false;
    document.querySelector("#editorPanel").hidden = true;
    renderUploadVariants();
  });

  document.querySelector("#newPageCharacters").addEventListener("change", () => {
    if (!pendingPage || !pendingPageIsNew) return;
    pendingPage.characterIds = [...document.querySelectorAll("#newPageCharacters input:checked")]
      .map((input) => input.value);
    selectedVariantKey = "";
    renderUploadVariants();
  });

  document.querySelector("#pageImageInput").addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !pendingPage) return;
    try {
      const variant = document.querySelector("#uploadVariant").value;
      if (pendingPageIsNew) {
        pendingPage.characterIds = [...document.querySelectorAll("#newPageCharacters input:checked")]
          .map((input) => input.value);
      }
      const uploaded = await multipart(
        `/api/projects/${encodeURIComponent(project().project.slug)}/page-upload`,
        file,
        { variant, page: pendingPage.number },
      );
      pendingPage.artVariants ??= {};
      pendingPage.printArtVariants ??= {};
      pendingPage.artVariants[variant] = uploaded.path;
      pendingPage.printArtVariants[variant] = uploaded.path;
      const fresh = await request(`/api/projects/${encodeURIComponent(project().project.slug)}`);
      projectRef.value.canvas = fresh.canvas;
      projectRef.value.artSource = fresh.artSource;
      if (pendingPageIsNew) {
        project().pages.push(pendingPage);
        pendingPageIsNew = false;
      }
      await saveProject();
      document.querySelector("#pageUploadPanel").hidden = true;
      openPage(pendingPage.id);
    } catch (error) {
      status(error.message);
    }
  });

  document.querySelector("#cancelPageUpload").addEventListener("click", () => {
    document.querySelector("#pageUploadPanel").hidden = true;
    pendingPage = null;
  });

  document.querySelector("#variantSelect").addEventListener("change", (event) => {
    selectedVariantKey = event.target.value;
    openPage(selectedPageId);
  });

  document.querySelector("#addTextBox").addEventListener("click", () => addBox());
  document.querySelector("#deleteTextBox").addEventListener("click", () => {
    const currentPage = page();
    if (!currentPage || !selectedLineId) return;
    currentPage.lines = currentPage.lines.filter((line) => line.id !== selectedLineId);
    selectedLineId = currentPage.lines[0]?.id ?? "";
    dirty = true;
    renderEditor();
  });
  document.querySelector("#editorCanvas").addEventListener("click", (event) => {
    if (event.target.id === "editorCanvas" || event.target.tagName === "IMG") {
      const rect = event.currentTarget.getBoundingClientRect();
      addBox(
        (event.clientX - rect.left) / rect.width * project().canvas.widthPt,
        (event.clientY - rect.top) / rect.height * project().canvas.heightPt,
      );
    }
  });
  document.querySelector("#textFont").addEventListener("change", (event) => {
    const line = selectedLine();
    if (line) line.fontId = event.target.value;
    dirty = true;
    renderEditor();
  });
  document.querySelector("#textSize").addEventListener("change", (event) => {
    const line = selectedLine();
    if (line) line.sizePt = Math.max(1, Number(event.target.value) || 1);
    dirty = true;
    renderEditor();
  });
  document.querySelector("#textColor").addEventListener("change", (event) => {
    const line = selectedLine();
    if (line) line.color = event.target.value;
    dirty = true;
    renderEditor();
  });
  document.querySelector("#textAlign").addEventListener("change", (event) => {
    const line = selectedLine();
    if (line) line.align = event.target.value;
    dirty = true;
    renderEditor();
  });
  document.querySelector("#pageType").addEventListener("change", async (event) => {
    const currentPage = page();
    if (!currentPage) return;
    currentPage.type = event.target.value;
    if (currentPage.type === "dedication") currentPage.lines = [];
    dirty = true;
    renderEditor();
  });
  document.querySelector("#savePage").addEventListener("click", async () => {
    try {
      await saveProject();
      const validation = await request(
        `/api/projects/${encodeURIComponent(project().project.slug)}/validate-page`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pageId: selectedPageId }),
        },
      );
      const errors = validation.issues.filter((issue) => issue.severity === "error");
      if (errors.length) throw new Error(errors.map((issue) => `${issue.path}: ${issue.message}`).join("\n"));
      dirty = false;
      status("Page saved.");
      renderMissingVariants();
    } catch (error) {
      status(error.message);
    }
  });

  return {
    openPage,
    renderCarousel,
    renderVariantToolbar: renderMissingVariants,
  };
}
