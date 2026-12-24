/**
 * Who stands where: the promises of every region first, then the chances.
 *
 * @see allocation.ts.md
 */

import type { LatLng } from "../model/osm-feature.js";
import type { PlanarPoint } from "../spatial/point-in-ring.js";
import { compareText } from "../utils/compare-text.js";
import { flatFrameAt } from "./flat-frame.js";
import {
  type Ground,
  groundDistance,
  moved,
  radiusOf,
} from "./ground-shape.js";
import type { CheckedKind, KindPromise, RegionSize } from "./rules.js";
import { REGION_WIDTH_KM } from "./rules.js";
import type { Spot } from "./spot.js";
import {
  type AllocationSetup,
  type FieldSpots,
  checkSeed,
  drawOf,
  wantedKinds,
} from "./wishes.js";

/** The answer hangs on fields nobody has looked at yet. */
export interface Undecided {
  readonly state: "undecided";
  /** The fields to hand to `learn`. With all of them the answer is there. */
  readonly fields: readonly string[];
  /** The regions whose promises are open as long as these fields are. */
  readonly regions: readonly string[];
}

/** A place that stands. */
export interface Placed extends Spot {
  readonly state: "placed";
  readonly field: string;
  readonly kind: string;
  /** A promise put it there, not a chance. */
  readonly promised: boolean;
  /** By how much it stands too near to another promise; 0 for a chance. */
  readonly missingM: number;
}

export type FieldAnswer =
  Placed | { readonly state: "empty"; readonly field: string } | Undecided;

/** What became of the promise of a kind in one region. */
export interface PromiseAnswer {
  readonly state: "decided";
  readonly kind: string;
  readonly region: string;
  /** How many the rules ask for. Fewer places mean: no room for more. */
  readonly asked: number;
  readonly places: readonly Placed[];
}

export interface Allocation {
  /**
   * Takes a copy of the spots of a field. What is held about it already stays.
   *
   * @throws RangeError for no field with spots, or a value among them that is
   * neither a spot nor `null`; nothing of the field is taken then.
   */
  learn(spots: FieldSpots): void;
  /**
   * What stands in a field, or what has to be known first.
   *
   * @throws RangeError for a number of `rowFor` outside of 0 to below 1.
   */
  decide(field: string): FieldAnswer;
  /**
   * The promise of a kind in the region around a field; `undefined` when the
   * rules promise none.
   *
   * @throws RangeError as `decide` does.
   */
  promiseAround(
    field: string,
    kind: string,
  ): PromiseAnswer | Undecided | undefined;
}

/** `undefined` stands for "not known yet" in every function below. */
type Known<T> = T | undefined;
type PromisedKind = CheckedKind & { readonly promise: KindPromise };

/** A promised place, with its missing metres in whole centimetres. */
interface Standing {
  readonly kind: string;
  readonly field: string;
  readonly spot: Spot;
  readonly missingCm: number;
}

/** What lies around a region, for the distance a promised kind keeps. */
interface RegionBorder {
  readonly halfM: number;
  /** The outlines of the fields of other regions, by field. */
  readonly outlines: ReadonlyMap<string, readonly LatLng[]>;
}

/** What one question found missing. */
interface Question {
  readonly fields: Set<string>;
  readonly regions: Set<string>;
  /** What this question has already found to be open, not to look twice. */
  openIn(held: Table<string, unknown>): Table<string, true>;
}

export function createAllocation(setup: AllocationSetup): Allocation {
  checkSeed(setup);
  return new Decider(setup);
}

/** Values by two keys: a kind or a distance, and a field or a region. */
class Table<K, V> {
  private readonly rows = new Map<K, Map<string, V>>();

  get(key: K, id: string): V | undefined {
    return this.rows.get(key)?.get(id);
  }

  set(key: K, id: string, value: V): void {
    const row = this.rows.get(key);
    if (row === undefined) this.rows.set(key, new Map([[id, value]]));
    else row.set(id, value);
  }

