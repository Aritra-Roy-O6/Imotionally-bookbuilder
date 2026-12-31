export function getVariants(manifest, page) {
  if (page?.variantKey) {
    return [{ key: page.variantKey, options: {} }];
  }
  if (!/^[A-Za-z0-9_-]{1,8}$/.test(manifest.variants.separator)) {
    throw new Error("Variant separator contains unsupported path characters.");
  }
  const { choices } = manifest;
  const characters = manifest.characters ?? [];
  const requestedIds = Array.isArray(page?.characterIds)
    ? page.characterIds
    : characters.map(({ id }) => id);
  const selectedCharacters = requestedIds
    .map((id) => characters.find((character) => character.id === id))
    .filter(Boolean);
  const multipleCharacters = selectedCharacters.length > 1;
  const slots = [];

  for (const choiceId of manifest.variants.keyOrder) {
    const choice = choices[choiceId];
    if (!choice) throw new Error(`Unknown variant choice "${choiceId}".`);
    if (choice.options.some(({ code }) => !/^[A-Za-z0-9_-]{1,32}$/.test(code))) {
      throw new Error(`Variant choice "${choiceId}" contains an unsafe option code.`);
    }
    const owners = selectedCharacters.filter((character) =>
      character.choices?.includes(choiceId),
    );
    if (owners.length) {
      for (const owner of owners) {
        slots.push({ choiceId, characterId: owner.id, choice });
      }
    } else if (!characters.length) {
      slots.push({ choiceId, characterId: "", choice });
    }
  }

  if (!slots.length) return [{ key: "default", options: {} }];
  const combinations = slots.reduce(
    (rows, slot) =>
      rows.flatMap((parts) =>
        slot.choice.options.map((option) => [...parts, { ...slot, option }]),
      ),
    [[]],
  );
  return combinations.map((parts) => ({
    key: parts.map(({ characterId, option }) =>
      multipleCharacters && characterId
        ? `${characterId}-${option.id ?? option.code}`
        : option.id ?? option.code,
    ).join(manifest.variants.separator),
    options: Object.fromEntries(parts.map(({ choiceId, characterId, option }) => [
      multipleCharacters && characterId
        ? `${characterId}.${choiceId}`
        : choiceId,
      option,
    ])),
  }));
}

export function getCharacterPortraitVariants(manifest, characterId) {
  return getVariants(manifest, {
    characterIds: [characterId],
    keyByOptionId: true,
  });
}

export function variantLabel(manifest, options) {
  const entries = Object.entries(options ?? {});
  if (!entries.length) return "Default";
  return entries.map(([choiceKey, option]) => {
    const dot = choiceKey.indexOf(".");
    const characterId = dot >= 0 ? choiceKey.slice(0, dot) : "";
    const choiceId = dot >= 0 ? choiceKey.slice(dot + 1) : choiceKey;
    const character = manifest.characters?.find((item) => item.id === characterId);
    const choice = manifest.choices?.[choiceId]?.label;
    const prefix = character ? `${character.label} ${choice ?? choiceId}` : choice ?? choiceId;
    return `${prefix}: ${option.label}`;
  }).join(" · ");
}

export function getExpectedArtFiles(manifest) {
  return manifest.pages.flatMap((page) => {
    const keys = page.variantKey
      ? [page.variantKey]
      : getVariants(manifest, page).map(({ key }) => key);
    return keys.flatMap((key) => [
      `art/preview/${key}/${page.id}.webp`,
      page.printArtVariants?.[key] ?? `art/print/${key}/${page.id}.jpg`,
    ]);
  });
}

export function getStoryPages(pages = []) {
  return pages.filter((page) => page.type !== "dedication");
}
