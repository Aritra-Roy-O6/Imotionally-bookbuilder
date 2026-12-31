import { z } from "zod";

const relativePath = z
  .string()
  .min(1)
  .refine(
    (value) =>
      !value.startsWith("/") &&
      !value.startsWith("\\") &&
      /^[A-Za-z0-9._{}\/-]+$/.test(value) &&
      !/^[a-z]:/i.test(value) &&
      !value.split(/[\\/]+/).includes(".."),
    "Package paths must be relative and stay inside the package.",
  );

const imageReference = z.object({
  src: relativePath,
  alt: z.string().min(1).max(300),
}).strict();

const canvasSchema = z.object({
  kind: z.enum(["spread", "page"]),
  widthPx: z.number().int().positive(),
  heightPx: z.number().int().positive(),
  widthPt: z.number().finite().positive(),
  heightPt: z.number().finite().positive(),
  safeMarginPt: z.number().finite().nonnegative(),
  sourceDimensions: z.object({
    width: z.number().int().positive(),
    height: z.number().int().positive(),
  }).strict().optional(),
}).strict();

const choiceOption = z.object({
  id: z.string().regex(/^[a-z][a-z0-9_-]*$/i),
  label: z.string().min(1).max(120),
  code: z.string().regex(/^[A-Za-z0-9_-]{1,32}$/),
  swatch: z.string().max(40).optional(),
  image: relativePath.optional(),
  imagePrint: relativePath.optional(),
  imageDimensions: z.object({
    width: z.number().int().positive(),
    height: z.number().int().positive(),
  }).strict().optional(),
}).strict();

const boxPt = z.object({
  x: z.number().finite().nonnegative(),
  y: z.number().finite().nonnegative(),
  w: z.number().finite().positive(),
  h: z.number().finite().positive(),
}).strict();

const textLine = z.object({
  id: z.string().min(1).max(80),
  template: z.string().max(2000),
  changeableDefaults: z.array(z.object({
    id: z.string().min(1).max(80),
    defaultText: z.string().min(1).max(200),
  }).strict()).optional(),
  fontId: z.string().min(1).max(80),
  boxPt,
  align: z.enum(["left", "center", "right"]),
  valign: z.enum(["top", "middle", "bottom"]),
  sizePt: z.number().finite().positive(),
  lineHeightPt: z.number().finite().positive(),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
}).strict();

export const BookPackageManifestSchema = z.object({
  schemaVersion: z.literal(1),
  book: z.object({
    id: z.string().min(1).max(120),
    slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    title: z.string().min(1).max(200),
    titleTemplate: z.string().min(1).max(300),
    description: z.string().min(1).max(1000),
    ageGroup: z.string().min(1).max(80),
    theme: z.string().min(1).max(80),
    occasions: z.array(z.string().min(1).max(80)),
    recipients: z.array(z.string().min(1).max(80)).optional(),
    featured: z.boolean().optional(),
    dedicationPage: z.boolean().optional(),
    isNew: z.boolean().optional(),
    trending: z.boolean().optional(),
    published: z.boolean().optional(),
    formats: z.record(
      z.string().min(1),
      z.object({
        pricePaise: z.number().int().nonnegative(),
        label: z.string().min(1).max(80).optional(),
        description: z.string().max(500).optional(),
        enabled: z.boolean(),
      }).strict(),
    ),
    coverColors: z.array(z.object({
      id: z.string().min(1).max(80),
      label: z.string().min(1).max(80),
      color: z.string().regex(/^#[0-9a-f]{6}$/i),
      frontImage: relativePath.optional(),
      backImage: relativePath.optional(),
      frontPrint: relativePath.optional(),
      backPrint: relativePath.optional(),
      frontDimensions: z.object({ width: z.number().int().positive(), height: z.number().int().positive() }).strict().optional(),
      backDimensions: z.object({ width: z.number().int().positive(), height: z.number().int().positive() }).strict().optional(),
    }).strict()).min(1),
    coverImage: relativePath,
    coverBackImage: relativePath.optional(),
    coverPrint: relativePath.optional(),
    coverBackPrint: relativePath.optional(),
    coverDimensions: z.object({
      front: z.object({ width: z.number().int().positive(), height: z.number().int().positive() }).strict().optional(),
      back: z.object({ width: z.number().int().positive(), height: z.number().int().positive() }).strict().optional(),
    }).strict().optional(),
    galleryImages: z.array(imageReference),
  }).strict(),
  canvas: canvasSchema,
  fonts: z.array(z.object({
    id: z.string().regex(/^[a-z][a-z0-9_-]*$/i),
    family: z.string().regex(/^[A-Za-z0-9 -]{1,120}$/),
    web: relativePath.nullable(),
    print: relativePath.nullable(),
  }).strict()),
  characters: z.array(z.object({
    id: z.string().regex(/^[a-z][a-z0-9_-]*$/),
    label: z.string().min(1).max(80),
    gender: z.enum(["boy", "girl", "male", "female", "none", "both", "child", "adult"]),
    spectacled: z.boolean().optional(),
    genderLabelStyle: z.enum(["child", "adult"]).optional(),
    nameField: z.object({
      minLength: z.number().int().positive(),
      maxLength: z.number().int().positive(),
      pattern: z.string().min(1).max(300),
      casing: z.enum(["none", "upper", "lower", "title"]),
    }).strict(),
    choices: z.array(z.string().min(1).max(80)),
    portraits: z.record(z.string().min(1), z.object({
      preview: relativePath,
      print: relativePath,
    }).strict()).optional(),
  }).strict()).min(1),
  choices: z.record(
    z.string().min(1),
    z.object({
      label: z.string().min(1).max(120),
      options: z.array(choiceOption).min(1),
    }).strict(),
  ),
  variants: z.object({
    keyOrder: z.array(z.string().min(1)).min(1),
    separator: z.string().regex(/^[A-Za-z0-9_-]{1,8}$/),
  }).strict(),
  pages: z.array(z.object({
    id: z.string().min(1).max(80),
    number: z.number().int().positive(),
    variantKey: z.string().max(200).optional(),
    type: z.enum(["story", "dedication"]).optional(),
    characterIds: z.array(z.string().min(1).max(80)).optional(),
    storyText: z.string().max(10000).optional(),
    art: relativePath,
    printArt: relativePath,
    artVariants: z.record(z.string().min(1), relativePath).optional(),
    printArtVariants: z.record(z.string().min(1), relativePath).optional(),
    canvas: canvasSchema.optional(),
    artDimensions: z.record(z.string().min(1), z.object({
      width: z.number().int().positive(),
      height: z.number().int().positive(),
    }).strict()).optional(),
    lines: z.array(textLine),
  }).strict()).min(1),
  build: z.object({
    builderVersion: z.string().min(1),
    version: z.number().int().positive(),
    createdAt: z.string().datetime(),
    contentHash: z.string().regex(/^[a-f0-9]{64}$/i),
  }).strict(),
}).strict();

export function parseBookPackageManifest(value) {
  return BookPackageManifestSchema.parse(value);
}
