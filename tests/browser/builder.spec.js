import { expect, test } from "@playwright/test";
import sharp from "sharp";

test("create, upload square cover and wide page, type, save, and export", async ({ page }) => {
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
  await page.locator("#targetPages").fill("1");
  await page.locator("#characterCount").fill("2");
  await page.locator("#characterCount").dispatchEvent("change");
  const rows = page.locator(".character-row");
  await rows.nth(0).locator(".character-label").fill("Child");
  await rows.nth(1).locator(".character-label").fill("Friend");
  await rows.nth(1).locator(".character-spectacled").check();
  await page.locator('.character-appearance[data-character-id="c2"] .character-spectacles').selectOption("yes");
  await page.locator("#saveDetails").click();
  await expect(page.locator("#detailsStatus")).toContainText("Details saved.");

  const project = await page.evaluate(async (projectSlug) =>
    (await fetch(`/api/projects/${encodeURIComponent(projectSlug)}`)).json(),
  slug);
  expect(project.characters[1].spectacled).toBe(true);
  expect(project.choices.spectacles_c2).toBeTruthy();

  const squareCover = await sharp({
    create: { width: 200, height: 200, channels: 3, background: "#ffffff" },
  }).png().toBuffer();
  await page.locator("#frontCoverImage").setInputFiles({
    name: "square-cover.png",
    mimeType: "image/png",
    buffer: squareCover,
  });
  await expect(page.locator("#detailsStatus")).toContainText("Front cover uploaded.");

  await page.locator("#openPageEditor").click();
  await page.locator("#addPage").click();
  await page.locator('#newPageCharacters input[value="c2"]').uncheck();
  const widePage = await sharp({
    create: { width: 4000, height: 2000, channels: 3, background: "#e8dff0" },
  }).png().toBuffer();
  await page.locator("#pageImageInput").setInputFiles({
    name: "wide-page.png",
    mimeType: "image/png",
    buffer: widePage,
  });
  await expect(page.locator("#editorPanel")).toBeVisible();

  await page.locator("#addTextBox").click();
  const textBox = page.locator(".text-box.selected");
  await expect(textBox).toBeFocused();
  await page.keyboard.type("Browser text");
  await page.locator("#savePage").click();
  await expect(page.locator("#pageStatus")).toContainText("Page saved.");

  const exported = await page.evaluate(async (projectSlug) => {
    const response = await fetch(`/api/projects/${encodeURIComponent(projectSlug)}/export`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    return response.json();
  }, slug);
  expect(exported.issues.filter((issue) => issue.severity === "error")).toEqual([]);

  await page.evaluate(async (projectSlug) =>
    fetch(`/api/projects/${encodeURIComponent(projectSlug)}`, { method: "DELETE" }),
  slug);
});