  getOr(key: K, id: string, make: () => V): V {
    const held = this.get(key, id);
    if (held !== undefined) return held;
    const value = make();
    this.set(key, id, value);
    return value;
  }
}

class Decider implements Allocation {
  private readonly setup: AllocationSetup;
  private readonly promisedKinds: readonly PromisedKind[];
  private readonly spots = new Map<string, Map<string, Spot | null>>();
  /** Answers that are final. Each follows from spots, which never change. */
  private readonly promises = new Table<string, readonly Standing[]>();
  private readonly candidates = new Table<string, boolean>();
  private readonly chances = new Table<string, boolean>();
  /** Only to be fast: each is the same whenever it is asked for. */
  private readonly wishes = new Map<string, ReadonlySet<string>>();
  private readonly draws = new Table<string, number>();
  private readonly near = new Table<number, readonly string[]>();

  constructor(setup: AllocationSetup) {
    this.setup = setup;
    this.promisedKinds = setup.rules.kinds.filter(
      (kind): kind is PromisedKind => kind.promise !== undefined,
    );
  }

  learn(given: FieldSpots): void {
    if (!isFieldWithSpots(given)) {
      throw new RangeError("What is learned has to be a field and its spots");
    }
    const { field } = given;
    const spots = Object.entries(given.spots);
    for (const [kind, spot] of spots) {
      if (spot === null || isWholeSpot(spot)) continue;
      throw new RangeError(
        `The spot of ${kind} in ${field} is no spot or null`,
      );
    }
    const held = this.spots.get(field) ?? new Map<string, Spot | null>();
    for (const [kind, spot] of spots) {
      if (!held.has(kind)) held.set(kind, spot && ownCopyOf(spot));
    }
    this.spots.set(field, held);
  }

  decide(field: string): FieldAnswer {
    const question = newQuestion();
    let open = false;
    for (const kind of this.promisedKinds) {
      const standing = this.promisedAt(question, kind, field);
      if (standing === undefined) open = true;
      else if (standing !== null) return placedByPromise(standing);
    }
    for (const kind of this.setup.rules.kinds) {
      const stands = this.chanceAt(question, kind, field);
      if (stands === undefined) open = true;
      if (stands !== true) continue;
      const spot = this.spotAt(question, kind.kind, field);
      if (spot) return placed(kind.kind, field, spot, false, 0);
    }
    return open ? undecided(question) : { state: "empty", field };
  }

  promiseAround(
    field: string,
    kind: string,
  ): PromiseAnswer | Undecided | undefined {
    const promised = this.promisedKinds.find((one) => one.kind === kind);
    if (promised === undefined) return undefined;
    const question = newQuestion();
    const region = this.setup.grid.regionOf(field, promised.promise.size);
    const standing = this.promisedIn(question, promised, region);
    if (standing === undefined) return undecided(question);
    return {
      state: "decided",
      kind,
      region,
      asked: promised.promise.count,
      places: standing.map(placedByPromise),
    };
  }

  // --- Promises -----------------------------------------------------------

  /** The promised place of a kind in a field, `null` for none. */
  private promisedAt(
    question: Question,
    kind: PromisedKind,
    field: string,
  ): Known<Standing | null> {
    const region = this.setup.grid.regionOf(field, kind.promise.size);
    const standing = this.promisedIn(question, kind, region);
    if (standing === undefined) return undefined;
    return standing.find((one) => one.field === field) ?? null;
  }

  /** All promised places of a kind in one of its regions. */
  private promisedIn(
    question: Question,
    kind: PromisedKind,
    region: string,
  ): Known<readonly Standing[]> {
    const held = this.promises.get(kind.kind, region);
    if (held !== undefined) return held;
    const open = question.openIn(this.promises);
    if (open.get(kind.kind, region)) return undefined;

    const fields = this.setup.grid.fieldsOf(region);
    const stronger = this.strongerAround(question, kind, fields);
    const spots = fields.map((field) => ({
      field,
      spot: this.spotAt(question, kind.kind, field),
    }));
    if (
      stronger === undefined ||
      spots.some(({ spot }) => spot === undefined)
    ) {
      question.regions.add(region);
      open.set(kind.kind, region, true);
      return undefined;
    }
    const standing = this.keepPromise(kind, region, stronger, spots);
    this.promises.set(kind.kind, region, standing);
    return standing;
  }

