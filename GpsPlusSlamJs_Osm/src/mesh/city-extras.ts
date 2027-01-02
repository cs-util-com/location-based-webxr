/**
 * Every extra detail a city can show, by name, and which of them a page gets:
 * the usual ones, or what its link asks for.
 *
 * ONE LIST FOR ALL PAGES, so an extra has the same name in the link, in the
 * worker and in every app that draws the city.
 *
 * @see city-extras.ts.md
 */

/** What is known of an extra before anything is built. */
export interface CityExtra {
  /** Whether a page shows it when its link says nothing. */
  readonly isUsual: boolean;
  /**
   * Whether it is also built in AR. Absent: no. Over the camera picture the
   * real street is there, and an invented thing on it would be wrong.
   */
  readonly isInAr?: boolean;
}

/** In the order of the alphabet: one line for each extra. */
export const CITY_EXTRAS = {
  "contact-shade": { isUsual: true },
  graves: { isUsual: true },
  "wall-dirt": { isUsual: true },
} as const satisfies Readonly<Record<string, CityExtra>>;

export type CityExtraName = keyof typeof CITY_EXTRAS;

/**
 * The extras a build or a page shows, in the order of the list. A plain array:
 * it crosses a worker boundary, and equal choices make equal build keys.
 */
export type CityExtras = readonly CityExtraName[];

/** What a link says of the extras: names with commas between them, or `all`. */
export interface CityExtrasAsked {
  readonly with?: string | null;
  readonly without?: string | null;
}

/** Every extra at once, in `with` and in `without`. */
const ALL = "all";

const LIST: Readonly<Record<string, CityExtra>> = CITY_EXTRAS;
const NAMES = Object.keys(LIST) as CityExtraName[];

/**
 * The usual extras, plus those of `with`, less those of `without`. A name in
 * both is left out; `all` counts before any single name, so `without=all` and
 * `with=graves` leave the graves alone. A name that is not in the list is
 * ignored with one warning.
 */
export function chooseCityExtras(
  asked: CityExtrasAsked = {},
  // eslint-disable-next-line no-console -- the one report of a mistyped link
  warn: (message: string) => void = console.warn,
): CityExtras {
  const namesOf = (key: "with" | "without"): ReadonlySet<string> => {
    const names = (asked[key] ?? "")
      .split(",")
      .map((name) => name.trim().toLowerCase())
      .filter((name) => name !== "");
    const unknown = names.filter(
      (name) => name !== ALL && !Object.hasOwn(LIST, name),
    );
    if (unknown.length > 0) {
      warn(`${key}: "${unknown.join(",")}" ignored: no such extra`);
    }
    return new Set(names);
  };
  const [added, left] = [namesOf("with"), namesOf("without")];
  const isBase = (name: string): boolean =>
    !left.has(ALL) && (added.has(ALL) || LIST[name]!.isUsual);
  return NAMES.filter(
    (name) => !left.has(name) && (added.has(name) || isBase(name)),
  );
}

/** Those of `extras` that are also built in AR. */
export const cityExtrasInAr = (extras: CityExtras): CityExtras =>
  extras.filter((name) => LIST[name]?.isInAr === true);
