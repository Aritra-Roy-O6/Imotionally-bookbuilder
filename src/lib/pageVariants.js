export function renumberStoryPages(pages = []) {
  let number = 1;
  let changed = false;
  for (const page of pages ?? []) {
    if (page.type === "dedication") continue;
    if (page.number !== number) {
      page.number = number;
      changed = true;
    }
    number += 1;
  }
  return changed;
}

export function normalizeProjectPages(pages) {
  const logical = new Map();
  for (const page of pages ?? []) {
    const number = Number(page.number);
    if (!Number.isSafeInteger(number) || number < 1) continue;
    const existing = logical.get(number);
    if (!existing) {
      const copy = JSON.parse(JSON.stringify(page));
      copy.artVariants = { ...(copy.artVariants ?? {}) };
      copy.printArtVariants = { ...(copy.printArtVariants ?? {}) };
      if (page.variantKey) {
        const key = page.variantKey;
        copy.artVariants[key] ??= page.art && !page.art.includes("{variant}")
          ? page.art
          : `source/art/original/${key}/${key}/${number}.jpg`;
        copy.printArtVariants[key] ??= page.printArt && !page.printArt.includes("{variant}")
          ? page.printArt
          : `source/art/original/${key}/${key}/${number}.jpg`;
      }
      delete copy.variantKey;
      logical.set(number, copy);
      continue;
    }
    existing.artVariants = { ...(existing.artVariants ?? {}), ...(page.artVariants ?? {}) };
    existing.printArtVariants = { ...(existing.printArtVariants ?? {}), ...(page.printArtVariants ?? {}) };
    if (page.variantKey) {
      existing.artVariants[page.variantKey] ??= page.art && !page.art.includes("{variant}")
        ? page.art
        : `source/art/original/${page.variantKey}/${page.variantKey}/${number}.jpg`;
      existing.printArtVariants[page.variantKey] ??= page.printArt && !page.printArt.includes("{variant}")
        ? page.printArt
        : `source/art/original/${page.variantKey}/${page.variantKey}/${number}.jpg`;
    }
    const existingLines = Array.isArray(existing.lines) ? existing.lines : [];
    const pageLines = Array.isArray(page.lines) ? page.lines : [];
    if (pageLines.length) {
      const pageScore = pageLines.reduce((score, line) =>
        score + String(line.template ?? "").trim().length + (line.boxPt ? 20 : 0), 0);
      const existingScore = existingLines.reduce((score, line) =>
        score + String(line.template ?? "").trim().length + (line.boxPt ? 20 : 0), 0);
      if (pageScore > existingScore) {
        existing.lines = JSON.parse(JSON.stringify(pageLines));
        existing.storyText = page.storyText ?? existing.storyText;
      }
    }
  }
  return [...logical.values()].sort((a, b) => a.number - b.number);
}

export function getVariantPages(pages, key) {
  return normalizeProjectPages(pages)
    .filter((page) => Boolean(page.artVariants?.[key]))
    .sort((a, b) => a.number - b.number);
}

export function getNextVariantPage(pages, key) {
  const logical = normalizeProjectPages(pages);
  const missing = logical.find((page) => !page.artVariants?.[key]);
  if (missing) return missing;
  const number = logical.length
    ? Math.max(...logical.map((page) => page.number)) + 1
    : 1;
  return null;
}

export function normalizeVariantSourcePath(value, key, number) {
  if (typeof value !== "string" || !value) {
    return `${key}/${key}/${number}.jpg`;
  }
  const marker = "source/art/original/";
  if (value.includes(marker)) {
    return value.split(marker).at(-1);
  }
  if (value.startsWith("source/art/original")) {
    return value.replace(/^source\/art\/original\/?/, "");
  }
  if (value.includes("{variant}")) {
    return value.replaceAll("{variant}", key).replaceAll("{page}", String(number));
  }
  return value;
}