  /**
   * The promised places of stronger kinds that a region has to look at: in
   * itself, in the regions inside it, and in the larger one around it.
   */
  private strongerAround(
    question: Question,
    kind: PromisedKind,
    fields: readonly string[],
  ): Known<readonly Standing[]> {
    const found: Standing[] = [];
    let open = false;
    for (const other of this.promisedKinds) {
      if (other === kind) break;
      const { size } = other.promise;
      const inside = isSmaller(size, kind.promise.size);
      const regions = new Set(
        (inside ? fields : fields.slice(0, 1)).map((field) =>
          this.setup.grid.regionOf(field, size),
        ),
      );
      for (const region of regions) {
        const standing = this.promisedIn(question, other, region);
        if (standing === undefined) open = true;
        else found.push(...standing);
      }
    }
    return open ? undefined : found;
  }

  /** Chooses the promised places of a region, one after the other. */
  private keepPromise(
    kind: PromisedKind,
    region: string,
    stronger: readonly Standing[],
    spots: readonly { field: string; spot: Known<Spot | null> }[],
  ): readonly Standing[] {
    const taken = new Set(stronger.map(({ field }) => field));
    const border = this.borderAround(
      kind,
      spots.flatMap(({ field, spot }) => (spot ? [field] : [])),
      region,
    );
    let candidates = spots.flatMap(({ field, spot }) => {
      if (!spot || taken.has(field)) return [];
      const one = {
        kind: kind.kind,
        field,
        spot,
        missingCm: this.missingAtBorder(border, field, spot),
        draw: this.drawAt(kind.kind, field),
      };
      return [this.keptFrom(one, stronger)];
    });
    const chosen: Standing[] = [];
    while (chosen.length < kind.promise.count) {
      const [first, ...others] = candidates.sort(byMissingThenDraw);
      if (first === undefined) break;
      const { draw: _, ...standing } = first;
      chosen.push(standing);
      candidates = others.map((one) => this.keptFrom(one, [standing]));
    }
    return chosen;
  }

  /** A candidate with what it misses to places that stand already. */
  private keptFrom<T extends Standing>(
    candidate: T,
    others: readonly Standing[],
  ): T {
    let { missingCm } = candidate;
    for (const other of others) {
      missingCm = Math.max(missingCm, this.missingBetween(candidate, other));
    }
    return { ...candidate, missingCm };
  }

  /**
   * The fields of other regions that some of these fields have to keep away
   * from. A promised place keeps half of its largest distance to them: two
   * regions that both keep half keep the whole without asking each other.
   */
  private borderAround(
    kind: PromisedKind,
    fields: readonly string[],
    region: string,
  ): RegionBorder {
    const { rules, grid } = this.setup;
    const halfM =
      Math.max(
        ...this.promisedKinds.map((other) =>
          rules.distanceM(kind.kind, other.kind),
        ),
      ) / 2;
    const outlines = new Map<string, readonly LatLng[]>();
    if (halfM === 0) return { halfM, outlines };
    const own = new Set(grid.fieldsOf(region));
    for (const field of fields) {
      for (const other of this.fieldsWithin(field, halfM)) {
        if (own.has(other) || outlines.has(other)) continue;
        outlines.set(other, grid.borderOf(other));
      }
    }
    return { halfM, outlines };
  }

  /** What a place misses of its half distance to the other regions. */
  private missingAtBorder(
    { halfM, outlines }: RegionBorder,
    field: string,
    spot: Spot,
  ): number {
    if (outlines.size === 0) return 0;
    const frame = flatFrameAt(this.setup.grid.middleOf(field));
    const ground = {
      corners: moved(spot.ground.corners, frame.toEnu(spot.position)),
      roundM: spot.ground.roundM,
    };
    let missing = 0;
    for (const other of this.fieldsWithin(field, halfM)) {
      const outline = outlines.get(other);
      if (outline === undefined) continue;
      const corners = outline.map((corner) => frame.toEnu(corner));
      const distance = groundDistance(ground, { corners, roundM: 0 });
      missing = Math.max(missing, shortfallCm(halfM, distance));
    }
    return missing;
  }

