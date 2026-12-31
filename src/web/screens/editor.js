import { request, multipart } from "../api.js";
import { getStoryPages, getVariants, variantLabel as formatVariantLabel } from "../../lib/variants.js";
import { renumberStoryPages } from "../../lib/pageVariants.js";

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

  function pageCanvas() {
    return page()?.canvas ?? project().canvas;
  }

  function activeCanvas() {
    const dimensions = page()?.artDimensions?.[selectedVariantKey];
    return dimensions
      ? { ...pageCanvas(), widthPx: dimensions.width, heightPx: dimensions.height }
      : pageCanvas();
  }

  function selectedLine() {
    return page()?.lines?.find((item) => item.id === selectedLineId);
  }

  function status(message) {
    document.querySelector("#pageStatus").textContent = message;
  }

  function renumberPages() {
    renumberStoryPages(project().pages);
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

  function renderVariantGrid() {
      const grid = document.querySelector("#variantGrid");
      grid.replaceChildren();
      const pages = getStoryPages(project()?.pages ?? []);
      const variantMap = new Map();
      for (const item of pages) {
        for (const variant of getVariants(project(), item)) variantMap.set(variant.key, variant);
      }
      const variants = [...variantMap.values()];
      const table = document.createElement("table");
      const head = document.createElement("tr");
      head.append(document.createElement("th"));
      for (const variant of variants) {
        const th = document.createElement("th");
        th.textContent = formatVariantLabel(project(), variant.options);
        head.append(th);
      }
      table.append(head);
      for (const item of pages) {
        const row = document.createElement("tr");
        const label = document.createElement("th");
        label.append(document.createTextNode(`Page ${item.number}`));
        const pageActions = document.createElement("div");
        pageActions.className = "page-row-actions";
        const pageIndex = pages.findIndex((entry) => entry.id === item.id);
        for (const [title, offset] of [["Up", -1], ["Down", 1]]) {
          const action = document.createElement("button");
          action.type = "button";
          action.className = "secondary";
          action.textContent = title;
          action.disabled = pageIndex + offset < 0 || pageIndex + offset >= pages.length;
          action.addEventListener("click", async () => {
            const target = pages[pageIndex + offset];
            if (!target) return;
            const currentIndex = project().pages.findIndex((entry) => entry.id === item.id);
            const targetIndex = project().pages.findIndex((entry) => entry.id === target.id);
            [project().pages[currentIndex], project().pages[targetIndex]] =
              [project().pages[targetIndex], project().pages[currentIndex]];
            renumberPages();
            await saveProject();
            renderVariantGrid();
          });
          pageActions.append(action);
        }
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "secondary";
        remove.textContent = "Delete";
        remove.addEventListener("click", async () => {
          if (!confirm("Delete this page?")) return;
          project().pages = project().pages.filter((entry) => entry.id !== item.id);
          if (selectedPageId === item.id) {
            selectedPageId = "";
            document.querySelector("#editorPanel").hidden = true;
          }
          renumberPages();
          await saveProject();
          renderVariantGrid();
        });
        pageActions.append(remove);
        label.append(pageActions);
        row.append(label);
        for (const variant of variants) {
          const cell = document.createElement("td");
          cell.dataset.variantKey = variant.key;
          const button = document.createElement("button");
          button.type = "button";
          const present = Boolean(item.artVariants?.[variant.key]);
          button.textContent = present ? "Present" : "Upload";
          button.className = present ? "secondary" : "";
          button.addEventListener("click", () => {
            if (present) {
              selectedVariantKey = variant.key;
              openPage(item.id);
            } else {
              pendingPage = item;
              pendingPageIsNew = false;
              selectedVariantKey = variant.key;
              document.querySelector("#pageUploadPanel").hidden = false;
              document.querySelector("#editorPanel").hidden = true;
              renderUploadVariants();
            }
          });
          cell.append(button);
          if (present) {
            const replace = document.createElement("button");
            replace.type = "button";
            replace.textContent = "Replace";
            replace.addEventListener("click", () => {
              pendingPage = item;
              pendingPageIsNew = false;
              selectedVariantKey = variant.key;
              document.querySelector("#pageUploadPanel").hidden = false;
              document.querySelector("#editorPanel").hidden = true;
              renderUploadVariants();
            });
            cell.append(replace);
            const remove = document.createElement("button");
            remove.type = "button";
            remove.textContent = "Remove";
            remove.className = "secondary";
            remove.addEventListener("click", async () => {
              if (!confirm("Remove this page variant image?")) return;
              delete item.artVariants[variant.key];
              delete item.printArtVariants?.[variant.key];
              await saveProject();
              renderVariantGrid();
            });
            cell.append(remove);
          }
          row.append(cell);
        }
        table.append(row);
      }
      grid.append(table);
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
    const canvas = pageCanvas();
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
      const currentCanvas = pageCanvas();
      const deltaX = (moveEvent.clientX - startX) / rect.width * currentCanvas.widthPt;
      const deltaY = (moveEvent.clientY - startY) / rect.height * currentCanvas.heightPt;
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
    const canvas = pageCanvas();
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
    const currentCanvas = pageCanvas();
    box.style.left = `${line.boxPt.x / currentCanvas.widthPt * 100}%`;
    box.style.top = `${line.boxPt.y / currentCanvas.heightPt * 100}%`;
    box.style.width = `${line.boxPt.w / currentCanvas.widthPt * 100}%`;
    box.style.height = `${line.boxPt.h / currentCanvas.heightPt * 100}%`;
    box.style.fontSize = `${line.sizePt / currentCanvas.widthPt * 100}cqw`;
    box.style.lineHeight = String(line.lineHeightPt / line.sizePt);
    box.style.textAlign = line.align;
    box.style.display = "flex";
    box.style.flexDirection = "column";
    box.style.justifyContent = line.valign === "middle" ? "center" :
      line.valign === "bottom" ? "flex-end" : "flex-start";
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
    const currentCanvas = activeCanvas();
    canvas.style.aspectRatio = `${currentCanvas.widthPx} / ${currentCanvas.heightPx}`;
    const image = document.createElement("img");
    image.alt = `Page ${currentPage.number}`;
    const path = currentPage.artVariants?.[selectedVariantKey]
      ?.replaceAll("{variant}", selectedVariantKey)
      ?.replaceAll("{page}", String(currentPage.number));
    image.addEventListener("load", () => {
      canvas.style.aspectRatio = `${image.naturalWidth} / ${image.naturalHeight}`;
    });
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
      document.querySelector("#lineHeight").value = String(line.lineHeightPt);
      document.querySelector("#textValign").value = line.valign ?? "top";
      document.querySelector("#boxX").value = String(line.boxPt.x);
      document.querySelector("#boxY").value = String(line.boxPt.y);
      document.querySelector("#boxW").value = String(line.boxPt.w);
      document.querySelector("#boxH").value = String(line.boxPt.h);
      document.querySelector("#sampleName").checked = line.template === "{{c1.name}}";
      document.querySelector("#overflowWarning").textContent =
        document.querySelector(`[data-line-id="${line.id}"]`)?.scrollHeight >
        document.querySelector(`[data-line-id="${line.id}"]`)?.clientHeight
          ? "Text overflow: content exceeds the box." : "";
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
    const requestedPresent = variants.find(({ key }) => key === requestedVariant && currentPage.artVariants?.[key]);
    selectedVariantKey = requestedPresent?.key ??
      variants.find(({ key }) => currentPage.artVariants?.[key])?.key ??
      variants[0]?.key ?? "";
    renderVariantGrid();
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
  }

  function renderUploadVariants() {
    const select = document.querySelector("#uploadVariant");
    const variants = getVariants(project(), pendingPage);
    select.replaceChildren(...variants.map(({ key, options }) => new Option(
      `${formatVariantLabel(project(), options)}${pendingPage?.artVariants?.[key] ? " (present)" : " (missing)"}`,
      key,
    )));
    select.value = variants.some(({ key }) => key === selectedVariantKey)
      ? selectedVariantKey
      : variants[0]?.key ?? "";
  }


  document.querySelector("#addPage").addEventListener("click", () => {
    if (!warnIfDirty(() => {})) return;
    renumberPages();
    const storyPages = getStoryPages(project().pages);
    const number = storyPages.length + 1;
    pendingPage = {
      id: `page-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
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
      await multipart(
        `/api/projects/${encodeURIComponent(project().project.slug)}/page-upload`,
        file,
        {
          variant,
          page: pendingPage.number,
          pageId: pendingPage.id,
          characterIds: (pendingPage.characterIds ?? project().characters.map(({ id }) => id)).join(","),
        },
      );
      const fresh = await request(`/api/projects/${encodeURIComponent(project().project.slug)}`);
      projectRef.value = fresh;
      pendingPage = fresh.pages.find((item) => item.id === pendingPage.id) ?? pendingPage;
      if (!fresh.pages.some((item) => item.id === pendingPage.id)) project().pages.push(pendingPage);
      pendingPageIsNew = false;
      renumberPages();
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

  document.querySelector("#addTextBox").addEventListener("click", () => addBox());
  document.querySelector("#deleteTextBox").addEventListener("click", () => {
    const currentPage = page();
    if (!currentPage || !selectedLineId) return;
    currentPage.lines = currentPage.lines.filter((line) => line.id !== selectedLineId);
    selectedLineId = currentPage.lines[0]?.id ?? "";
    dirty = true;
    renderEditor();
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
  document.querySelector("#lineHeight").addEventListener("change", (event) => {
    const line = selectedLine();
    if (line) line.lineHeightPt = Math.max(1, Number(event.target.value) || 1);
    dirty = true;
    renderEditor();
  });
  document.querySelector("#textValign").addEventListener("change", (event) => {
    const line = selectedLine();
    if (line) line.valign = event.target.value;
    dirty = true;
    renderEditor();
  });
  for (const [id, key] of [["boxX", "x"], ["boxY", "y"], ["boxW", "w"], ["boxH", "h"]]) {
    document.querySelector(`#${id}`).addEventListener("change", (event) => {
      const line = selectedLine();
      if (!line) return;
      clampBox(line, key, Number(event.target.value) || 0);
      dirty = true;
      renderEditor();
    });
  }
  document.querySelector("#sampleName").addEventListener("change", (event) => {
    const line = selectedLine();
    if (!line) return;
    line.template = event.target.checked ? "{{c1.name}}" : "";
    dirty = true;
    renderEditor();
  });
  const nudge = (dx, dy) => {
    const line = selectedLine();
    if (!line) return;
    clampBox(line, "x", line.boxPt.x + dx);
    clampBox(line, "y", line.boxPt.y + dy);
    dirty = true;
    renderEditor();
  };
  document.querySelector("#nudgeLeft").addEventListener("click", () => nudge(-1, 0));
  document.querySelector("#nudgeRight").addEventListener("click", () => nudge(1, 0));
  document.querySelector("#nudgeUp").addEventListener("click", () => nudge(0, -1));
  document.querySelector("#nudgeDown").addEventListener("click", () => nudge(0, 1));
  document.addEventListener("keydown", (event) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key) || !selectedLine()) return;
    if (!event.target.closest(".text-box")) return;
    event.preventDefault();
    nudge(event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0,
      event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0);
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
    } catch (error) {
      status(error.message);
    }
  });

  return {
    openPage,
    renderVariantGrid,
    isDirty: () => dirty,
    leave: (action) => warnIfDirty(action),
  };
}
