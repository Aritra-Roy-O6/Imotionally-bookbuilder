export function getVariants(manifest) {
  if (!/^[A-Za-z0-9_-]{1,8}$/.test(manifest.variants.separator)) {
    throw new Error("Variant separator contains unsupported path characters.");
  }
  const { choices } = manifest;
  return manifest.variants.keyOrder.reduce(
    (variants, choiceId) => {
      const choice = choices[choiceId];
      if (!choice) throw new Error(`Unknown variant choice "${choiceId}".`);
      if (choice.options.some(({ code }) => !/^[A-Za-z0-9_-]{1,32}$/.test(code))) {
        throw new Error(`Variant choice "${choiceId}" contains an unsafe option code.`);
      }
      return variants.flatMap((parts) =>
        choice.options.map((option) => [...parts, option]),
      );
    },
    [[]],
  ).map((options) => ({
    key: options.map(({ code }) => code).join(manifest.variants.separator),
    options: Object.fromEntries(
      manifest.variants.keyOrder.map((choiceId, index) => [
        choiceId,
        options[index],
      ]),
    ),
  }));
}

export function getExpectedArtFiles(manifest) {
  if (manifest.pages.some((page) => page.variantKey)) {
    return manifest.pages.flatMap((page) => {
      const keys = page.variantKey ? [page.variantKey] : getVariants(manifest).map(({ key }) => key);
      return keys.flatMap((key) => [
        `art/preview/${key}/${page.number}.webp`,
        `art/print/${key}/${page.number}.jpg`,
      ]);
    });
  }
  return getVariants(manifest).flatMap(({ key }) => [
    ...manifest.pages.flatMap((page) => [
      page.art.replaceAll("{variant}", key).replaceAll("{page}", String(page.number)),
      page.printArt.replaceAll("{variant}", key).replaceAll("{page}", String(page.number)),
    ]),
    ...(manifest.portraitArt
      ? [
          manifest.portraitArt.preview.replaceAll("{variant}", key),
          manifest.portraitArt.print.replaceAll("{variant}", key),
        ]
      : []),
  ]);
}
