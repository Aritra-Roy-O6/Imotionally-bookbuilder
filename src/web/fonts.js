import { request } from "./api.js";

function formatFor(file) {
  if (file.endsWith(".woff2")) return "woff2";
  if (file.endsWith(".woff")) return "woff";
  if (file.endsWith(".otf")) return "opentype";
  return "truetype";
}

export async function loadPublicFonts(project) {
  const publicFonts = await request("/api/fonts");
  let changed = false;
  for (const entry of publicFonts) {
    const storedPath = (value) => {
      try {
        return decodeURIComponent(value ?? "");
      } catch {
        return value ?? "";
      }
    };
    let font = project.fonts.find((item) => item.id === entry.id);
    if (!font) {
      font = { id: entry.id, family: entry.family, web: null, print: null };
      project.fonts.push(font);
      changed = true;
    }
    const repairedWeb = storedPath(font.web);
    const repairedPrint = storedPath(font.print);
    if (font.family !== entry.family || repairedWeb !== entry.web || repairedPrint !== entry.print) {
      font.family = entry.family;
      font.web = entry.web;
      font.print = entry.print;
      changed = true;
    }
    const styleId = `public-font-${entry.id}`;
    if (!document.querySelector(`#${styleId}`)) {
      const style = document.createElement("style");
      style.id = styleId;
      style.textContent = `@font-face { font-family: "${entry.family.replaceAll('"', "")}"; src: url("${entry.file}") format("${formatFor(entry.file)}"); }`;
      document.head.append(style);
    }
  }
  if (changed) {
    project.updatedAt = new Date().toISOString();
    await request(`/api/projects/${encodeURIComponent(project.project.slug)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(project),
    });
  }
  return project;
}
