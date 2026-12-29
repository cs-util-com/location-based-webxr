/**
 * The trials of the ground's surface a link asks for: `?try=` with a list of
 * parts or one whole look. Read by the page and by what it asks the worker for.
 *
 * @see ground-trial-keys.ts.md
 */

/** Each part can be drawn alone, for its picture and its cost. */
export const GROUND_PARTS = [
  "colours",
  "patches",
  "hollows",
  "edges",
  "rows",
  "worn",
  "flowers",
  "grain",
  "yards",
  "rock",
  "climate",
] as const;

export type GroundPart = (typeof GROUND_PARTS)[number];

/** The palettes: today's, and those made from measured reflectance. */
export type GroundPalette = "today" | "natural" | "summer" | "lush";

export interface GroundTrialChoice {
  readonly parts: ReadonlySet<GroundPart>;
  readonly palette: GroundPalette;
  /** How strong the patches are, 1 for their own strength. */
  readonly strength: number;
}

const LOOKS: Readonly<
  Record<
    string,
    { parts: readonly GroundPart[]; palette: GroundPalette; strength: number }
  >
> = {
  quiet: {
    parts: ["colours", "patches", "edges", "grain", "climate"],
    palette: "natural",
    strength: 0.6,
  },
  farmed: {
    parts: [
      "colours",
      "patches",
      "hollows",
      "edges",
      "rows",
      "worn",
      "grain",
      "yards",
      "climate",
    ],
    palette: "natural",
    strength: 0.8,
  },
  flowering: {
    parts: [
      "colours",
      "patches",
      "hollows",
      "edges",
      "worn",
      "flowers",
      "grain",
      "yards",
      "rock",
      "climate",
    ],
    palette: "lush",
    strength: 1.1,
  },
  latesummer: {
    parts: [
      "colours",
      "patches",
      "hollows",
      "edges",
      "rows",
      "worn",
      "grain",
      "yards",
      "rock",
      "climate",
    ],
    palette: "summer",
    strength: 1.2,
  },
  whole: {
    parts: GROUND_PARTS,
    palette: "natural",
    strength: 1,
  },
};

/** The trial of a link; undefined without the key or with no known part. */
export function groundTrialOf(search: string): GroundTrialChoice | undefined {
  const names = (new URLSearchParams(search).get("try") ?? "").split(",");
  const look = names
    .map((name) => (Object.hasOwn(LOOKS, name) ? LOOKS[name] : undefined))
    .find((l) => l !== undefined);
  const parts = new Set<GroundPart>([
    ...(look?.parts ?? []),
    ...GROUND_PARTS.filter((part) => names.includes(part)),
  ]);
  if (parts.size === 0) return undefined;
  return {
    parts,
    palette: look?.palette ?? (parts.has("colours") ? "natural" : "today"),
    strength: look?.strength ?? 1,
  };
}

/** What the trial needs of the worker's build. */
export function groundTrialBuild(
  search: string,
): { readonly parcels: boolean } | undefined {
  const trial = groundTrialOf(search);
  return trial && { parcels: trial.parts.has("rows") };
}
