import { expect, test } from "@playwright/test";
import sharp from "sharp";

test("cover colours, character portraits, missing portrait, and choice changes", async ({ page }) => {
  test.setTimeout(600000);
  const slug = "browser-test";
  await page.goto("/");
  await page.evaluate(async (projectSlug) =>
    fetch(`/api/projects/${encodeURIComponent(projectSlug)}`, { method: "DELETE" }),
  slug);
  page.once("dialog", (dialog) => dialog.accept("Browser Test"));
  await page.locator("#addBook").click();
  await page.waitForURL(/project=browser-test/);

  await page.locator("#bookName").fill("Browser Test");
  await page.locator("#titleTemplate").fill("{{c1.name}} and the Browser");
  await page.locator("#bookDescription").fill("A browser test book.");
  await page.locator("#bookAge").fill("Ages 3-7");
  await page.locator("#bookTheme").fill("Browser");
  await page.locator("#targetPages").fill("2");
  await page.locator("#bookFeatured").check();
  await page.locator("#characterCount").fill("2");
  await page.locator("#characterCount").dispatchEvent("change");
  const rows = page.locator(".character-row");
  await rows.nth(0).locator(".character-label").fill("Child");
  await rows.nth(1).locator(".character-label").fill("Friend");
  await rows.nth(1).locator(".character-spectacled").check();
  await page.locator('.character-appearance[data-character-id="c2"] .character-spectacles').selectOption("yes");

  const c1Hair = page.locator('.character-appearance[data-character-id="c1"] [data-base-id="hairColor"]');
  await c1Hair.locator(".option-name").nth(0).fill("Black");
  await c1Hair.locator(".add-choice").click();
  await c1Hair.locator(".option-name").nth(1).fill("Brown");
  const c2Hair = page.locator('.character-appearance[data-character-id="c2"] [data-base-id="hairColor"]');
  await c2Hair.locator(".option-name").nth(0).fill("Blonde");
  await c2Hair.locator(".add-choice").click();
  await c2Hair.locator(".option-name").nth(1).fill("Red");

  const cover = await sharp({
    create: { width: 200, height: 300, channels: 3, background: "#ffffff" },
  }).png().toBuffer();
  const back = await sharp({
    create: { width: 300, height: 200, channels: 3, background: "#e8dff0" },
  }).png().toBuffer();
  const coverRows = page.locator(".cover-color-row");
  await coverRows.nth(0).locator(".cover-color-label").fill("Pink");
  await coverRows.nth(0).locator(".cover-front-image").setInputFiles({ name: "front.png", mimeType: "image/png", buffer: cover });
  await coverRows.nth(0).locator(".cover-back-image").setInputFiles({ name: "back.png", mimeType: "image/png", buffer: back });
  await page.locator("#coverColors .add-inline").click();
  await coverRows.nth(1).locator(".cover-color-label").fill("Blue");
  await coverRows.nth(1).locator(".cover-front-image").setInputFiles({ name: "front-blue.png", mimeType: "image/png", buffer: back });
  await coverRows.nth(1).locator(".cover-back-image").setInputFiles({ name: "back-blue.png", mimeType: "image/png", buffer: cover });
  await page.locator("#saveDetails").click();
  await expect(page.locator("#detailsStatus")).toContainText("Details saved.");

  const portrait = await sharp({
    create: { width: 100, height: 100, channels: 3, background: "#f0d0b0" },
  }).png().toBuffer();
  const c1Grid = page.locator('.character-appearance[data-character-id="c1"] .portrait-grid');
  await expect(c1Grid).toContainText("0 of 2 uploaded");
  await c1Grid.locator(".portrait-row").filter({ hasText: "Black" }).locator("input").setInputFiles({
    name: "black.png", mimeType: "image/png", buffer: portrait,
  });
  const c2Grid = page.locator('.character-appearance[data-character-id="c2"] .portrait-grid');
  await expect(c2Grid).toContainText("0 of 4 uploaded");
  for (const [hair, spectacles] of [["Blonde", "No"], ["Blonde", "Yes"], ["Red", "No"], ["Red", "Yes"]]) {
    await c2Grid.locator(".portrait-row")
      .filter({ hasText: hair })
      .filter({ hasText: `Spectacles: ${spectacles}` })
      .locator("input").setInputFiles({
      name: "portrait.png", mimeType: "image/png", buffer: portrait,
    });
  }
  await page.locator("#saveDetails").click();
  await expect(page.locator("#detailsStatus")).toContainText("Details saved.");

  await page.locator("#openPageEditor").click();
  await page.locator("#addPage").click();
  await page.locator("#newPageType").selectOption("dedication");
  await page.locator('#newPageCharacters input[value="c1"]').uncheck();
  await page.locator('#newPageCharacters input[value="c2"]').uncheck();
  await page.locator("#pageImageInput").setInputFiles({ name: "dedication.png", mimeType: "image/png", buffer: portrait });
  await expect(page.locator("#editorPanel")).toBeVisible();
  await page.locator("#addPage").click();
  await page.locator("#newPageType").selectOption("dedication");
  await page.locator('#newPageCharacters input[value="c1"]').uncheck();
  await page.locator('#newPageCharacters input[value="c2"]').uncheck();
  await page.locator("#pageImageInput").setInputFiles({ name: "dedication-2.png", mimeType: "image/png", buffer: portrait });
  await expect(page.locator("#editorPanel")).toBeVisible();

  const missingResponse = await fetch(`http://127.0.0.1:4177/api/projects/${encodeURIComponent(slug)}/export`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
  });
  const missing = { status: missingResponse.status, body: await missingResponse.json() };
  expect(missing.status).toBe(400);
  expect(missing.body.error).toContain("Missing portraits");
  expect(missing.body.error).toContain("Brown");

  await page.locator("#backToBooks").click();
  await page.locator(".book-card").filter({ hasText: "Browser Test" }).locator(".open-book").click();
  await expect(page.locator("#screenDetails")).toBeVisible();
  await c1Grid.locator(".portrait-row").filter({ hasText: "Brown" }).locator("input").setInputFiles({
    name: "brown.png", mimeType: "image/png", buffer: portrait,
  });
  await page.locator("#saveDetails").click();
  await expect(page.locator("#detailsStatus")).toContainText("Details saved.");
  await c1Hair.locator(".option-name").nth(0).fill("Jet");
  await page.locator("#saveDetails").click();
  await expect(page.locator("#detailsStatus")).toContainText("Details saved.");
  const stable = await page.evaluate(async (projectSlug) =>
    (await fetch(`/api/projects/${encodeURIComponent(projectSlug)}`)).json(),
  slug);
  expect(stable.characters[0].portraits.default_default_default_none).toBeTruthy();

  page.once("dialog", (dialog) => dialog.accept());
  await c1Hair.locator(".option-row").nth(1).locator("button").click();
  await page.locator("#saveDetails").click();
  await expect(page.locator("#detailsStatus")).toContainText("Details saved.");
  const changed = await page.evaluate(async (projectSlug) =>
    (await fetch(`/api/projects/${encodeURIComponent(projectSlug)}`)).json(),
  slug);
  expect(changed.characters[0].portraits.brown).toBeUndefined();
  expect(changed.project.featured).toBe(true);

  await page.locator("#targetPages").fill("3");
  await page.locator("#saveDetails").click();
  await expect(page.locator("#detailsStatus")).toContainText("Details saved.");
  await page.locator("#openPageEditor").click();
  await page.locator("#addPage").click();
  await page.locator('#newPageCharacters input[value="c2"]').uncheck();
  const widePage = await sharp({
    create: { width: 100, height: 100, channels: 3, background: "#e8dff0" },
  }).png().toBuffer();
  await page.locator("#pageImageInput").setInputFiles({ name: "wide-page.png", mimeType: "image/png", buffer: widePage });
  await expect(page.locator("#editorPanel")).toBeVisible();

  const exported = await page.evaluate(async (projectSlug) => {
    const response = await fetch(`/api/projects/${encodeURIComponent(projectSlug)}/export`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
    });
    return response.json();
  }, slug);
  expect(exported.issues.filter((issue) => issue.severity === "error")).toEqual([]);
  await page.evaluate(async (projectSlug) =>
    fetch(`/api/projects/${encodeURIComponent(projectSlug)}`, { method: "DELETE" }),
  slug);
});
