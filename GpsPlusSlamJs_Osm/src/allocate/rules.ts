/**
 * The rules of an allocation as plain data, and their check.
 *
 * A rule set says which kinds of places an app wants, how often, how large and
 * how far apart. Nothing here knows a kind by name.
 *
 * @see rules.ts.md
 */

/** What an app wants of one kind of place. */
export interface KindRule {
  /** The name. Two kinds never share one. */
  readonly kind: string;
  /** Who is asked first: 1 before 2. Whole number, no two equal. */
  readonly priority: number;
  /** Diameter of the ground in metres. */
  readonly groundSizeM: number;
  /** 3 = about every third field that has room for it. At least 1. */
  readonly oneFieldIn: number;
  /** At least this far to the next place of the same kind, edge to edge. */
  readonly distanceToSameM?: number;
  /** Promise: at least one per region of about this width. */
  readonly atLeastOnePerKm?: number;
  /** Promise: how many per region. Blank means 1. */
  readonly atLeast?: number;
  /** Which rating counts. Blank means the one with the name of the kind. */
  readonly ratingColumn?: string;
  /** The lowest rating a small cell under the ground may have. Blank means 1. */
  readonly minRating?: number;
  /**
   * The steepest slope under the ground, in whole percent, as slopes are
   * counted. Blank means any.
   */
  readonly maxSlopePercent?: number;
  /** Take the best rated ground of a field, not the first that fits. */
  readonly bestGroundFirst?: boolean;
}

/** How two different kinds stand to each other. */
export interface PairRule {
  readonly kinds: readonly [string, string];
  /** `"apart"`: never on the same ground. A number: metres, edge to edge. */
  readonly rule: "apart" | number;
}

/** Everything an app wants. A pair that is not listed is `"apart"`. */
export interface AllocationRules {
  readonly kinds: readonly KindRule[];
  readonly pairs?: readonly PairRule[];
}

/** The three sizes a promised region can have: about 0.35, 0.9 and 2.4 km. */
export type RegionSize = "small" | "medium" | "large";

/** About how wide a region of each size is, in kilometres. */
export const REGION_WIDTH_KM: Readonly<Record<RegionSize, number>> = {
  small: 0.35,
  medium: 0.9,
  large: 2.4,
};

/** The most fields a region of each size has. */
export const REGION_FIELDS: Readonly<Record<RegionSize, number>> = {
  small: 7,
  medium: 49,
  large: 343,
};

/** A promise: `count` places in every region of `size`. */
export interface KindPromise {
  readonly size: RegionSize;
  readonly count: number;
}

/** One kind with every blank filled in. */
export interface CheckedKind {
  readonly kind: string;
  readonly groundRadiusM: number;
  /** A draw below this wins: `1 / oneFieldIn`. */
  readonly share: number;
  readonly promise: KindPromise | undefined;
  readonly ratingColumn: string;
  readonly minRating: number;
  readonly maxSlopePercent: number | undefined;
  readonly bestGroundFirst: boolean;
}

/** Rules that `checkRules` has accepted. */
export interface CheckedRules {
  /** By priority, the one that is asked first in front. */
  readonly kinds: readonly CheckedKind[];
  /** The metres two kinds keep, edge to edge; 0 when they need none. */
  distanceM(kind: string, other: string): number;
}

/** One thing that is wrong with a rule set. */
export interface RuleMistake {
  /** The kind, or the two kinds of a pair, as far as they can be named. */
  readonly kinds: readonly string[];
  /** The property that is wrong. */
  readonly property: string;
  /** What is wrong and what to write there. */
  readonly message: string;
}

export type RulesCheck =
  | { readonly ok: true; readonly rules: CheckedRules }
  | { readonly ok: false; readonly mistakes: readonly RuleMistake[] };

export interface CheckOptions {
  /**
   * The rating columns the app has. With them a `ratingColumn` that does not
   * exist is a mistake; without them nobody can tell.
   */
  readonly ratingColumns?: readonly string[];
}

/**
 * The largest ground that fits every field. The narrowest field of the H3 grid
 * is 91.5 m wide inside its border, and a ground stays 6 m away from each side.
 */
const LARGEST_GROUND_M = 79;
/** A longer distance would ask for more map than a phone can hold. */
const LONGEST_DISTANCE_M = 3000;
/**
 * How far one field may look: the largest distance of every kind added up, and
 * the widest promised region.
 *
 * Provisional. One kind at 3,000 m asks for 1,400 fields; ten kinds at 300 m,
 * the worst found at this limit, for 14,600, each some 45 ms of work. Twice
 * the limit asks for more than 12,000 fields with two kinds already. Raising
 * it later moves no place, lowering it would refuse rules that are in use.
 */
