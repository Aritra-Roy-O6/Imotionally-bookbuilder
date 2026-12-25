import { request, multipart } from "../api.js";

export function bindEditor(projectRef, callbacks) {
  let selectedPageId = "";
  let selectedLineId = "";
  let dirty = false;
  let pendingPage = null;

  function warnIfDirty(action) {
    if (!dirty || confirm("Discard unsaved page edits?")) {
      dirty = false;
      action();
      return true;
    }
    return false;
  }

  function getVariants() {
    const project = projectRef.value;
    const order = project.variants?.keyOrder ?? ["appearance"];
    return order.reduce((rows, choiceId) => {
      const options = project.choices?.[choiceId]?.options ?? [];
      return rows.flatMap((parts) => options.map((option) => [...parts, option]));
    }, [[]]).map((options) => ({
      key: options.map((option) => option.code).join(project.variants?.separator ?? "_"),
    }));
  }

  document.querySelector("#addPage").addEventListener("click", () => {
    if (!warnIfDirty(() => {})) return;
    const project = projectRef.value;
    const number = project.pages.length ? Math.max(...project.pages.map((page) => page.number)) + 1 : 1;
    pendingPage = { id: `page-${number}`, number, lines: [], storyText: "" };
    const variants = getVariants();
    const container = document.querySelector("#variantUploads");
    container.replaceChildren();
    variants.forEach(({ key }) => {
      const label = document.createElement("label");
      label.textContent = `${key} image`;
      const input = document.createElement("input");
      input.type = "file";
      input.accept = "image/*";
      input.dataset.variant = key;
      label.append(input);
      container.append(label);
    });
    document.querySelector("#pageUploadPanel").hidden = false;
  });

  document.querySelector("#cancelPageUpload").addEventListener("click", () => {
    document.querySelector("#pageUploadPanel").hidden = true;
  });

  document.querySelector("#variantUploads").addEventListener("change", async (event) => {
    const input = event.target;
    if (!input.files?.[0] || !pendingPage) return;
    try {
      await multipart(
        `/api/projects/${encodeURIComponent(projectRef.value.project.slug)}/page-upload`,
        input.files[0],
        { variant: input.dataset.variant, page: pendingPage.number },
      );
      const project = await request(`/api/projects/${encodeURIComponent(projectRef.value.project.slug)}`);
      projectRef.value = project;
      if ([...document.querySelectorAll("#variantUploads input")].every((item) => item.files?.length)) {
        project.pages.push(pendingPage);
        await saveProject(projectRef.value, project);
        projectRef.value = await request(`/api/projects/${encodeURIComponent(project.slug)}`);
        document.querySelector("#pageUploadPanel").hidden = true;
        openPage(pendingPage.id);
      }
    } catch (error) {
      document.querySelector("#pageStatus").textContent = error.message;
    }
  });

  async function saveProject(project) {
    project.updatedAt = new Date().toISOString();
    await request(`/api/projects/${encodeURIComponent(project.project.slug)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(project),
    });
  }

  function openPage(pageId) {
    const project = projectRef.value;
    const page = project.pages.find((item) => item.id === pageId);
    if (!page) return;
    selectedPageId = pageId;
    selectedLineId = "";
    dirty = false;
    document.querySelector("#editorPanel").hidden = false;
    document.querySelector("#nextPage").hidden = true;
    renderEditor();
    renderCarousel();
  }

  function firstVariantKey() {
    return getVariants()[0]?.key ?? "A1";
  }

  function renderEditor() {
    const project = projectRef.value;
    const page = project.pages.find((item) => item.id === selectedPageId);
    if (!page) return;
    const canvas = document.querySelector("#editorCanvas");
    canvas.replaceChildren();
    canvas.style.aspectRatio = `${project.canvas.widthPx} / ${project.canvas.heightPx}`;
    const image = document.createElement("img");
    image.alt = `Page ${page.number}`;
    image.src = `/api/projects/${encodeURIComponent(project.project.slug)}/file?path=${encodeURIComponent(`source/art/original/${firstVariantKey()}/${firstVariantKey()}/${page.number}.jpg`)}`;
    canvas.append(image);

    canvas.onclick = (event) => {
      if (event.target !== image) return;
      const rect = canvas.getBoundingClientRect();
      const id = `line-${Date.now().toString(36)}`;
      page.lines.push({
        id,
        template: "",
        fontId: project.fonts[0]?.id ?? "serif",
        boxPt: {
          x: ((event.clientX - rect.left) / rect.width) * project.canvas.widthPt,
          y: ((event.clientY - rect.top) / rect.height) * project.canvas.heightPt,
          w: project.canvas.widthPt * 0.3,
          h: project.canvas.heightPt * 0.08,
        },
        align: "left",
        valign: "top",
        sizePt: project.canvas.widthPt * 0.018,
        lineHeightPt: project.canvas.widthPt * 0.022,
        color: "#000000",
      });
      selectedLineId = id;
      dirty = true;
      renderEditor();
    };

    page.lines.forEach((line) => renderTextBox(line));
    renderToolbar();
  }

  function renderTextBox(line) {
    const project = projectRef.value;
    const page = project.pages.find((item) => item.id === selectedPageId);
    const canvas = document.querySelector("#editorCanvas");
    const box = document.createElement("div");
    box.className = `text-box${line.id === selectedLineId ? " selected" : ""}`;
    box.contentEditable = "true";
    box.style.left = `${line.boxPt.x / project.canvas.widthPt * 100}%`;
    box.style.top = `${line.boxPt.y / project.canvas.heightPt * 100}%`;
    box.style.width = `${line.boxPt.w / project.canvas.widthPt * 100}%`;
    box.style.height = `${line.boxPt.h / project.canvas.heightPt * 100}%`;
    box.style.fontSize = `${line.sizePt / project.canvas.widthPt * 100}cqw`;
    box.style.lineHeight = String(line.lineHeightPt / line.sizePt);
    box.style.textAlign = line.align;
    box.style.color = line.color;
    box.textContent = replaceTokens(line.template);
    box.addEventListener("focus", () => {
      selectedLineId = line.id;
      renderToolbar();
    });
    box.addEventListener("input", () => {
      line.template = box.innerText;
      dirty = true;
      checkOverflow(box);
    });
    box.addEventListener("pointerdown", (event) => startMove(event, line, box));
    const handle = document.createElement("span");
    handle.className = "resize-handle";
    box.append(handle);
    canvas.append(box);
  }

  function replaceTokens(template) {
    const project = projectRef.value;
    const sample = document.querySelector("#sampleName").value || "Ari";
    return template.replace(/\{\{([a-z][a-z0-9_-]*)\.name\}\}/g, (_token, id) => {
      const character = project.characters.find((item) => item.id === id);
      if (!character) return _token;
      return sample.slice(0, character.nameField.maxLength);
    });
  }

  function startMove(event, line, box) {
    if (event.button !== 0) return;
    const handle = event.target.classList.contains("resize-handle");
    event.preventDefault();
    const canvas = document.querySelector("#editorCanvas");
    const rect = canvas.getBoundingClientRect();
    const startX = event.clientX;
    const startY = event.clientY;
    const initial = { ...line.boxPt };
    const move = (moveEvent) => {
      const deltaX = (moveEvent.clientX - startX) / rect.width * projectRef.value.canvas.widthPt;
      const deltaY = (moveEvent.clientY - startY) / rect.height * projectRef.value.canvas.heightPt;
      if (handle) {
        line.boxPt.w = Math.max(1, initial.w + deltaX);
        line.boxPt.h = Math.max(1, initial.h + deltaY);
      } else {
        line.boxPt.x = Math.max(0, initial.x + deltaX);
        line.boxPt.y = Math.max(0, initial.y + deltaY);
      }
      renderEditor();
      dirty = true;
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", () => window.removeEventListener("pointermove", move), { once: true });
  }

  function checkOverflow(box) {
    document.querySelector("#overflowWarning").textContent =
      box.scrollWidth > box.clientWidth || box.scrollHeight > box.clientHeight
        ? "Warning: the preview name may overflow this text box."
        : "";
  }

  function renderToolbar() {
    const project = projectRef.value;
    const font = document.querySelector("#textFont");
    font.replaceChildren(...project.fonts.map((entry) => new Option(entry.family, entry.id)));
    const line = selectedLine();
    if (line) {
      font.value = line.fontId;
      document.querySelector("#textSize").value = String(line.sizePt);
      document.querySelector("#textColor").value = line.color;
      document.querySelector("#textAlign").value = line.align;
    }
    const chips = document.querySelector("#nameChips");
    chips.replaceChildren();
    project.characters.forEach((character) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "chip";
      button.textContent = `{{${character.id}.name}}`;
      button.addEventListener("click", () => {
        const line = selectedLine();
        if (!line) return;
        line.template += `{{${character.id}.name}}`;
        dirty = true;
        renderEditor();
      });
      chips.append(button);
    });
  }

  function selectedLine() {
    return projectRef.value.pages
      .find((page) => page.id === selectedPageId)?.lines
      .find((line) => line.id === selectedLineId);
  }

  ["textSize", "textColor", "textAlign", "textFont"].forEach((id) => {
    document.querySelector(`#${id}`).addEventListener("change", () => {
      const line = selectedLine();
      if (!line) return;
      if (id === "textSize") line.sizePt = Number(document.querySelector("#textSize").value);
      if (id === "textColor") line.color = document.querySelector("#textColor").value;
      if (id === "textAlign") line.align = document.querySelector("#textAlign").value;
      if (id === "textFont") line.fontId = document.querySelector("#textFont").value;
      line.lineHeightPt = line.sizePt * 1.2;
      dirty = true;
      renderEditor();
    });
  });
  document.querySelector("#deleteText").addEventListener("click", () => {
    const page = projectRef.value.pages.find((item) => item.id === selectedPageId);
    if (!page || !selectedLineId) return;
    page.lines = page.lines.filter((line) => line.id !== selectedLineId);
    selectedLineId = "";
    dirty = true;
    renderEditor();
  });
  document.querySelector("#savePage").addEventListener("click", async () => {
    try {
      const project = projectRef.value;
      await saveProject(project);
      const validation = await request(`/api/projects/${encodeURIComponent(project.project.slug)}/validate`, { method: "POST", body: "{}" });
      const errors = validation.issues.filter((issue) => issue.severity === "error");
      if (errors.length) throw new Error(errors.map((issue) => `${issue.path}: ${issue.message}`).join("\n"));
      dirty = false;
      document.querySelector("#pageStatus").textContent = "Page saved.";
      document.querySelector("#nextPage").hidden = false;
    } catch (error) {
      document.querySelector("#pageStatus").textContent = error.message;
    }
  });
  document.querySelector("#nextPage").addEventListener("click", () => document.querySelector("#addPage").click());

  document.querySelector("#uploadFont").addEventListener("click", async () => {
    const file = document.querySelector("#fontUpload").files[0];
    if (!file) return;
    try {
      const uploaded = await multipart(`/api/projects/${encodeURIComponent(projectRef.value.project.slug)}/upload`, file, { folder: "fonts" });
      const family = document.querySelector("#fontFamily").value.trim();
      const id = `font-${projectRef.value.fonts.length + 1}`;
      projectRef.value.fonts.push({ id, family, web: uploaded.path, print: uploaded.path });
      await saveProject(projectRef.value);
      renderToolbar();
    } catch (error) {
      document.querySelector("#pageStatus").textContent = error.message;
    }
  });

  document.querySelector("#sampleName").addEventListener("input", renderEditor);

  function renderCarousel() {
    const project = projectRef.value;
    const carousel = document.querySelector("#pageCarousel");
    carousel.replaceChildren();
    project.pages
      .slice()
      .sort((a, b) => a.number - b.number)
      .forEach((page, index) => {
        const card = document.createElement("div");
        card.className = "thumbnail";
        card.innerHTML = `<img alt=""><strong></strong><button type="button" class="secondary">Delete</button><button type="button" class="secondary">Move left</button>`;
        card.querySelector("img").src = `/api/projects/${encodeURIComponent(project.project.slug)}/file?path=${encodeURIComponent(`source/art/original/${firstVariantKey()}/${firstVariantKey()}/${page.number}.jpg`)}`;
        card.querySelector("strong").textContent = `Page ${page.number}`;
        card.addEventListener("click", (event) => {
          if (event.target.tagName === "BUTTON") return;
          warnIfDirty(() => openPage(page.id));
        });
        card.querySelectorAll("button")[0].addEventListener("click", () => {
          if (!confirm("Delete this page?")) return;
          project.pages = project.pages.filter((item) => item.id !== page.id);
          project.pages.forEach((item, pageIndex) => item.number = pageIndex + 1);
          saveProject(project).then(renderCarousel);
        });
        card.querySelectorAll("button")[1].addEventListener("click", () => {
          if (index === 0) return;
          [project.pages[index - 1], project.pages[index]] = [project.pages[index], project.pages[index - 1]];
          project.pages.forEach((item, pageIndex) => item.number = pageIndex + 1);
          saveProject(project).then(renderCarousel);
        });
        carousel.append(card);
      });
  }

  return { openPage, renderCarousel };
}
