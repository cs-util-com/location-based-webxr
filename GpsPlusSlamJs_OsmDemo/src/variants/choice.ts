/**
 * The link's switches for looks that are tried side by side: `areas`,
 * `statues`, `signs` and `roofdetails`, each a number, 0 being the shipped
 * look. Read once at boot; nothing writes them back.
 *
 * @see choice.ts.md
 */

/** The look chosen per subject; 0 is the shipped one. */
export interface VariantChoice {
  readonly areas: number;
  readonly statues: number;
  readonly signs: number;
  readonly roofdetails: number;
}

export const NO_VARIANTS: VariantChoice = {
  areas: 0,
  statues: 0,
  signs: 0,
  roofdetails: 0,
};

/** A look's number, or 0 for anything that names none up to `count`. */
function lookOf(value: string | null, count: number): number {
  if (value === null || !/^[1-9]\d?$/.test(value)) return 0;
  const look = Number(value);
  return look <= count ? look : 0;
}

/** The choice a link names. */
export function variantsAtBoot(search: string): VariantChoice {
  const params = new URLSearchParams(search);
  return {
    areas: lookOf(params.get("areas"), 10),
    statues: lookOf(params.get("statues"), 4),
    signs: lookOf(params.get("signs"), 4),
    roofdetails: lookOf(params.get("roofdetails"), 3),
  };
}