const LONGEST_REACH_M = 3000;
/**
 * Provisional. A chain of fields gets longer by each kind, also when the kinds
 * keep short distances: 32 kinds at 90 m ask for 9,200 fields.
 */
const MOST_KINDS = 32;
const PROMISE_KM = { from: 0.25, to: 4 } as const;

type Mistakes = RuleMistake[];
type Row = Readonly<Record<string, unknown>>;

/** What a number in a rule has to be. */
interface NumberRule {
  readonly fits: (value: number) => boolean;
  readonly say: string;
  readonly required?: true;
}

const wholeFromOne = (value: number): boolean =>
  Number.isInteger(value) && value >= 1;

const DISTANCE: NumberRule = {
  fits: (value) => value >= 0 && value <= LONGEST_DISTANCE_M,
  say: `metres from 0 to ${LONGEST_DISTANCE_M}`,
};

const NUMBERS: Readonly<Record<string, NumberRule>> = {
  priority: {
    fits: wholeFromOne,
    say: "a whole number from 1",
    required: true,
  },
  groundSizeM: {
    fits: (value) => value > 0 && value <= LARGEST_GROUND_M,
    say: `metres above 0, at most ${LARGEST_GROUND_M}`,
    required: true,
  },
  oneFieldIn: {
    fits: (value) => value >= 1,
    say: "a number from 1, where 3 means every third field",
    required: true,
  },
  distanceToSameM: DISTANCE,
  atLeastOnePerKm: {
    fits: (value) => value >= PROMISE_KM.from && value <= PROMISE_KM.to,
    say: `kilometres from ${PROMISE_KM.from} to ${PROMISE_KM.to}`,
  },
  atLeast: { fits: wholeFromOne, say: "a whole number from 1" },
  minRating: {
    // 0 forbids ground in every rating, so it is no lowest rating.
    fits: (value) => value >= 0.01,
    say: "a rating from 0.01, where 1 is average ground",
  },
  maxSlopePercent: {
    fits: (value) => Number.isInteger(value) && value >= 0,
    say: "a whole number of percent from 0",
  },
};

const KIND_PROPERTIES: ReadonlySet<string> = new Set([
  ...Object.keys(NUMBERS),
  "kind",
  "ratingColumn",
  "bestGroundFirst",
]);
const RULES_PROPERTIES: ReadonlySet<string> = new Set(["kinds", "pairs"]);
const PAIR_PROPERTIES: ReadonlySet<string> = new Set(["kinds", "rule"]);

/**
 * Checks a rule set. A set with one mistake is not used in part: the answer is
 * either the whole set, ready for `createAllocation`, or every mistake in it.
 */
export function checkRules(
  rules: AllocationRules,
  options: CheckOptions = {},
): RulesCheck {
  const mistakes: Mistakes = [];
  const kinds = rowsOf(rules, "kinds", mistakes);
  const pairs = rowsOf(rules, "pairs", mistakes);
  if (isRow(rules)) {
    checkNames(rules, RULES_PROPERTIES, (property, message) => {
      mistakes.push({ kinds: [], property, message });
    });
  }

  if (kinds.length > MOST_KINDS) {
    const message = `has ${kinds.length} kinds; at most ${MOST_KINDS} are possible`;
    mistakes.push({ kinds: [], property: "kinds", message });
  }
  for (const row of kinds) checkKind(row, options, mistakes);
  checkSame(kinds, "kind", "is used by more than one kind", mistakes);
  checkSame(
    kinds,
    "priority",
    "is the priority of more than one kind; give each its own",
    mistakes,
  );
  checkPairs(pairs, new Set(kinds.map((row) => row["kind"])), mistakes);

  if (mistakes.length > 0) return { ok: false, mistakes };
  const checked = filledIn(rules);
  const reachM = reachOf(checked);
  if (reachM > LONGEST_REACH_M) {
    return { ok: false, mistakes: [reachesTooFar(reachM)] };
  }
  return { ok: true, rules: checked };
}

/**
 * A measure of how far away a field can lie that decides about another one. A
 * place looks at the places near it, those at the ones near them, and so on
 * through the kinds. It can be more in the worst case, because a kind looks at
 * itself and at stronger ones, each time up to its largest distance. Regions lie
 * inside each other and never look at one of their own size, so only the widest
 * one counts.
 */
