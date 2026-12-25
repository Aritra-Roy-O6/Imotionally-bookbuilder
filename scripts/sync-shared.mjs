import { copyFile, mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { CONFIG_PATH, PROJECT_ROOT } from "../src/lib/project.js";

let config = {};
try {
  config = JSON.parse(await readFile(CONFIG_PATH, "utf8"));
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}

const storefrontRoot = process.argv[2] ?? config.storefrontRoot;
if (!storefrontRoot) {
  throw new Error("Usage: node scripts/sync-shared.mjs <storefront-root>");
}

const schemaDirectory = path.join(storefrontRoot, "src", "lib", "schema");
const personalizationDirectory = path.join(storefrontRoot, "src", "lib", "personalization");
await mkdir(schemaDirectory, { recursive: true });
await copyFile(
  path.join(PROJECT_ROOT, "src", "lib", "schema", "bookPackage.js"),
  path.join(schemaDirectory, "bookPackage.js"),
);
await copyFile(
  path.join(PROJECT_ROOT, "src", "lib", "layout.js"),
  path.join(personalizationDirectory, "layout.js"),
);
await copyFile(
  path.join(PROJECT_ROOT, "src", "lib", "variants.js"),
  path.join(personalizationDirectory, "variants.js"),
);
await copyFile(
  path.join(PROJECT_ROOT, "fixtures", "layout-conformance.json"),
  path.join(personalizationDirectory, "layout-conformance.json"),
);
process.stdout.write("Synced package schema, layout and variant functions, and conformance fixture.\n");
