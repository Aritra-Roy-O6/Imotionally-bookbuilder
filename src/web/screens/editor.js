import { request, multipart } from "../api.js";
import { normalizeProjectPages, getVariantPages, getNextVariantPage } from "../../lib/pageVariants.js";

export function bindEditor(projectRef, callbacks) {
  let selectedPageId = "";
  let selectedLineId = "";
  let dirty = false;
  let pendingPage = null;
  let pendingPageIsNew = false;
  let selectedVariantKey = "";
  const previewValues = new Map();
  const specSelections = new Map();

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

  function fillOptionSelect(id, choiceId) {
    const select = document.querySelector(id);
    if (!projectRef.value || !select) return;
    const previous = select.value;
    const aliases = {
      skinColor: ["skinColor", "skin", "skinTone", "tone"],
      hairColor: ["hairColor", "hair", "hairTone", "hairColour", "hairColorOptions"],
      hairstyles: ["hairstyles", "hairStyle", "hairStyles", "style", "hairstyle"],
      facialHair: ["facialHair", "facial", "beard"],
      spectacles: ["spectacles", "spectacled", "glasses"],
    }[choiceId] ?? [choiceId];
    let choice = aliases.map((alias) => projectRef.value.choices?.[alias]).find((entry) => entry?.options?.length);
    if (!choice) {
      choice = {
        skinColor: { label: "Skin", options: [{ id: "default", label: "Default", code: "S1" }] },
        hairColor: { label: "Hair colour", options: [{ id: "default", label: "Default", code: "H1" }] },
        hairstyles: { label: "Hairstyle", options: [{ id: "default", label: "Default", code: "A1" }] },
        facialHair: { label: "Facial hair", options: [{ id: "none", label: "None", code: "F1" }] },
        spectacles: { label: "Spectacles", options: [{ id: "no", label: "No", code: "S0" }, { id: "yes", label: "Yes", code: "S1" }] },
      }[choiceId];
    }
    const options = choice?.options ?? [];
    select.replaceChildren(...options.map((option) => new Option(option.label, option.code)));
    if (previous && options.some((option) => option.code === previous)) select.value = previous;
  }

  function renderVariantToolbar() {
    if (!projectRef.value) return;
    const normalized = normalizeProjectPages(projectRef.value.pages);
    if (JSON.stringify(normalized) !== JSON.stringify(projectRef.value.pages)) {
      projectRef.value.pages = normalized;
    }
    projectRef.value.pages = normalizeProjectPages(projectRef.value.pages);
    projectRef.value.choices = projectRef.value.choices ?? {};
    projectRef.value.choices.skinColor ??= { label: "Skin", options: [{ id: "default", label: "Default", code: "S1" }] };
    projectRef.value.choices.hairColor ??= { label: "Hair colour", options: [{ id: "default", label: "Default", code: "H1" }] };
    projectRef.value.choices.hairstyles ??= { label: "Hairstyle", options: [{ id: "default", label: "Default", code: "A1" }] };
    projectRef.value.choices.facialHair ??= { label: "Facial hair", options: [{ id: "none", label: "None", code: "F1" }] };
    projectRef.value.choices.spectacles ??= { label: "Spectacles", options: [{ id: "no", label: "No", code: "S0" }, { id: "yes", label: "Yes", code: "S1" }] };
    fillOptionSelect("#variantSkin", "skinColor");
    fillOptionSelect("#variantHair", "hairColor");
    fillOptionSelect("#variantHairstyle", "hairstyles");
    fillOptionSelect("#variantFacialHair", "facialHair");
    const specsContainer = document.querySelector("#variantSpecs");
    specsContainer.replaceChildren();
    projectRef.value.characters
      .filter((character) => character.spectacled)
      .forEach((character) => {
        const label = document.createElement("label");
        label.textContent = `${character.label} specs`;
        const select = document.createElement("select");
        select.className = "variant-spec";
        select.dataset.characterId = character.id;
        select.replaceChildren(new Option("No", "no"), new Option("Yes", "yes"));
        select.value = specSelections.get(character.id) ?? "no";
        select.addEventListener("change", () => {
          specSelections.set(character.id, select.value);
          selectedVariantKey = currentVariantKey();
          selectedPageId = "";
          selectedLineId = "";
          document.querySelector("#editorPanel").hidden = true;
          document.querySelector("#pageUploadPanel").hidden = true;
          renderCarousel();
          const pages = variantPages(projectRef.value);
          if (pages.length) openPage(pages[0].id);
        });
        label.append(select);
        specsContainer.append(label);
      });
    if (!selectedVariantKey) selectedVariantKey = currentVariantKey();
  }

  function currentVariantKey() {
    if (!projectRef.value) return "";
    const ids = ["#variantSkin", "#variantHair", "#variantHairstyle", "#variantFacialHair"];
    const codes = ids
      .map((id) => document.querySelector(id)?.value)
      .filter(Boolean);
    document.querySelectorAll(".variant-spec").forEach((select) => {
      codes.push(`${select.dataset.characterId}-${select.value}`);
    });
    return codes.join(projectRef.value.variants?.separator ?? "_");
  }

  function variantPages(project) {
    const key = selectedVariantKey || currentVariantKey();
    return getVariantPages(project.pages, key);
  }

  async function loadPublicFonts() {
    if (!projectRef.value) return;
    try {
      const fonts = await request("/api/fonts");
      let changed = false;
      fonts.forEach((font) => {
        if (!projectRef.value.fonts.some((item) => item.id === font.id)) {
          projectRef.value.fonts.push({ id: font.id, family: font.family, web: null, print: null });
          changed = true;
        }
        const styleId = `public-font-${font.id}`;
        if (!document.querySelector(`#${styleId}`)) {
          const style = document.createElement("style");
          style.id = styleId;
          const format = font.file.endsWith(".woff2")
            ? "woff2"
            : font.file.endsWith(".woff")
              ? "woff"
              : font.file.endsWith(".otf")
                ? "opentype"
                : "truetype";
          style.textContent = `@font-face { font-family: "${font.family.replaceAll('"', "")}"; src: url("${font.file}") format("${format}"); }`;
          document.head.append(style);
        }
      });
      if (changed) await saveProject(projectRef.value);
    } catch (error) {
      document.querySelector("#pageStatus").textContent = error.message;
    }
  }

  loadPublicFonts();
  renderVariantToolbar();

  ["#variantSkin", "#variantHair", "#variantHairstyle", "#variantFacialHair"].forEach((id) => {
    document.querySelector(id).addEventListener("change", () => {
      if (!warnIfDirty(() => {})) {
        renderVariantToolbar();
        return;
      }
      selectedVariantKey = currentVariantKey();
      selectedPageId = "";
      selectedLineId = "";
      document.querySelector("#pageUploadPanel").hidden = true;
      document.querySelector("#editorPanel").hidden = true;
      renderCarousel();
      const pages = variantPages(projectRef.value);
      if (pages.length) openPage(pages[0].id);
    });
  });

  document.querySelector("#addPage").addEventListener("click", () => {
    if (!warnIfDirty(() => {})) return;
    document.querySelector("#editorPanel").hidden = true;
    document.querySelector("#pageCarousel").hidden = false;
    const key = selectedVariantKey || currentVariantKey();
    const existing = getNextVariantPage(projectRef.value.pages, key);
    if (existing) {
      pendingPage = existing;
      pendingPageIsNew = false;
    } else {
      const logicalPages = normalizeProjectPages(projectRef.value.pages);
      const number = logicalPages.length
        ? Math.max(...logicalPages.map((page) => page.number)) + 1
        : 1;
      pendingPage = { id: `page-${number}`, number, art: "", printArt: "", artVariants: {}, printArtVariants: {}, lines: [], storyText: "" };
      projectRef.value.pages.push(pendingPage);
      pendingPageIsNew = true;
    }
    document.querySelector("#pageImageInput").value = "";
    document.querySelector("#pageUploadPanel").hidden = false;
  });

  document.querySelector("#cancelPageUpload").addEventListener("click", () => {
    document.querySelector("#pageUploadPanel").hidden = true;
  });

  document.querySelector("#pageImageInput").addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    if (!file || !pendingPage) return;
    try {
      const uploaded = await multipart(
        `/api/projects/${encodeURIComponent(projectRef.value.project.slug)}/page-upload`,
        file,
        { variant: selectedVariantKey || currentVariantKey(), page: pendingPage.number },
      );
      const project = await request(`/api/projects/${encodeURIComponent(projectRef.value.project.slug)}`);
      pendingPage.art = "source/art/original/{variant}/{variant}/{page}.jpg";
      pendingPage.printArt = "source/art/original/{variant}/{variant}/{page}.jpg";
      const variantKey = selectedVariantKey || currentVariantKey();
      pendingPage.artVariants = { ...(pendingPage.artVariants ?? {}), [variantKey]: uploaded.path };
      pendingPage.printArtVariants = { ...(pendingPage.printArtVariants ?? {}), [variantKey]: uploaded.path };
      delete pendingPage.variantKey;
      if (pendingPageIsNew && !project.pages.some((page) => page.id === pendingPage.id)) project.pages.push(pendingPage);
      project.pages = normalizeProjectPages(project.pages);
      projectRef.value = project;
      await saveProject(project);
      projectRef.value = await request(`/api/projects/${encodeURIComponent(project.project.slug)}`);
      document.querySelector("#pageUploadPanel").hidden = true;
      openPage(pendingPage.id);
    } catch (error) {
      document.querySelector("#pageStatus").textContent = error.message;
    }
  });

  async function saveProject(project) {
    project.pages = normalizeProjectPages(project.pages);
    project.updatedAt = new Date().toISOString();
    await request(`/api/projects/${encodeURIComponent(project.project.slug)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(project),
    });
  }

  function openPage(pageId) {
    const project = projectRef.value;
    project.pages = normalizeProjectPages(project.pages);
    const page = project.pages.find((item) => item.id === pageId);
    if (!page) return;
    const variantKey = selectedVariantKey || currentVariantKey();
    if (!page.artVariants?.[variantKey]) return;
    renderVariantToolbar();
    if (!page.lines.length) {
      page.lines.push({
        id: `line-${Date.now().toString(36)}`,
        template: "",
        fontId: project.fonts[0]?.id ?? "serif",
        boxPt: {
          x: project.canvas.widthPt * 0.1,
          y: project.canvas.heightPt * 0.1,
          w: project.canvas.widthPt * 0.8,
          h: project.canvas.heightPt * 0.12,
        },
        align: "left",
        valign: "top",
        sizePt: project.canvas.widthPt * 0.018,
        lineHeightPt: project.canvas.widthPt * 0.0216,
        color: "#000000",
        changeableDefaults: [],
      });
    }
    selectedPageId = pageId;
    selectedLineId = page.lines[0]?.id ?? "";
    dirty = false;
    document.querySelector("#editorPanel").hidden = false;
    document.querySelector("#nextPage").hidden = true;
    renderEditor();
    renderCarousel();
  }

  function firstVariantKey() {
    return getVariants()[0]?.key ?? "A1";
  }

  function renderEditor(skipToolbar = false) {
    const project = projectRef.value;
    const page = project.pages.find((item) => item.id === selectedPageId);
    if (!page) return;
    const canvas = document.querySelector("#editorCanvas");
    canvas.replaceChildren();
    canvas.style.aspectRatio = `${project.canvas.widthPx} / ${project.canvas.heightPx}`;
    const image = document.createElement("img");
    image.alt = `Page ${page.number}`;
    const variantKey = selectedVariantKey || currentVariantKey();
    const imagePath = (page.artVariants?.[variantKey] || page.art || `source/art/original/${variantKey}/${variantKey}/${page.number}.jpg`)
      .replaceAll("{variant}", variantKey)
      .replaceAll("{page}", String(page.number));
    image.src = `/api/projects/${encodeURIComponent(project.project.slug)}/file?path=${encodeURIComponent(imagePath)}`;
    canvas.append(image);

    page.lines.forEach((line) => renderTextBox(line));
    if (!skipToolbar) renderToolbar();
  }

  function renderTextBox(line) {
    const project = projectRef.value;
    const page = project.pages.find((item) => item.id === selectedPageId);
    const canvas = document.querySelector("#editorCanvas");
    const box = document.createElement("div");
    box.className = `text-box${line.id === selectedLineId ? " selected" : ""}`;
    box.contentEditable = "false";
    box.style.left = `${line.boxPt.x / project.canvas.widthPt * 100}%`;
    box.style.top = `${line.boxPt.y / project.canvas.heightPt * 100}%`;
    box.style.width = `${line.boxPt.w / project.canvas.widthPt * 100}%`;
    box.style.height = `${line.boxPt.h / project.canvas.heightPt * 100}%`;
    box.style.fontSize = `${line.sizePt / project.canvas.widthPt * 100}cqw`;
    box.style.lineHeight = String(line.lineHeightPt / line.sizePt);
    box.style.textAlign = line.align;
    box.style.color = line.color;
    box.style.fontFamily = project.fonts.find((font) => font.id === line.fontId)?.family ?? "serif";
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
    const line = selectedLine();
    return template.replace(/\{\{([a-z][a-z0-9_-]*)\.name\}\}/g, (_token, id) => {
      const character = project.characters.find((item) => item.id === id);
      if (!character) return _token;
      const previewInput = document.querySelector(`[data-preview-character="${id}"]`);
      if (previewInput?.value) {
        return previewInput.value.slice(0, character.nameField.maxLength);
      }
      const defaultValue = line?.changeableDefaults?.find((item) => item.id === id)?.defaultText;
      return defaultValue?.slice(0, character.nameField.maxLength) || character.label;
    });
  }

  function startMove(event, line, box) {
    if (projectRef.value.artSource?.layoutLocked) return;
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
      syncCoordinateFields(line);
      renderEditor();
      dirty = true;
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", () => window.removeEventListener("pointermove", move), { once: true });
  }

  function syncCoordinateFields(line) {
    if (!line) return;
    document.querySelector("#textBoxX").value = String(Math.round(line.boxPt.x * 10) / 10);
    document.querySelector("#textBoxY").value = String(Math.round(line.boxPt.y * 10) / 10);
    document.querySelector("#textBoxW").value = String(Math.round(line.boxPt.w * 10) / 10);
    document.querySelector("#textBoxH").value = String(Math.round(line.boxPt.h * 10) / 10);
    document.querySelector("#textBoxSize").value = String(Math.round(line.sizePt * 10) / 10);
    document.querySelector("#textBoxLineHeight").value = String(Math.round(line.lineHeightPt * 10) / 10);
    document.querySelector("#textBoxValign").value = line.valign ?? "top";
  }

  function checkOverflow(box) {
    document.querySelector("#overflowWarning").textContent =
      box.scrollWidth > box.clientWidth || box.scrollHeight > box.clientHeight
        ? "Warning: the preview name may overflow this text box."
        : "";
  }

  function renderToolbar() {
    const project = projectRef.value;
    const layoutLocked = project.artSource?.layoutLocked === true;
    const page = project.pages.find((item) => item.id === selectedPageId);
    document.querySelector("#finalizeLayout").hidden = false;
    document.querySelector("#repositionLayout").hidden = false;
    document.querySelector("#finalizeLayout").disabled = layoutLocked;
    document.querySelector("#repositionLayout").disabled = !layoutLocked;
    ["textSize", "textColor", "textAlign", "textFont", "textSentence", "changableCharacter", "markChangable"]
      .forEach((id) => {
        document.querySelector(`#${id}`).disabled = layoutLocked;
      });
    ["textBoxX", "textBoxY", "textBoxW", "textBoxH", "textBoxSize", "textBoxLineHeight", "textBoxValign"]
      .forEach((id) => {
        document.querySelector(`#${id}`).disabled = layoutLocked;
      });
    const font = document.querySelector("#textFont");
    font.replaceChildren(...project.fonts.map((entry) => new Option(entry.family, entry.id)));
    const characterSelect = document.querySelector("#changableCharacter");
    characterSelect.replaceChildren(...project.characters.map((character) => new Option(character.label, character.id)));
    const previewNames = document.querySelector("#previewNames");
    previewNames.replaceChildren();
    project.characters.forEach((character, index) => {
      const label = document.createElement("label");
      label.textContent = `${character.label} preview`;
      const input = document.createElement("input");
      input.type = "text";
      input.value = previewValues.get(character.id) ?? (index === 0 ? "Ari" : `Character ${index + 1}`);
      input.dataset.previewCharacter = character.id;
      input.addEventListener("input", () => {
        previewValues.set(character.id, input.value);
        renderEditor(true);
      });
      label.append(input);
      previewNames.append(label);
    });
    const line = selectedLine();
    if (line) {
      font.value = line.fontId;
      document.querySelector("#textSize").value = String(line.sizePt);
      document.querySelector("#textColor").value = line.color;
      document.querySelector("#textAlign").value = line.align;
      document.querySelector("#textSentence").value = line.template;
      syncCoordinateFields(line);
    }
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
  [
    ["#textBoxX", "x"],
    ["#textBoxY", "y"],
    ["#textBoxW", "w"],
    ["#textBoxH", "h"],
  ].forEach(([id, key]) => {
    document.querySelector(id).addEventListener("change", (event) => {
      const line = selectedLine();
      if (!line) return;
      const value = Number(event.target.value);
      if (!Number.isFinite(value)) return;
      line.boxPt[key] = key === "x" || key === "y" ? Math.max(0, value) : Math.max(1, value);
      dirty = true;
      renderEditor();
    });
  });
  document.querySelector("#textBoxSize").addEventListener("change", (event) => {
    const line = selectedLine();
    if (!line) return;
    line.sizePt = Math.max(1, Number(event.target.value) || 1);
    line.lineHeightPt = line.sizePt * 1.2;
    dirty = true;
    renderEditor();
  });
  document.querySelector("#textBoxLineHeight").addEventListener("change", (event) => {
    const line = selectedLine();
    if (!line) return;
    line.lineHeightPt = Math.max(1, Number(event.target.value) || 1);
    dirty = true;
    renderEditor();
  });
  document.querySelector("#textBoxValign").addEventListener("change", (event) => {
    const line = selectedLine();
    if (!line) return;
    line.valign = event.target.value;
    dirty = true;
    renderEditor();
  });
  document.querySelector("#textSentence").addEventListener("input", (event) => {
    const line = selectedLine();
    if (!line) return;
    line.template = event.target.value;
    dirty = true;
    renderEditor();
  });
  document.querySelector("#markChangable").addEventListener("click", () => {
    const line = selectedLine();
    const sentence = document.querySelector("#textSentence");
    if (!line) return;
    const start = sentence.selectionStart;
    const end = sentence.selectionEnd;
    if (start === end) {
      document.querySelector("#pageStatus").textContent = "Select text in the sentence to make it changable.";
      return;
    }
    const selectedText = sentence.value.slice(start, end);
    const characterId = document.querySelector("#changableCharacter").value;
    if (!characterId) return;
    const token = `{{${characterId}.name}}`;
    line.template = `${sentence.value.slice(0, start)}${token}${sentence.value.slice(end)}`;
    line.changeableDefaults = [
      ...(line.changeableDefaults ?? []).filter((item) => item.id !== characterId),
      { id: characterId, defaultText: selectedText },
    ];
    sentence.value = line.template;
    dirty = true;
    renderEditor();
  });
  document.querySelector("#finalizeLayout").addEventListener("click", async () => {
    const project = projectRef.value;
    const page = project.pages.find((item) => item.id === selectedPageId);
    if (!page) {
      document.querySelector("#pageStatus").textContent = "Open a page before finalizing text.";
      return;
    }
    project.artSource = {
      ...(project.artSource ?? {}),
      layoutLocked: true,
      layoutVariant: selectedVariantKey || currentVariantKey(),
      layoutPageId: page.id,
    };
    await saveProject(project);
    renderToolbar();
    renderEditor();
    document.querySelector("#pageStatus").textContent = "Text layout finalized for every page.";
  });
  document.querySelector("#repositionLayout").addEventListener("click", async () => {
    const project = projectRef.value;
    const page = project.pages.find((item) => item.id === selectedPageId);
    if (!page) {
      document.querySelector("#pageStatus").textContent = "Open a page before repositioning text.";
      return;
    }
    project.artSource = {
      ...(project.artSource ?? {}),
      layoutLocked: false,
      layoutVariant: selectedVariantKey || currentVariantKey(),
      layoutPageId: page.id,
    };
    await saveProject(project);
    renderToolbar();
    renderEditor();
    document.querySelector("#pageStatus").textContent = "Text can be repositioned. Finalize text again when finished.";
  });
  document.querySelector("#saveVersion").addEventListener("click", async () => {
    const project = projectRef.value;
    const key = currentVariantKey();
    project.artSource = {
      ...(project.artSource ?? {}),
      savedVariants: [...new Set([...(project.artSource?.savedVariants ?? []), key])],
    };
    await saveProject(project);
    document.querySelector("#pageStatus").textContent = `Version saved: ${key}`;
  });
  document.querySelector("#savePage").addEventListener("click", async () => {
    try {
      const project = projectRef.value;
      await saveProject(project);
      const validation = await request(`/api/projects/${encodeURIComponent(project.project.slug)}/validate`, { method: "POST", body: "{}" });
      const errors = validation.issues.filter((issue) => issue.severity === "error");
      if (errors.length) throw new Error(errors.map((issue) => `${issue.path}: ${issue.message}`).join("\n"));
      dirty = false;
      document.querySelector("#pageStatus").textContent = "Page saved successfully.";
      document.querySelector("#nextPage").hidden = false;
    } catch (error) {
      document.querySelector("#pageStatus").textContent = error.message;
    }
  });
  document.querySelector("#nextPage").addEventListener("click", () => document.querySelector("#addPage").click());


  function renderCarousel() {
    const project = projectRef.value;
    const carousel = document.querySelector("#pageCarousel");
    carousel.replaceChildren();
    variantPages(project)
      .slice()
      .sort((a, b) => a.number - b.number)
      .forEach((page, index) => {
        const card = document.createElement("div");
        card.className = "thumbnail";
        card.innerHTML = `<img alt=""><strong></strong><button type="button" class="secondary">Delete</button>`;
        const variantKey = selectedVariantKey || currentVariantKey();
        const imagePath = (page.artVariants?.[variantKey] || page.art || `source/art/original/${variantKey}/${variantKey}/${page.number}.jpg`)
          .replaceAll("{variant}", variantKey)
          .replaceAll("{page}", String(page.number));
        card.querySelector("img").src = `/api/projects/${encodeURIComponent(project.project.slug)}/file?path=${encodeURIComponent(imagePath)}`;
        card.querySelector("strong").textContent = `Page ${page.number}`;
        card.addEventListener("click", (event) => {
          if (event.target.tagName === "BUTTON") return;
          warnIfDirty(() => openPage(page.id));
        });
        card.querySelectorAll("button")[0].addEventListener("click", () => {
          if (!confirm("Delete this page?")) return;
          const key = selectedVariantKey || currentVariantKey();
          delete page.artVariants[key];
          delete page.printArtVariants[key];
          if (!Object.keys(page.artVariants ?? {}).length) {
            project.pages = project.pages.filter((item) => item.id !== page.id);
          }
          saveProject(project).then(renderCarousel);
        });
        carousel.append(card);
      });
  }

  return { openPage, renderCarousel, renderVariantToolbar };
}