  // --- Chances ------------------------------------------------------------

  /** Whether a kind gets a field by chance. */
  private chanceAt(
    question: Question,
    kind: CheckedKind,
    field: string,
  ): Known<boolean> {
    return this.remembered(this.chances, question, kind, field, () =>
      allOf([
        () => this.isCandidate(question, kind, field),
        ...this.neighbours(kind.kind, kind.kind, field).map(
          (other) => () => not(this.isRival(question, kind, field, other)),
        ),
      ]),
    );
  }

  /** Whether the same kind goes first in a field that is too near. */
  private isRival(
    question: Question,
    kind: CheckedKind,
    field: string,
    other: string,
  ): Known<boolean> {
    if (!this.wants(kind.kind, other)) return false;
    if (!this.goesFirst(kind.kind, other, field)) return false;
    return allOf([
      () => this.isTooNear(question, kind.kind, field, kind.kind, other),
      () => this.isCandidate(question, kind, other),
    ]);
  }

  /**
   * Whether a kind could take a field: it wants it, fits in, finds it free and
   * keeps its distances to all promises and to the chances of stronger kinds.
   */
  private isCandidate(
    question: Question,
    kind: CheckedKind,
    field: string,
  ): Known<boolean> {
    if (!this.wants(kind.kind, field)) return false;
    return this.remembered(this.candidates, question, kind, field, () =>
      allOf([
        () => isSpot(this.spotAt(question, kind.kind, field)),
        () => this.isFree(question, kind, field),
        () => this.keepsDistances(question, kind, field),
      ]),
    );
  }

  private isFree(
    question: Question,
    kind: CheckedKind,
    field: string,
  ): Known<boolean> {
    return allOf([
      ...this.promisedKinds.map(
        (other) => () => isNone(this.promisedAt(question, other, field)),
      ),
      ...this.strongerThan(kind).map(
        (other) => () => not(this.chanceAt(question, other, field)),
      ),
    ]);
  }

  private keepsDistances(
    question: Question,
    kind: CheckedKind,
    field: string,
  ): Known<boolean> {
    const keepsFrom = (
      other: CheckedKind,
      standsIn: (near: string) => Known<boolean>,
      mayStandIn: (near: string) => boolean = () => true,
    ) =>
      this.neighbours(kind.kind, other.kind, field)
        .filter(mayStandIn)
        .map((near) => () => {
          const tooNear = allOf([
            () => this.isTooNear(question, kind.kind, field, other.kind, near),
            () => standsIn(near),
          ]);
          return not(tooNear);
        });
    return allOf([
      ...this.promisedKinds.flatMap((other) =>
        keepsFrom(other, (near) =>
          not(isNone(this.promisedAt(question, other, near))),
        ),
      ),
      ...this.strongerThan(kind).flatMap((other) =>
        keepsFrom(
          other,
          (near) => this.chanceAt(question, other, near),
          (near) => this.wants(other.kind, near),
        ),
      ),
    ]);
  }

  // --- What the answers above share ----------------------------------------

  /** Answers from what is held, and holds what comes out as final. */
  private remembered(
    held: Table<string, boolean>,
    question: Question,
    kind: CheckedKind,
    field: string,
    answer: () => Known<boolean>,
  ): Known<boolean> {
    const known = held.get(kind.kind, field);
    if (known !== undefined) return known;
    const open = question.openIn(held);
    if (open.get(kind.kind, field)) return undefined;
    const found = answer();
    if (found === undefined) open.set(kind.kind, field, true);
    else held.set(kind.kind, field, found);
    return found;
  }

