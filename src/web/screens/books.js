import { request } from "../api.js";

export async function renderBooks(project, callbacks) {
  const list = document.querySelector("#bookList");
  const items = await request("/api/projects");
  list.replaceChildren();
  items.forEach((item) => {
    const card = document.createElement("div");
    card.className = "book-card";
    card.innerHTML = `<div><strong></strong><span></span></div><button type="button">Open</button>`;
    card.querySelector("strong").textContent = item.title;
    card.querySelector("span").textContent = ` · ${item.slug}`;
    card.querySelector("button").addEventListener("click", () => callbacks.open(item.slug));
    list.append(card);
  });
  return items;
}

export function bindBooks(callbacks) {
  document.querySelector("#addBook").addEventListener("click", () => callbacks.add());
}