function reachOf(rules: CheckedRules): number {
  const { kinds } = rules;
  let reachM = 0;
  let regionM = 0;
  for (const { kind, promise } of kinds) {
    reachM += Math.max(
      ...kinds.map((other) => rules.distanceM(kind, other.kind)),
    );
    if (promise === undefined) continue;
    regionM = Math.max(regionM, REGION_WIDTH_KM[promise.size] * 1000);
  }
  return reachM + regionM;
}

const reachesTooFar = (reachM: number): RuleMistake => ({
  kinds: [],
  property: "distanceToSameM",
  message:
    `the largest distance of each kind and the widest promised region ` +
    `are ${Math.ceil(reachM)} m together; at most ${LONGEST_REACH_M} are ` +
    `possible, so choose shorter distances or a smaller region`,
});

/** The region size whose width is nearest to a wish in kilometres. */
export function regionSizeFor(km: number): RegionSize {
  const sizes = Object.keys(REGION_WIDTH_KM) as RegionSize[];
  return sizes.reduce((best, size) =>
    Math.abs(REGION_WIDTH_KM[size] - km) < Math.abs(REGION_WIDTH_KM[best] - km)
      ? size
      : best,
  );
}

/** The list under `name`, with everything that is no row reported. */
function rowsOf(
  rules: AllocationRules,
  name: "kinds" | "pairs",
  mistakes: Mistakes,
): readonly Row[] {
  const list: unknown = (rules as unknown as Row | undefined)?.[name];
  if (list === undefined && name === "pairs") return [];
  if (!Array.isArray(list)) {
    mistakes.push({ kinds: [], property: name, message: "has to be a list" });
    return [];
  }
  // `Array.from` gives a gap in the list as an entry; `filter` alone skips it.
  return Array.from(list as unknown[]).filter((row): row is Row => {
    if (isRow(row)) return true;
    mistakes.push({
      kinds: [],
      property: name,
      message: `holds ${shown(row)}, which is no entry`,
    });
    return false;
  });
}

const isRow = (value: unknown): value is Row =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function checkKind(row: Row, options: CheckOptions, mistakes: Mistakes): void {
  const name = row["kind"];
  const kinds = typeof name === "string" ? [name] : [];
  const wrong = (property: string, message: string): void => {
    mistakes.push({ kinds, property, message });
  };

  if (!isName(name)) {
    wrong("kind", `is ${shown(name)}; write a name without blanks around it`);
  }
  for (const [property, rule] of Object.entries(NUMBERS)) {
    const message = numberMistake(row[property], rule);
    if (message !== undefined) wrong(property, message);
  }
  const best = row["bestGroundFirst"];
  if (best !== undefined && typeof best !== "boolean") {
    wrong("bestGroundFirst", `is ${shown(best)}; write true or leave it out`);
  }
  const column = row["ratingColumn"];
  if (column !== undefined && !isText(column)) {
    wrong("ratingColumn", `is ${shown(column)}; write a name or leave it out`);
  } else {
    checkColumn(column ?? name, options, wrong);
  }
  checkCount(row, wrong);
  checkNames(row, KIND_PROPERTIES, wrong);
}

type Wrong = (property: string, message: string) => void;

function checkColumn(column: unknown, options: CheckOptions, wrong: Wrong) {
  const known = options.ratingColumns;
  if (known === undefined || !isText(column) || known.includes(column)) return;
  wrong(
    "ratingColumn",
    `there is no rating ${shown(column)}; there are ${known.join(", ")}`,
  );
}

/** `atLeast` needs a region to count in, and room in it. */
function checkCount(row: Row, wrong: Wrong): void {
  const count = row["atLeast"];
  const km = row["atLeastOnePerKm"];
  if (typeof count !== "number") return;
  if (km === undefined) {
    wrong("atLeast", "needs atLeastOnePerKm, which says the region");
    return;
  }
  if (typeof km !== "number") return;
  const most = REGION_FIELDS[regionSizeFor(km)];
  if (count > most) {
    wrong("atLeast", `is ${count}, but such a region has ${most} fields`);
  }
}

/** A property nobody reads is a typing mistake, not a wish to be ignored. */
function checkNames(row: Row, known: ReadonlySet<string>, wrong: Wrong): void {
  for (const property of Object.keys(row)) {
    if (!known.has(property)) wrong(property, "is not a property of a rule");
  }
}