  private spotAt(
    question: Question,
    kind: string,
    field: string,
  ): Known<Spot | null> {
    const spot = this.spots.get(field)?.get(kind);
    if (spot === undefined) question.fields.add(field);
    return spot;
  }

  private wants(kind: string, field: string): boolean {
    let wishes = this.wishes.get(field);
    if (wishes === undefined) {
      wishes = new Set(wantedKinds(this.setup, field).map((one) => one.kind));
      this.wishes.set(field, wishes);
    }
    return wishes.has(kind);
  }

  /** The lower draw goes first, of equal ones the lower field. */
  private goesFirst(kind: string, field: string, other: string): boolean {
    const draw = this.drawAt(kind, field);
    const against = this.drawAt(kind, other);
    return draw === against ? field < other : draw < against;
  }

  private drawAt(kind: string, field: string): number {
    return this.draws.getOr(kind, field, () => drawOf(this.setup, kind, field));
  }

  private strongerThan(kind: CheckedKind): readonly CheckedKind[] {
    const { kinds } = this.setup.rules;
    return kinds.slice(0, kinds.indexOf(kind));
  }

  /** The fields in which a place of `other` could be too near. */
  private neighbours(
    kind: string,
    other: string,
    field: string,
  ): readonly string[] {
    const metres = this.setup.rules.distanceM(kind, other);
    return metres === 0 ? [] : this.fieldsWithin(field, metres);
  }

  private fieldsWithin(field: string, metres: number): readonly string[] {
    return this.near.getOr(metres, field, () =>
      this.setup.grid.fieldsWithin(field, metres),
    );
  }

  private isTooNear(
    question: Question,
    kind: string,
    field: string,
    otherKind: string,
    otherField: string,
  ): Known<boolean> {
    const spot = this.spotAt(question, kind, field);
    const other = this.spotAt(question, otherKind, otherField);
    if (spot === null || other === null) return false;
    if (spot === undefined || other === undefined) return undefined;
    return (
      this.missingBetween(
        { kind, field, spot },
        { kind: otherKind, field: otherField, spot: other },
      ) > 0
    );
  }

  /** What two places miss of the distance their kinds keep, in centimetres. */
  private missingBetween(
    a: Pick<Standing, "kind" | "field" | "spot">,
    b: Pick<Standing, "kind" | "field" | "spot">,
  ): number {
    const metres = this.setup.rules.distanceM(a.kind, b.kind);
    if (metres === 0) return 0;
    // Always in the plane of the same one of the two, or each of them would
    // get its own number.
    const [first, second] = a.field < b.field ? [a, b] : [b, a];
    const frame = flatFrameAt(this.setup.grid.middleOf(first.field));
    const [from, to] = [first, second].map(({ spot }) => ({
      at: frame.toEnu(spot.position),
      ground: spot.ground,
    })) as [Located, Located];
    const middles = Math.hypot(from.at.x - to.at.x, from.at.y - to.at.y);
    if (middles - reachOf(from.ground) - reachOf(to.ground) >= metres) return 0;
    return shortfallCm(metres, groundDistance(put(from), put(to)));
  }
}

/**
 * The parts of a spot and nothing else that came with it. Answers hand them
 * out, so nobody may change them: a final answer would change with them.
 */
function ownCopyOf(spot: Spot): Spot {
  const { position, directionDeg, ground, ratingHundredths } = spot;
  return Object.freeze({
    position: Object.freeze({ lat: position.lat, lng: position.lng }),
    directionDeg,
    ground: Object.freeze({
      corners: Object.freeze(
        ground.corners.map(({ x, y }) => Object.freeze({ x, y })),
      ),
      roundM: ground.roundM,
    }),
    ratingHundredths,
  });
}

/** Whether a value that may come from a worker or a store is of a field. */
function isFieldWithSpots(value: unknown): value is FieldSpots {
  if (typeof value !== "object" || value === null) return false;
  const { field, spots } = value as Partial<FieldSpots>;
  return (
    typeof field === "string" &&
    field !== "" &&
    typeof spots === "object" &&
    spots !== null &&
    !Array.isArray(spots)
  );
}

