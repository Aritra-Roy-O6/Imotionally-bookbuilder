import { request } from "../api.js";

export async function renderBooks(project, callbacks) {
  const list = document.querySelector("#bookList");
  const items = await request("/api/projects");
  list.replaceChildren();
  if (!items.length) {
    const empty = document.createElement("p");
    empty.className = "book-list-empty";
    empty.textContent = "No books added yet.";
    list.append(empty);
  }
  items.forEach((item) => {
    const card = document.createElement("div");
    card.className = "book-card";
    card.innerHTML = `<div><strong></strong><span></span></div><div class="book-card-actions"><button type="button" class="open-book">Open</button><button type="button" class="remove-inline delete-book">Delete</button></div>`;
    card.querySelector("strong").textContent = item.title;
    card.querySelector("span").textContent = ` · ${item.slug}`;
    card.querySelector(".open-book").addEventListener("click", () => callbacks.open(item.slug));
    card.querySelector(".delete-book").addEventListener("click", async () => {
      if (!confirm(`Delete "${item.title}"? This cannot be undone.`)) return;
      try {
        await request(`/api/projects/${encodeURIComponent(item.slug)}`, { method: "DELETE" });
        card.remove();
      } catch (error) {
        alert(error.message);
      }
    });
    list.append(card);
  });
  return items;
}

export function bindBooks(callbacks) {
  document.querySelector("#addBook").addEventListener("click", () => callbacks.add());
}
