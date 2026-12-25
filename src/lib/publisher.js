import path from "node:path";
import { readFile } from "node:fs/promises";
import { readBuilderConfig, PROJECT_ROOT } from "./project.js";

export async function publishPackage(packageDir, options = {}) {
  const adapter = options.adapter ?? process.env.PUBLISH_ADAPTER ?? "local";
  if (adapter === "local") return publishLocal(packageDir);
  if (adapter === "firebase") return publishFirebase(packageDir);
  throw new Error("Choose a supported publisher: local or firebase.");
}

export async function publishLocal(packageDir) {
  const config = await readBuilderConfig();
  if (!config.storefrontRoot) throw new Error("Set storefrontRoot in builder.config.json before local publishing.");
  const { spawn } = await import("node:child_process");
  const importer = path.resolve(config.storefrontRoot, "scripts", "import-book-package.mjs");
  const absolutePackage = path.resolve(packageDir);
  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [importer, absolutePackage], {
      cwd: config.storefrontRoot,
      stdio: "inherit",
      shell: false,
    });
    child.once("error", reject);
    child.once("exit", (code) => code === 0 ? resolve() : reject(new Error(`Storefront importer exited with status ${code}.`)));
  });
  return { adapter: "local", packageDirectory: absolutePackage };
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
  let admin;
  try {
    admin = await import("firebase-admin");
  } catch {
    throw new Error("Firebase publishing requires the firebase-admin package.");
  }
  if (!admin.default.apps?.length) {
    admin.default.initializeApp({
      credential: admin.default.credential.applicationDefault(),
      projectId: process.env.FIREBASE_PROJECT_ID || undefined,
      storageBucket: process.env.FIREBASE_STORAGE_BUCKET || undefined,
    });
  }
  if (!process.env.FIREBASE_STORAGE_BUCKET) {
    throw new Error("Set FIREBASE_STORAGE_BUCKET for Firebase publishing.");
  }

  const manifest = JSON.parse(await readFile(path.join(packageDir, "manifest.json"), "utf8"));
  const files = await listFiles(packageDir);
  const bucket = admin.default.storage().bucket(process.env.FIREBASE_STORAGE_BUCKET);
  const base = `books/${manifest.book.slug}/v${manifest.build.version}`;
  const db = admin.default.firestore();
  const ref = db.collection("books").doc(manifest.book.slug);
  await ref.set({
    slug: manifest.book.slug,
    details: manifest.book,
    manifest,
    published: false,
    currentVersion: manifest.build.version,
  }, { merge: true });

  await bucket.file(`${base}/manifest.json`).save(JSON.stringify(manifest, null, 2), {
    contentType: "application/json",
  });

  for (const relative of files) {
    if (relative === "manifest.json" || relative.startsWith("report/") || relative === "checksums.json") continue;
    const isPrint = relative.startsWith("art/print/");
    const storagePath = isPrint
      ? `${base}/private/${relative}`
      : `${base}/${relative}`;
    const file = bucket.file(storagePath);
    await file.save(await readFile(path.join(packageDir, relative)), {
      contentType: relative.endsWith(".webp") ? "image/webp"
        : relative.endsWith(".jpg") ? "image/jpeg"
        : relative.endsWith(".woff2") ? "font/woff2"
        : relative.endsWith(".woff") ? "font/woff"
        : relative.endsWith(".ttf") ? "font/ttf"
        : "application/octet-stream",
    });
    if (isPrint) await file.makeUnpublic();
  }
  await ref.update({
    published: true,
    currentVersion: manifest.build.version,
  });
  return {
    adapter: "firebase",
    slug: manifest.book.slug,
    version: manifest.build.version,
    storagePrefix: base,
  };
}