/** Whether a value that may come from a worker or a store is a spot. */
function isWholeSpot(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const { position, ground, directionDeg, ratingHundredths } =
    value as Partial<Spot>;
  return (
    areNumbers(position?.lat, position?.lng, directionDeg, ratingHundredths) &&
    isWholeGround(ground)
  );
}

function isWholeGround(ground: Partial<Ground> | null | undefined): boolean {
  const corners: unknown = ground?.corners;
  const roundM = ground?.roundM ?? -1;
  if (!Array.isArray(corners) || corners.length === 0) return false;
  if (!Number.isFinite(roundM) || roundM < 0) return false;
  return corners.every((corner: Partial<PlanarPoint> | null) =>
    areNumbers(corner?.x, corner?.y),
  );
}

const areNumbers = (...values: readonly unknown[]): boolean =>
  values.every((value) => Number.isFinite(value));

interface Located {
  readonly at: { readonly x: number; readonly y: number };
  readonly ground: Ground;
}

const put = ({ at, ground }: Located): Ground => ({
  corners: moved(ground.corners, at),
  roundM: ground.roundM,
});

const reachOf = ({ corners, roundM }: Ground): number =>
  radiusOf(corners) + roundM;

/**
 * So little counts as nothing missing: a hundredth of a millimetre. The way
 * through latitude and longitude moves a distance by less than that, and one
 * that is kept exactly would otherwise miss a whole centimetre.
 */
const UNSEEN_CM = 0.001;

/** Whole centimetres, upwards: 0 is only said when nothing is missing. */
function shortfallCm(wanted: number, distance: number): number {
  return Math.max(0, Math.ceil((wanted - distance) * 100 - UNSEEN_CM));
}

function newQuestion(): Question {
  const open = new Map<Table<string, unknown>, Table<string, true>>();
  return {
    fields: new Set(),
    regions: new Set(),
    openIn(held) {
      const table = open.get(held) ?? new Table<string, true>();
      open.set(held, table);
      return table;
    },
  };
}

const undecided = ({ fields, regions }: Question): Undecided => ({
  state: "undecided",
  fields: [...fields].sort(),
  regions: [...regions].sort(),
});

function placed(
  kind: string,
  field: string,
  spot: Spot,
  promised: boolean,
  missingM: number,
): Placed {
  // Part by part: a spot has no say in what the answer calls its own.
  const { position, directionDeg, ground, ratingHundredths } = spot;
  return {
    state: "placed",
    field,
    kind,
    position,
    directionDeg,
    ground,
    ratingHundredths,
    promised,
    missingM,
  };
}

const placedByPromise = ({ kind, field, spot, missingCm }: Standing): Placed =>
  placed(kind, field, spot, true, missingCm / 100);

const isSmaller = (size: RegionSize, other: RegionSize): boolean =>
  REGION_WIDTH_KM[size] < REGION_WIDTH_KM[other];

function byMissingThenDraw(
  a: Standing & { readonly draw: number },
  b: Standing & { readonly draw: number },
): number {
  return (
    a.missingCm - b.missingCm ||
    a.draw - b.draw ||
    compareText(a.field, b.field)
  );
}

/**
 * Whether all of it is true. One thing that is false settles it, whatever else
 * is open; otherwise everything is asked, so that one answer names all that is
 * missing.
 */
function allOf(parts: readonly (() => Known<boolean>)[]): Known<boolean> {
  let open = false;
  for (const part of parts) {
    const answer = part();
    if (answer === false) return false;
    if (answer === undefined) open = true;
  }
  return open ? undefined : true;
}

const not = (answer: Known<boolean>): Known<boolean> =>
  answer === undefined ? undefined : !answer;

const isSpot = (spot: Known<Spot | null>): Known<boolean> =>
  spot === undefined ? undefined : spot !== null;

const isNone = (standing: Known<Standing | null>): Known<boolean> =>
  standing === undefined ? undefined : standing === null;
