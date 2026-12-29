import { request } from "./api.js";
import { createDefaultProject, slugify } from "./form.js";
import { bindBooks, renderBooks } from "./screens/books.js";
import { bindDetails, fillDetails, updatePageProgress } from "./screens/details.js";
import { bindEditor } from "./screens/editor.js";
import { loadPublicFonts } from "./fonts.js";

const projectRef = { value: null };
let editorApi = null;

function showScreen(id) {
  ["screenBooks", "screenDetails", "screenEditor"].forEach((screenId) =>
    document.querySelector(`#${screenId}`).hidden = screenId !== id,
  );
  document.querySelector("#backToBooks").hidden = id === "screenBooks";
}

async function openProject(slug) {
  projectRef.value = await request(`/api/projects/${encodeURIComponent(slug)}`);
  await loadPublicFonts(projectRef.value);
  projectRef.value = await request(`/api/projects/${encodeURIComponent(slug)}`);
  fillDetails(projectRef.value);
  updatePageProgress(projectRef.value);
  editorApi?.renderVariantToolbar();
  showScreen("screenDetails");
  history.replaceState(null, "", `?project=${encodeURIComponent(slug)}`);
}

async function createBook() {
  const name = window.prompt("Name this book:");
  if (!name) return;
  const slug = slugify(name);
  if (!slug) return;
  try {
    const project = createDefaultProject(slug);
    project.project.title = name;
    await request("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(project),
    });
    await openProject(slug);
  } catch (error) {
    document.querySelector("#publishStatus").textContent = error.message;
  }
}

bindBooks({ open: openProject, add: createBook });
bindDetails(projectRef, {
  status: (message) => document.querySelector("#detailsStatus").textContent = message,
});
editorApi = bindEditor(projectRef, {});

document.querySelector("#backToBooks").addEventListener("click", async () => {
  showScreen("screenBooks");
  history.replaceState(null, "", window.location.pathname);
  await renderBooks(projectRef.value, { open: openProject, add: createBook });
});

document.querySelector("#openPageEditor").addEventListener("click", () => {
  showScreen("screenEditor");
  if (projectRef.value?.pages?.length) editorApi.openPage(projectRef.value.pages[0].id);
  editorApi.renderCarousel();
});

document.querySelector("#pushBook").addEventListener("click", async () => {
  const status = document.querySelector("#publishStatus");
  if (!projectRef.value) return;
  try {
    let target = Number(projectRef.value.targetPageCount ?? document.querySelector("#targetPages").value);
    const { saveDetails } = await import("./screens/details.js");
    await saveDetails(projectRef, { status: (message) => status.textContent = message });
    projectRef.value = await request(`/api/projects/${encodeURIComponent(projectRef.value.project.slug)}`);
    target = Number(projectRef.value.targetPageCount);
    if (!projectRef.value.project.title?.trim()) throw new Error("Name: Enter a book name.");
    if (!projectRef.value.project.description?.trim()) throw new Error("Description: Enter a description.");
    if (!projectRef.value.project.ageGroup?.trim()) throw new Error("Age group: Enter an age group.");
    if (!projectRef.value.project.theme?.trim()) throw new Error("Theme: Enter a theme.");
    if ((projectRef.value.pages?.length ?? 0) !== target) {
      throw new Error(`Page count: Expected exactly ${target} page(s), but found ${projectRef.value.pages?.length ?? 0}.`);
    }
    await request(`/api/projects/${encodeURIComponent(projectRef.value.project.slug)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...projectRef.value, updatedAt: new Date().toISOString() }),
    });
    status.textContent = "Exporting and validating…";
    const exported = await request(`/api/projects/${encodeURIComponent(projectRef.value.project.slug)}/export`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    const packageName = `${projectRef.value.project.slug}-v${exported.version}`;
    status.textContent = "Publishing to Firebase…";
    await request(`/api/projects/${encodeURIComponent(projectRef.value.project.slug)}/publish/firebase`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ packageName }),
    });
    status.textContent = `Published ${projectRef.value.project.title} (version ${exported.version}).`;
  } catch (error) {
    status.textContent = error.message;
  }
});

async function initialize() {
  await renderBooks(projectRef.value, { open: openProject, add: createBook });
  const requested = new URLSearchParams(window.location.search).get("project");
  if (requested) {
    try { await openProject(requested); } catch (error) {
      document.querySelector("#publishStatus").textContent = error.message;
    }
  } else {
    showScreen("screenBooks");
  }
}

initialize();
