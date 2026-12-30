# Imotionally Book Builder

A Firebase publishing tool for producing validated, versioned book packages. The builder binds to `127.0.0.1`; authored projects, source artwork, and exports stay in its ignored `workspace/` directory.

## Requirements

- Node.js 22 or newer
- A configured Firebase service account and storage bucket

## Run

```powershell
npm install
npm start
```

Open `http://127.0.0.1:4177`. Create a project or open an existing workspace project. The editor autosaves project JSON and keeps a bounded undo history.

## Author and validate

1. Enter book metadata, formats in integer paise, cover colors, characters, choices, and variant key order.
2. Set the artwork source folder and file patterns. Upload a reference image when pixel comparison is useful.
3. Scan the variant/page matrix, generate WebP previews, then position and size text lines on the canvas.
4. Use Validate for a temporary package check or Export to create a versioned package. Each export includes a contact sheet, validation report, checksums, previews, and print masters.
5. Push the package to Firebase.

## Package and publishing boundaries

- Do not commit source artwork, uploaded fonts, print masters, builder configuration, or generated workspace exports.
- Public files are copied to immutable, versioned Firebase Storage paths. Print files stay private.

## Firebase publishing setup

1. Create `.env.local`; `npm start` loads it automatically.
2. Create a least-privileged Firebase service account and set `GOOGLE_APPLICATION_CREDENTIALS` to its absolute local JSON path. Never place this file in `src/web`, commit it, or send it to browser code.
3. Set `FIREBASE_STORAGE_BUCKET`.
4. Push the book from the builder UI.

When a package is published, public artwork and fonts are stored below:

```text
books/{slug}/v{version}/art/preview/{variant}/{page}.webp
books/{slug}/v{version}/covers/cover.webp
books/{slug}/v{version}/fonts/{font-id}-{web|print}.{ext}
books/{slug}/v{version}/manifest.json
```

Print masters remain private below:

```text
private/books/{slug}/v{version}/art/print/{variant}/{page}.jpg
private/books/{slug}/v{version}/covers/print/{cover}.{ext}
```

Firestore document `books/{slug}` contains package `book` metadata plus `canvas`, `fonts`, `characters`, `choices`, `variants`, `coverDimensions`, `pageCount`, `currentVersion`, `basePath`, `status`, and `published`.

For the storefront, `book.coverColors` is an ordered array:

```json
[
  {
    "id": "pink",
    "label": "Pink",
    "color": "#e78ab2",
    "frontImage": "covers/colors/pink-front.webp",
    "backImage": "covers/colors/pink-back.webp",
    "frontPrint": "covers/print/colors/pink-front.png",
    "backPrint": "covers/print/colors/pink-back.png",
    "frontDimensions": { "width": 1600, "height": 2400 },
    "backDimensions": { "width": 1600, "height": 2400 }
  }
]
```

The first entry is the default. Public storefront URLs use `frontImage`/`backImage`; private print paths are not exposed. `characters[].portraits` is a record keyed by the stable variant key:

```json
{
  "fair-black-bob-no": {
    "preview": "characters/c1/portraits/preview/fair-black-bob-no.webp",
    "print": "characters/c1/portraits/print/fair-black-bob-no.png"
  }
}
```

The variant key is built from stable option IDs by the shared `variants.js` character-portrait function. The storefront should use `preview` for display and must not expose `print`.

Firestore page documents `pages/{slug}_v{version}_{number}` contain `bookId`, `version`, `number`, `type`, `characterIds`, `storyText`, `lines`, and `variants`. Each `variants` entry contains `previewPath` and `printPath`.

The storefront should read public assets from these paths and must not expose or read the private print paths.

## Checks

```powershell
npm test
npm run validate -- "path\to\an\exported-package"
```
