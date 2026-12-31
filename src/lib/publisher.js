import path from "node:path";
import { readFile } from "node:fs/promises";
import { getStoryPages, getVariants } from "./variants.js";

export function stripUndefined(value) {
  if (Array.isArray(value)) return value.map(stripUndefined);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([, entry]) => entry !== undefined)
    .map(([key, entry]) => [key, stripUndefined(entry)]));
}

export function buildFirestoreBookData(book, canvas, fonts, characters, choices, variants, nextVersion, base, serverTimestamp) {
  return stripUndefined({
    ...book,
    canvas,
    fonts,
    characters,
    choices,
    variants,
    coverDimensions: book.coverDimensions,
    pageCount: 0,
    currentVersion: nextVersion,
    basePath: base,
    status: "published",
    published: true,
    updatedAt: serverTimestamp,
  });
}

export function buildFirestorePageData(bookId, version, base, manifest, page) {
  const variantsForPage = page.type === "dedication"
    ? getVariants(manifest, { characterIds: manifest.characters.map(({ id }) => id) })
    : getVariants(manifest, page);
  const sourceVariant = page.variantKey ?? "dedication";
  const fill = (key, ext) => `${key}/${page.id}.${ext}`;
  return stripUndefined({
    bookId,
    pageId: page.id,
    version,
    number: page.number,
    type: page.type ?? "story",
    characterIds: page.characterIds ?? [],
    storyText: page.storyText ?? "",
    lines: page.lines,
    canvas: page.canvas ?? manifest.canvas,
    artDimensions: page.artDimensions,
    variants: Object.fromEntries(variantsForPage.map(({ key }) => [key, {
      previewPath: `${base}/art/preview/${fill(page.type === "dedication" ? sourceVariant : key, "webp")}`,
      printPath: `private/${base}/${page.printArtVariants?.[sourceVariant] ?? `art/print/${fill(page.type === "dedication" ? sourceVariant : key, "jpg")}`}`,
    }])),
  });
}

export async function publishPackage(packageDir, options = {}) {
  const adapter = options.adapter ?? "firebase";
  if (adapter === "firebase") return publishFirebase(packageDir);
  throw new Error("Choose a supported publisher: firebase.");
}

async function listFiles(directory, prefix = "") {
  const { readdir } = await import("node:fs/promises");
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) files.push(...await listFiles(path.join(directory, entry.name), relative));
    else if (entry.isFile()) files.push(relative);
  }
  return files;
}

export async function publishFirebase(packageDir) {
  const { initializeApp, getApps, applicationDefault } = await import("firebase-admin/app");
  const { getFirestore, FieldValue } = await import("firebase-admin/firestore");
  const { getStorage } = await import("firebase-admin/storage");
  const storageBucket = process.env.FIREBASE_STORAGE_BUCKET;
  if (!storageBucket) throw new Error("Set FIREBASE_STORAGE_BUCKET.");
  if (!getApps().length) initializeApp({ credential: applicationDefault(), storageBucket });

  const manifest = JSON.parse(await readFile(path.join(packageDir, "manifest.json"), "utf8"));
  const { book, pages, build, canvas, fonts, characters, choices, variants } = manifest;
  const db = getFirestore();
  const bookRef = db.collection("books").doc(book.slug);
  const currentSnapshot = await bookRef.get();
  const currentVersion = Number(currentSnapshot.data()?.currentVersion) || 0;
  const nextVersion = currentVersion + 1;
  const base = `books/${book.slug}/v${nextVersion}`;
  const bucket = getStorage().bucket();

  for (const file of await listFiles(packageDir)) {
    if (file === "checksums.json" || file.startsWith("report/")) continue;
    const privatePrint = file.startsWith("art/print/") ||
      file.startsWith("covers/print/") ||
      file.includes("/portraits/print/");
    const prefix = privatePrint ? `private/${base}` : base;
    await bucket.upload(path.join(packageDir, file), { destination: `${prefix}/${file}` });
  }

  const pageWrites = pages.map((page) => ({
    ref: db.collection("pages").doc(`${book.slug}_v${nextVersion}_${page.id}`),
    data: buildFirestorePageData(book.slug, nextVersion, base, manifest, page),
  }));
  for (let index = 0; index < pageWrites.length; index += 500) {
    const batch = db.batch();
    for (const write of pageWrites.slice(index, index + 500)) {
      batch.set(write.ref, write.data);
    }
    await batch.commit();
  }
  const bookData = buildFirestoreBookData(
    book, canvas, fonts, characters, choices, variants, nextVersion, base,
    FieldValue.serverTimestamp(),
  );
  bookData.pageCount = getStoryPages(pages).length;
  await bookRef.set(bookData);
  return { adapter: "firebase", slug: book.slug, version: nextVersion };
}