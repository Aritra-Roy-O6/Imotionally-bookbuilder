# Imotionally Book Builder

A local-only authoring tool for producing validated, versioned book packages. The builder binds to `127.0.0.1`; authored projects, source artwork, and exports stay in its ignored `workspace/` directory.

## Requirements

- Node.js 22 or newer
- The storefront repository beside this repository for local publishing

## Run

```powershell
npm install
npm start
```

Open `http://127.0.0.1:4177`. Create a project or open an existing workspace project. The editor autosaves project JSON and keeps a bounded undo history.
To open the Sara project directly, use `http://127.0.0.1:4177/?project=sara-and-the-little-fairy`.

## Author and validate

1. Enter book metadata, formats in integer paise, cover colors, characters, choices, and variant key order.
2. Set the artwork source folder and file patterns. Upload a reference image when pixel comparison is useful.
3. Scan the variant/page matrix, generate WebP previews, then position and size text lines on the canvas.
4. Use Validate for a temporary package check or Export to create a versioned package. Each export includes a contact sheet, validation report, checksums, previews, and print masters.
5. Publish locally to copy the manifest and public previews into the storefront and print masters into its ignored `private-assets/` directory.

The package contract and layout helpers are shared with `web/src/lib`. After changing either shared file, run:

```powershell
npm run sync:shared -- "C:\path\to\Imotionally\web"
```

## Sara sample

From this repository:

```powershell
npm run sample:sara -- "C:\path\to\Imotionally\web\public\book" "C:\path\to\Imotionally\web"
npm run validate -- "workspace\sara-and-the-little-fairy\exports\sara-and-the-little-fairy-v1"
```

The sample uses the existing Sara artwork. The `layer-cut` source uses the same H1 art code as `bob`, so the sample exposes Bob only rather than presenting two identical choices.

## Package and publishing boundaries

- Do not commit source artwork, uploaded fonts, print masters, builder configuration, or generated workspace exports.
- Public files are copied to immutable, versioned storefront URLs. Print files stay outside `public/`.
- Firebase publishing intentionally fails with `Not implemented: Firebase is not configured yet`.
- Local publish requires `storefrontRoot` in the ignored `builder.config.json`.

## Firebase publishing setup

1. Copy `.env.example` to `.env.local`. Load it in your shell before starting the builder.
2. Create a least-privileged Firebase service account and set `GOOGLE_APPLICATION_CREDENTIALS` to its absolute local JSON path. Never place this file in `src/web`, commit it, or send it to browser code.
3. Set `FIREBASE_PROJECT_ID`, `FIREBASE_STORAGE_BUCKET`, and optionally `PUBLISH_ADAPTER=firebase`.
4. Use the Publisher menu in the UI to choose Local storefront or Firebase.

When a package is published, public artwork and fonts are stored below:

```text
books/{slug}/v{version}/art/preview/{variant}/{page}.webp
books/{slug}/v{version}/covers/cover.webp
books/{slug}/v{version}/fonts/{font-id}-{web|print}.{ext}
books/{slug}/v{version}/manifest.json
```

Print masters remain private below:

```text
books/{slug}/v{version}/private/art/print/{variant}/{page}.jpg
```

Firestore document `books/{slug}` contains:

- `slug`
- `details`: the package `book` object
- `manifest`: the complete validated `manifest.json`
- `currentVersion`
- `published`: set only after all uploads complete

Imotionally should read the public manifest and assets from these paths and must not expose or read the private print paths.

## Checks

```powershell
npm test
npm run validate -- "path\to\an\exported-package"
```
