import { request } from "./api.js";
import { createDefaultProject, slugify } from "./form.js";
import { bindBooks, renderBooks } from "./screens/books.js";
import { bindDetails, fillDetails, updatePageProgress } from "./screens/details.js";
import { bindEditor } from "./screens/editor.js";
import { loadPublicFonts } from "./fonts.js";
import { getStoryPages } from "../lib/variants.js";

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
  const leave = async () => {
    showScreen("screenBooks");
    history.replaceState(null, "", window.location.pathname);
    await renderBooks(projectRef.value, { open: openProject, add: createBook });
  };
  if (editorApi?.isDirty()) editorApi.leave(leave);
  else await leave();
});

window.addEventListener("beforeunload", (event) => {
  if (!editorApi?.isDirty()) return;
  event.preventDefault();
  event.returnValue = "";
});

document.querySelector("#openPageEditor").addEventListener("click", () => {
  showScreen("screenEditor");
  const storyPages = getStoryPages(projectRef.value?.pages ?? []);
  if (storyPages.length) editorApi.openPage(storyPages[0].id);
  editorApi.renderVariantGrid();
});

document.querySelector("#pushBook").addEventListener("click", async () => {
  const status = document.querySelector("#publishStatus");
  if (!projectRef.value) return;
  try {
    const progress = document.querySelector("#publishProgress");
    progress.hidden = false;
    progress.value = 10;
    let target = Number(projectRef.value.targetPageCount ?? document.querySelector("#targetPages").value);
    const { saveDetails } = await import("./screens/details.js");
    await saveDetails(projectRef, { status: (message) => status.textContent = message });
    projectRef.value = await request(`/api/projects/${encodeURIComponent(projectRef.value.project.slug)}`);
    target = Number(projectRef.value.targetPageCount);
    if (!projectRef.value.project.title?.trim()) throw new Error("Name: Enter a book name.");
    if (!projectRef.value.project.description?.trim()) throw new Error("Description: Enter a description.");
    if (!projectRef.value.project.ageGroup?.trim()) throw new Error("Age group: Enter an age group.");
    if (!projectRef.value.project.theme?.trim()) throw new Error("Theme: Enter a theme.");
    const storyPageCount = getStoryPages(projectRef.value.pages ?? []).length;
    if (storyPageCount !== target) {
      throw new Error(`Page count: Expected exactly ${target} story page(s), but found ${storyPageCount}.`);
    }
    await request(`/api/projects/${encodeURIComponent(projectRef.value.project.slug)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...projectRef.value, updatedAt: new Date().toISOString() }),
    });
    progress.value = 35;
    const exportStartedAt = Date.now();
    const updateExportElapsed = () => {
      const elapsedSeconds = Math.floor((Date.now() - exportStartedAt) / 1000);
      status.textContent = `Progress 1/3: Exporting and validating… ${elapsedSeconds}s elapsed`;
    };
    updateExportElapsed();
    const exportTimer = window.setInterval(updateExportElapsed, 1000);
    let exported;
    try {
      exported = await request(`/api/projects/${encodeURIComponent(projectRef.value.project.slug)}/export`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
    } finally {
      window.clearInterval(exportTimer);
    }
    const packageName = `${projectRef.value.project.slug}-v${exported.version}`;
    progress.value = 70;
    status.textContent = "Progress 2/3: Uploading immutable Storage files…";
    await request(`/api/projects/${encodeURIComponent(projectRef.value.project.slug)}/publish/firebase`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ packageName }),
    });
    progress.value = 100;
    status.textContent = `Progress 3/3: Published ${projectRef.value.project.title} (version ${exported.version}).`;
  } catch (error) {
    document.querySelector("#publishProgress").hidden = true;
    status.textContent = `${error.message} Previous version remains live; retry Push safely.`;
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