function numberMistake(value: unknown, rule: NumberRule): string | undefined {
  if (value === undefined) {
    return rule.required ? `is missing; write ${rule.say}` : undefined;
  }
  const fits =
    typeof value === "number" && Number.isFinite(value) && rule.fits(value);
  return fits ? undefined : `is ${shown(value)}; write ${rule.say}`;
}

/** Reports each value that more than one kind has, once. */
function checkSame(
  rows: readonly Row[],
  property: string,
  message: string,
  mistakes: Mistakes,
): void {
  const byValue = new Map<unknown, Row[]>();
  for (const row of rows) {
    const value = row[property];
    const same = byValue.get(value);
    if (same === undefined) byValue.set(value, [row]);
    else same.push(row);
  }
  for (const [value, same] of byValue) {
    if (value === undefined || same.length < 2) continue;
    mistakes.push({
      kinds: same.map(({ kind }) =>
        typeof kind === "string" ? kind : shown(kind),
      ),
      property,
      message: `${shown(value)} ${message}`,
    });
  }
}

function checkPairs(
  pairs: readonly Row[],
  names: ReadonlySet<unknown>,
  mistakes: Mistakes,
): void {
  const seen = new Set<string>();
  for (const pair of pairs) {
    const both: unknown = pair["kinds"];
    const kinds = Array.isArray(both) ? Array.from(both as unknown[]) : [];
    if (kinds.length !== 2 || !kinds.every(isText)) {
      mistakes.push({
        kinds: [],
        property: "kinds",
        message: `is ${shown(both)}; write the names of two kinds`,
      });
      continue;
    }
    const wrong: Wrong = (property, message) => {
      mistakes.push({ kinds, property, message });
    };
    checkPairNames(kinds, names, wrong);
    checkPairRule(pair["rule"], wrong);
    checkNames(pair, PAIR_PROPERTIES, wrong);
    const key = JSON.stringify([...kinds].sort());
    if (seen.has(key)) wrong("kinds", "stands in the list more than once");
    seen.add(key);
  }
}

function checkPairNames(
  kinds: readonly string[],
  names: ReadonlySet<unknown>,
  wrong: Wrong,
): void {
  for (const kind of new Set(kinds)) {
    if (!names.has(kind)) wrong("kinds", `there is no kind ${shown(kind)}`);
  }
  if (kinds[0] === kinds[1]) {
    wrong("kinds", "names one kind twice; write distanceToSameM at the kind");
  }
}

function checkPairRule(rule: unknown, wrong: Wrong): void {
  if (rule === "apart") return;
  if (rule === "inside") {
    wrong("rule", '"inside" is not supported yet; write "apart" or metres');
    return;
  }
  const message = numberMistake(rule, { ...DISTANCE, required: true });
  if (message !== undefined) wrong("rule", `${message}, or "apart"`);
}

function filledIn(rules: AllocationRules): CheckedRules {
  const metres = new Map<string, number>();
  for (const row of rules.kinds) {
    metres.set(pairKey(row.kind, row.kind), row.distanceToSameM ?? 0);
  }
  for (const { kinds, rule } of rules.pairs ?? []) {
    metres.set(pairKey(...kinds), rule === "apart" ? 0 : rule);
  }
  return {
    kinds: [...rules.kinds]
      .sort((a, b) => a.priority - b.priority)
      .map(checkedKind),
    distanceM: (kind, other) => metres.get(pairKey(kind, other)) ?? 0,
  };
}

function checkedKind(row: KindRule): CheckedKind {
  const km = row.atLeastOnePerKm;
  return {
    kind: row.kind,
    groundRadiusM: row.groundSizeM / 2,
    share: 1 / row.oneFieldIn,
    promise:
      km === undefined
        ? undefined
        : { size: regionSizeFor(km), count: row.atLeast ?? 1 },
    ratingColumn: row.ratingColumn ?? row.kind,
    minRating: row.minRating ?? 1,
    maxSlopePercent: row.maxSlopePercent,
    bestGroundFirst: row.bestGroundFirst ?? false,
  };
}

function pairKey(kind: string, other: string): string {
  return JSON.stringify(kind < other ? [kind, other] : [other, kind]);
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

/** Text the draws can write into an address: no half of a character. */
function isName(value: unknown): value is string {
  return isText(value) && value === value.trim() && !/\p{Cs}/u.test(value);
}

function shown(value: unknown): string {
  if (value === undefined) return "missing";
  if (typeof value === "number") return String(value);
  try {
    return JSON.stringify(value) ?? typeof value;
  } catch {
    // A bigint, or an object that holds itself.
    return typeof value === "bigint" ? `${value}n` : typeof value;
  }
}
