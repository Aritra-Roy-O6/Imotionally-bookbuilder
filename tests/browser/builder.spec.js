import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { getVariants, getStoryPages } from "../../src/lib/variants.js";

test("cover colours, character portraits, missing portrait, and choice changes", async ({ page }) => {
  test.setTimeout(120000);
  const slug = "browser-test";
  await page.goto("/");
  page.setDefaultTimeout(10000);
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
  await page.locator("#bookFeatured").check();
  await page.locator("#characterCount").fill("2");
  await page.locator("#characterCount").dispatchEvent("change");
  const rows = page.locator(".character-row");
  await rows.nth(0).locator(".character-label").fill("Child");
  await rows.nth(1).locator(".character-label").fill("Friend");
  await expect(page.locator('.character-appearance[data-character-id="c1"] [data-base-id="facialHair"]')).toHaveCount(0);
  await expect(page.locator('.character-appearance[data-character-id="c1"] .add-facial-hair')).toBeVisible();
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
  await expect(page.locator("#detailsStatus")).toContainText("Portrait uploaded and saved: black.png");
  const uploadedCharacter = await page.evaluate(async (projectSlug) =>
    (await (await fetch(`/api/projects/${encodeURIComponent(projectSlug)}`)).json()).characters[0],
  slug);
  const uploadedPortraitKey = Object.keys(uploadedCharacter.portraits)[0];
  const renderedPortraitKeys = await c1Grid.locator(".portrait-row").evaluateAll((rows) =>
    rows.map((row) => row.dataset.variantKey),
  );
  expect(renderedPortraitKeys).toContain(uploadedPortraitKey);
  await expect(c1Grid).toContainText("1 of 2 uploaded");
  const c2Grid = page.locator('.character-appearance[data-character-id="c2"] .portrait-grid');
  await expect(c2Grid).toContainText("0 of 4 uploaded");
  for (const [index, [hair, spectacles]] of [["Blonde", "No"], ["Blonde", "Yes"], ["Red", "No"], ["Red", "Yes"]].entries()) {
    await c2Grid.locator(".portrait-row")
      .filter({ hasText: hair })
      .filter({ hasText: `Spectacles: ${spectacles}` })
      .locator("input").setInputFiles({
      name: `portrait-${hair}-${spectacles}.png`, mimeType: "image/png", buffer: portrait,
    });
    await expect(c2Grid).toContainText(`${index + 1} of 4 uploaded`);
  }
  const c1Appearance = page.locator('.character-appearance[data-character-id="c1"]');
  await c1Appearance.locator(".add-facial-hair").click();
  const facialHair = c1Appearance.locator('[data-base-id="facialHair"]');
  await expect(facialHair).toBeVisible();
  await expect(facialHair.locator(".option-name")).toHaveValue("Beard");
  await facialHair.locator(".option-row > .remove-inline").click();
  await page.locator("#saveDetails").click();
  await expect(page.locator("#detailsStatus")).toContainText("Details saved.");
  await expect(c1Appearance.locator(".add-facial-hair")).toBeVisible();
  await expect(c1Grid).toContainText("1 of 2 uploaded");
  const c2Portraits = await page.evaluate(async (projectSlug) => {
    const saved = await fetch(`/api/projects/${encodeURIComponent(projectSlug)}`);
    return (await saved.json()).characters.find((character) => character.id === "c2").portraits;
  }, slug);
  expect(Object.keys(c2Portraits)).toHaveLength(4);
  expect(new Set(Object.values(c2Portraits).map((portraitEntry) => portraitEntry.source)).size).toBe(4);
  await expect(c2Grid.locator(".many-portraits")).toHaveCount(0);
  await page.locator("#saveDetails").click();
  await expect(page.locator("#detailsStatus")).toContainText("Details saved.");

  await page.locator("#dedicationPageImage").setInputFiles({ name: "dedication.png", mimeType: "image/png", buffer: portrait });
  await expect(page.locator("#detailsStatus")).toContainText("Dedication image uploaded.");
  const dedicationPage = await page.evaluate(async (projectSlug) =>
    (await (await fetch(`/api/projects/${encodeURIComponent(projectSlug)}`)).json())
      .pages.find((item) => item.type === "dedication"),
  slug);
  expect(dedicationPage.canvas.sourceDimensions).toEqual({ width: 100, height: 100 });
  expect(Object.keys(dedicationPage.artVariants)).toEqual(["dedication"]);
  await page.locator("#openPageEditor").click();
  await expect(page.locator("#pageCarousel")).toHaveCount(0);
  await expect(page.locator("#variantSelect")).toHaveCount(0);
  await expect(page.locator("#variantGrid")).not.toContainText("Dedication");
  await expect(page.locator("#pageCharacters")).toHaveCount(0);
  await expect(page.locator("#bulkUpload")).toHaveCount(0);
  await expect(page.locator("#bulkUploadPanel")).toHaveCount(0);
  await page.locator("#addPage").click();
  await page.locator('#newPageCharacters input[value="c1"]').uncheck();
  await page.locator('#newPageCharacters input[value="c2"]').uncheck();
  const widePage = await sharp({
    create: { width: 100, height: 100, channels: 3, background: "#e8dff0" },
  }).png().toBuffer();
  await page.locator("#pageImageInput").setInputFiles({ name: "wide-page.png", mimeType: "image/png", buffer: widePage });
  await expect(page.locator("#editorPanel")).toBeVisible();
  await page.locator("#editorCanvas").click({ position: { x: 10, y: 10 } });
  await expect(page.locator("#editorCanvas .text-box")).toHaveCount(0);

  const missing = await page.evaluate(async (projectSlug) => {
    const response = await fetch(`/api/projects/${encodeURIComponent(projectSlug)}/export`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
      signal: AbortSignal.timeout(15000),
    });
    return { status: response.status, body: await response.json() };
  }, slug);
  expect(missing.status).toBe(400);
  expect(missing.body.error).toContain("Missing portraits");
  expect(missing.body.error).toContain("Brown");

  await page.locator("#backToBooks").click();
  await page.locator(".book-card").filter({ hasText: "Browser Test" }).locator(".open-book").click();
  await expect(page.locator("#screenDetails")).toBeVisible();
  await c1Grid.locator(".portrait-row").filter({ hasText: "Brown" }).locator("input").setInputFiles({
    name: "brown.png", mimeType: "image/png", buffer: portrait,
  });
  await expect(c1Grid).toContainText("2 of 2 uploaded");
  await page.locator("#saveDetails").click();
  await expect(page.locator("#detailsStatus")).toContainText("Details saved.");
  await c1Hair.locator(".option-name").nth(0).fill("Jet");
  await page.locator("#saveDetails").click();
  await expect(page.locator("#detailsStatus")).toContainText("Details saved.");
  const stable = await page.evaluate(async (projectSlug) =>
    (await fetch(`/api/projects/${encodeURIComponent(projectSlug)}`)).json(),
  slug);
  const stablePortraits = stable.characters[0].portraits;
  const stableBlackKey = Object.keys(stablePortraits).find((key) =>
    stablePortraits[key].source.includes("black"),
  );
  const stableBrownKey = Object.keys(stablePortraits).find((key) =>
    stablePortraits[key].source.includes("brown"),
  );
  expect(stable.characters[0].portraits[stableBlackKey]).toBeTruthy();

  page.once("dialog", (dialog) => dialog.accept());
  await c1Hair.locator(".option-row").nth(1).locator("button").click();
  await page.locator("#saveDetails").click();
  await expect(page.locator("#detailsStatus")).toContainText("Details saved.");
  const changed = await page.evaluate(async (projectSlug) =>
    (await fetch(`/api/projects/${encodeURIComponent(projectSlug)}`)).json(),
  slug);
  expect(changed.characters[0].portraits[stableBrownKey]).toBeUndefined();
  expect(changed.project.featured).toBe(true);

  await page.locator("#targetPages").fill("2");
  await page.locator("#saveDetails").click();
  await expect(page.locator("#detailsStatus")).toContainText("Details saved.");
  await page.locator("#openPageEditor").click();
  await page.locator("#addPage").click();
  await page.locator('#newPageCharacters input[value="c1"]').uncheck();
  const secondWidePage = await sharp({
    create: { width: 200, height: 100, channels: 3, background: "#e8dff0" },
  }).png().toBuffer();
  await page.locator("#pageImageInput").setInputFiles({ name: "wide-page-2.png", mimeType: "image/png", buffer: secondWidePage });
  await expect(page.locator("#editorPanel")).toBeVisible();
  const savedBeforeFourth = await page.evaluate(async (projectSlug) =>
    (await fetch(`/api/projects/${encodeURIComponent(projectSlug)}`)).json(),
  slug);
  const secondStoryPage = getStoryPages(savedBeforeFourth.pages).find((item) => item.number === 2);
  const fourthVariant = getVariants(savedBeforeFourth, secondStoryPage)[3].key;
  await page.locator("#variantGrid tr").filter({ hasText: "Page 2" })
    .locator(`td[data-variant-key="${fourthVariant}"] button`).click();
  const fourthVariantImage = await sharp({
    create: { width: 400, height: 300, channels: 3, background: "#f0d0b0" },
  }).png().toBuffer();
  const fourthUpload = page.waitForResponse((response) =>
    response.url().includes("/page-upload") && response.request().method() === "POST",
  );
  await page.locator("#pageImageInput").setInputFiles({
    name: "fourth-variant.png", mimeType: "image/png", buffer: fourthVariantImage,
  });
  const fourthUploadResponse = await fourthUpload;
  expect(fourthUploadResponse.status(), await fourthUploadResponse.text()).toBe(201);
  await expect(page.locator("#editorPanel")).toBeVisible();
  const savedAfterFourth = await page.evaluate(async (projectSlug) =>
    (await fetch(`/api/projects/${encodeURIComponent(projectSlug)}`)).json(),
  slug);
  const uploadedSecondPage = savedAfterFourth.pages.find((item) => item.id === secondStoryPage.id);
  expect(uploadedSecondPage.artVariants[fourthVariant]).toMatch(/\.png$/);
  expect(uploadedSecondPage.artDimensions[fourthVariant]).toEqual({ width: 400, height: 300 });
  expect(uploadedSecondPage.canvas.sourceDimensions).toEqual({ width: 200, height: 100 });
  expect(uploadedSecondPage.canvas.widthPx).toBe(200);
  expect(uploadedSecondPage.canvas.heightPx).toBe(100);

  const firstStoryPage = getStoryPages(savedAfterFourth.pages).find((item) => item.id !== secondStoryPage.id);
  await page.locator("#variantGrid tr").filter({ hasText: "Page 2" })
    .getByRole("button", { name: "Up", exact: true }).click();
  const reordered = await page.evaluate(async (projectSlug) =>
    (await fetch(`/api/projects/${encodeURIComponent(projectSlug)}`)).json(),
  slug);
  expect(reordered.pages.find((item) => item.id === secondStoryPage.id).number).toBe(1);
  expect(reordered.pages.find((item) => item.id === firstStoryPage.id).number).toBe(2);
  expect(reordered.pages.find((item) => item.id === secondStoryPage.id).artVariants[fourthVariant])
    .toBe(uploadedSecondPage.artVariants[fourthVariant]);

  const validated = await page.evaluate(async (projectSlug) => {
    const response = await fetch(`/api/projects/${encodeURIComponent(projectSlug)}/validate`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
    });
    return response.json();
  }, slug);
  if (validated.error) {
    expect(validated.error).toContain("Missing variants");
  } else {
    const errors = validated.issues.filter((issue) => issue.severity === "error");
    expect(errors.some((issue) => issue.message.includes("Missing variants"))).toBe(true);
  }

  await page.route(`**/api/projects/${slug}/export`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1300));
    await route.fulfill({
      status: 400,
      contentType: "application/json",
      body: JSON.stringify({ error: "Progress test stopped" }),
    });
  });
  await page.locator("#pushBook").click();
  await expect(page.locator("#publishStatus")).toContainText(/[1-9]\d*s elapsed/);
  await expect(page.locator("#publishStatus")).toContainText("Progress test stopped");
  await page.evaluate(async (projectSlug) =>
    fetch(`/api/projects/${encodeURIComponent(projectSlug)}`, { method: "DELETE" }),
  slug);
});
