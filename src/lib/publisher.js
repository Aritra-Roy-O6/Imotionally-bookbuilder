import path from "node:path";
import { readFile } from "node:fs/promises";
import { getVariants } from "./variants.js";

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
  const base = `books/${book.slug}/v${build.version}`;
  const bucket = getStorage().bucket();

  for (const file of await listFiles(packageDir)) {
    if (file === "checksums.json" || file.startsWith("report/")) continue;
    const prefix = file.startsWith("art/print/") ? `private/${base}` : base;
    await bucket.upload(path.join(packageDir, file), { destination: `${prefix}/${file}` });
  }

  const db = getFirestore();
  const batch = db.batch();
  batch.set(db.collection("books").doc(book.slug), {
    ...book, canvas, fonts, characters, choices, variants,
    pageCount: pages.length, currentVersion: build.version, basePath: base,
    status: "published", published: true, updatedAt: FieldValue.serverTimestamp(),
  });
  for (const page of pages) {
    const fill = (key, ext) => `${key}/${page.number}.${ext}`;
    batch.set(db.collection("pages").doc(`${book.slug}_v${build.version}_${page.number}`), {
      bookId: book.slug, version: build.version, number: page.number,
      storyText: page.storyText ?? "", lines: page.lines,
      variants: Object.fromEntries(getVariants(manifest).map(({ key }) => [key, {
        previewPath: `${base}/art/preview/${fill(key, "webp")}`,
        printPath: `private/${base}/art/print/${fill(key, "jpg")}`,
      }])),
    });
  }
  await batch.commit();
  return { adapter: "firebase", slug: book.slug, version: build.version };
}