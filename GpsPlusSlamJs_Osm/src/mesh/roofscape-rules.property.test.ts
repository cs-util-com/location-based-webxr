import fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { EnuPoint } from "./enu.js";
import {
  ROOFSCAPE_DEFAULTS,
  inventedEaveHeightM,
  neighbourhoodPriors,
  offsetRing,
  townRoofsReadFlat,
  type NeighbourhoodPrior,
  type PriorEntry,
} from "./roofscape-rules.js";

/**
 * Properties of the invented roofscape's rules that no list of cases pins.
 *
 * WHY THIS FILE MATTERS. The prior decides, for every untagged building in a
 * window, whether it gets a roof. It must not depend on the order the data
 * arrives in (Overpass reorders freely, and a reload would then look
 * different), and the grid that makes it fast must find exactly the
 * neighbours a plain scan of every pair finds.
 */

const P = ROOFSCAPE_DEFAULTS;

const entryArb = fc.record({
  x: fc.double({ min: -900, max: 900, noNaN: true }),
  y: fc.double({ min: -900, max: 900, noNaN: true }),
  roof: fc.constantFrom(undefined, "flat", "gabled", "hipped"),
  height: fc.constantFrom(undefined, "4", "13", "25"),
});

/**
 * Houses packed into a few prior radii, so neighbourhoods overlap. Integers:
 * `fc.double` favours zero and the bounds, which never sit near the radius.
 */
const denseArb = fc.record({
  x: fc.integer({ min: -500, max: 500 }),
  y: fc.integer({ min: -150, max: 150 }),
  roof: fc.constantFrom(undefined, "flat", "gabled"),
  height: fc.constantFrom(undefined, "4", "13", "25"),
});

const toEntries = (
  rows: readonly {
    x: number;
    y: number;
    roof: string | undefined;
    height: string | undefined;
  }[],
): PriorEntry[] =>
  rows.map((row, i) => ({
    key: `way/${i}`,
    at: { x: row.x, y: row.y },
    tags: {
      building: "yes",
      ...(row.roof === undefined ? {} : { "roof:shape": row.roof }),
      ...(row.height === undefined ? {} : { height: row.height }),
    },
  }));

/**
 * The definition the grid must reproduce: every pair, no grid. The radius
 * reaches a micrometre past `priorRadiusM`, as the sidecar states.
 */
function bruteForceFlat(entries: readonly PriorEntry[], self: PriorEntry) {
  let roofs = 0;
  let flat = 0;
  for (const other of entries) {
    const d = Math.hypot(other.at.x - self.at.x, other.at.y - self.at.y);
    // 1e-6 matches `PRIOR_EDGE_SLACK_M`, which stays unexported: `./mesh/*`
    // is public package API.
    if (d > P.priorRadiusM + 1e-6) continue;
    const roof = other.tags["roof:shape"];
    if (roof === undefined) continue;
    roofs += 1;
    if (roof === "flat") flat += 1;
  }
  return { roofs, flat };
}

/** Outlines and parts under few enough keys that some keys repeat. */
const cityArb = fc.array(
  fc.record({
    key: fc.integer({ min: 0, max: 25 }),
    part: fc.boolean(),
    owner: fc.option(fc.integer({ min: 0, max: 25 }), { nil: undefined }),
    x: fc.integer({ min: -250, max: 250 }),
    y: fc.integer({ min: -250, max: 250 }),
    roof: fc.constantFrom(undefined, "flat", "gabled"),
    height: fc.constantFrom(undefined, "4", "13", "25"),
  }),
  { minLength: 1, maxLength: 60 },
);

const isPart = (e: PriorEntry) => e.tags["building:part"] !== undefined;

/** The outline a part votes through; undefined when the entry speaks itself. */
function votesThrough(
  entry: PriorEntry,
  last: ReadonlyMap<string, PriorEntry>,
): PriorEntry | undefined {
  if (!isPart(entry) || entry.outlineKey === undefined) return undefined;
  const outline = last.get(entry.outlineKey);
  return outline === undefined || isPart(outline) ? undefined : outline;
}

/** The roof each entry speaks for: its own, or its parts' majority. */
function spokenRoofs(entries: readonly PriorEntry[]): Map<PriorEntry, string> {
  const last = new Map(entries.map((e) => [e.key, e]));
  const votes = new Map<PriorEntry, { flat: number; other: number }>();
  const roofs = new Map<PriorEntry, string>();
  for (const entry of entries) {
    const roof = entry.tags["roof:shape"];
    if (roof === undefined) continue;
    const outline = votesThrough(entry, last);
    if (outline === undefined) {
      roofs.set(entry, roof);
      continue;
    }
    const count = votes.get(outline) ?? { flat: 0, other: 0 };
    count[roof === "flat" ? "flat" : "other"] += 1;
    votes.set(outline, count);
  }
  for (const [outline, { flat, other }] of votes) {
    if (roofs.has(outline)) continue;
    roofs.set(outline, flat >= other ? "flat" : "pitched");
  }
  return roofs;
}

/** The prior from the roofs, the outlines and the heights in reach. */
function verdictOf(
  shapes: readonly string[],
  outlineCount: number,
  heights: readonly number[],
): Pick<NeighbourhoodPrior, "pitched" | "why"> {
  if (shapes.length >= P.priorMinEvidence) {
    const flat = shapes.filter((s) => s === "flat").length;
    return flat / shapes.length < P.flatShareMin
      ? { pitched: true, why: "pitched roofs nearby" }
      : { pitched: false, why: "flat roofs nearby" };
  }
  const tall = heights.filter((h) => h >= P.tallM).length;
  return outlineCount >= P.priorMinEvidence &&
    tall / outlineCount >= P.tallShareMin
    ? { pitched: false, why: "tall neighbourhood" }
    : { pitched: true, why: "no evidence" };
}

/**
 * The whole rule counted up front for every entry, without a grid: a part
 * votes through its outline unless the outline has a roof tag of its own, and
 * the last entry of a key is the one its prior belongs to.
 */
function priorsUpFront(
  entries: readonly PriorEntry[],
): Map<string, NeighbourhoodPrior> {
  const roofs = spokenRoofs(entries);
  const priors = new Map<string, NeighbourhoodPrior>();
  for (const self of entries) {
    const near = entries.filter(
      (o) =>
        Math.hypot(o.at.x - self.at.x, o.at.y - self.at.y) <=
        P.priorRadiusM + 1e-6,
    );
    const shapes = near.flatMap((o) => roofs.get(o) ?? []);
    const outlines = near.filter((o) => !isPart(o));
    const heights = outlines
      .flatMap((o) => (o.tags["height"] ? [Number(o.tags["height"])] : []))
      .sort((x, y) => x - y);
    const verdict = verdictOf(shapes, outlines.length, heights);
    priors.set(self.key, { ...verdict, heights });
  }
  return priors;
}

describe("neighbourhoodPriors, as properties", () => {
  // Why this matters: a prior counted only when asked must not depend on
  // which other priors were asked, in what order, or on a key that the data
  // holds twice (a feature that two downloads both delivered).
  it("answers what counting everything up front answers, in any order asked", () => {
    fc.assert(
      fc.property(
        cityArb,
        fc.array(fc.nat(25), { maxLength: 40 }),
        (rows, asked) => {
          const entries: PriorEntry[] = rows.map((row) => ({
            key: `way/${row.key}`,
            at: { x: row.x, y: row.y },
            tags: {
              ...(row.part ? { "building:part": "yes" } : { building: "yes" }),
              ...(row.roof === undefined ? {} : { "roof:shape": row.roof }),
              ...(row.height === undefined ? {} : { height: row.height }),
            },
            ...(row.owner === undefined
              ? {}
              : { outlineKey: `way/${row.owner}` }),
          }));
          const expected = priorsUpFront(entries);
          const priors = neighbourhoodPriors(entries, P);
          for (const n of [...asked, ...rows.map((row) => row.key)]) {
            const key = `way/${n}`;
            expect(priors.get(key)).toEqual(expected.get(key));
          }
        },
      ),
    );
  });

  it("does not depend on the order of its input", () => {
    fc.assert(
      fc.property(
        fc.array(entryArb, { minLength: 1, maxLength: 40 }),
        fc.integer({ min: 0, max: 1000 }),
        (rows, seed) => {
          const entries = toEntries(rows);
          const shuffled = [...entries].sort(
            (a, b) =>
              ((a.key.length * 31 + seed) % 7) -
                ((b.key.length * 31 + seed) % 7) || b.key.localeCompare(a.key),
          );
          const one = neighbourhoodPriors(entries, P);
          const two = neighbourhoodPriors(shuffled, P);
          for (const entry of entries) {
            expect(two.get(entry.key)).toEqual(one.get(entry.key));
          }
        },
      ),
    );
  });

  it("finds the roof votes a scan of every pair finds", () => {
    fc.assert(
      fc.property(
        fc.array(entryArb, { minLength: 1, maxLength: 40 }),
        (rows) => {
          const entries = toEntries(rows);
          const priors = neighbourhoodPriors(entries, P);
          for (const self of entries) {
            const { roofs, flat } = bruteForceFlat(entries, self);
            const prior = priors.get(self.key);
            // With enough votes the verdict is the vote; without, no verdict
            // may claim to come from the votes.
            const enough = roofs >= P.priorMinEvidence;
            const expected = enough ? flat / roofs < P.flatShareMin : undefined;
            const actual = enough ? prior?.pitched : undefined;
            expect(actual).toBe(expected);
            const claimsVotes = /roofs nearby/.test(prior?.why ?? "");
            expect(claimsVotes && !enough).toBe(false);
          }
        },
      ),
    );
  });

  // Why this matters: the invented-roof planner measures in frame
  // metres, which are longer or shorter than true ones away from the frame's
  // latitude. `xScale` and `yScale` are what keeps the neighbourhood a ground distance, so
  // the prior (and the roof it decides) does not move with the frame.
  it("finds the same neighbours when both axes are stretched and the scales undo it", () => {
    fc.assert(
      fc.property(
        // Dense enough that most houses have votes near the radius.
        fc.array(denseArb, { minLength: 1, maxLength: 60 }),
        fc.double({ min: 0.6, max: 1.6, noNaN: true }),
        fc.double({ min: 0.6, max: 1.6, noNaN: true }),
        (rows, stretch, north) => {
          const entries = toEntries(rows);
          const stretched = entries.map((e) => ({
            ...e,
            at: { x: e.at.x * stretch, y: e.at.y * north },
            xScale: 1 / stretch,
            yScale: 1 / north,
          }));
          const one = neighbourhoodPriors(entries, P);
          const two = neighbourhoodPriors(stretched, P);
          for (const entry of entries) {
            expect(two.get(entry.key)).toEqual(one.get(entry.key));
          }
        },
      ),
    );
  });
});

describe("offsetRing and the invented heights, as properties", () => {
  it("leaves a convex ring where it is when nothing moves", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 3, max: 12 }),
        fc.double({ min: 2, max: 40, noNaN: true }),
        (corners, radius) => {
          const ring: EnuPoint[] = Array.from({ length: corners }, (_, i) => ({
            x: radius * Math.cos((2 * Math.PI * i) / corners),
            y: radius * Math.sin((2 * Math.PI * i) / corners),
          }));
          const out = offsetRing(
            ring,
            ring.map(() => 0),
          );
          expect(out).toBeDefined();
          out?.forEach((p, i) => {
            expect(p.x).toBeCloseTo(ring[i]?.x ?? NaN, 9);
            expect(p.y).toBeCloseTo(ring[i]?.y ?? NaN, 9);
          });
        },
      ),
    );
  });

  it("keeps every untagged eave inside its class's band", () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 12 }),
        fc.double({ min: 1, max: 5000, noNaN: true }),
        (key, area) => {
          const eave = inventedEaveHeightM({ building: "yes" }, area, key);
          expect(eave).toBeGreaterThanOrEqual(2.5);
          expect(eave).toBeLessThanOrEqual(10.5);
        },
      ),
    );
  });
});

/**
 * WHY THIS BLOCK MATTERS: one answer colours every roof of a town, so an
 * answer that changed with the order of the data would turn a whole town from
 * red to grey on a reload.
 */
describe("townRoofsReadFlat (properties)", () => {
  // Twelve to thirty houses: both sides of the evidence floor of ten votes.
  const townArb = fc.array(entryArb, { minLength: 12, maxLength: 30 });

  it("does not depend on the order of the entries", () => {
    fc.assert(
      fc.property(
        townArb.chain((rows) => {
          const entries = toEntries(rows);
          return fc.tuple(
            fc.constant(entries),
            fc.shuffledSubarray(entries, {
              minLength: entries.length,
              maxLength: entries.length,
            }),
          );
        }),
        ([entries, shuffled]) => {
          expect(townRoofsReadFlat(shuffled)).toBe(townRoofsReadFlat(entries));
        },
      ),
      { numRuns: 500 },
    );
  });

  it("gives a skillion roof the say of an untagged one", () => {
    fc.assert(
      fc.property(townArb, fc.integer({ min: 1, max: 20 }), (rows, n) => {
        const entries = toEntries(rows);
        const more = (roof: object): PriorEntry[] =>
          Array.from({ length: n }, (_, i) => ({
            key: `relation/${i}`,
            at: { x: i, y: i },
            tags: { building: "yes", ...roof },
          }));
        expect(
          townRoofsReadFlat([
            ...entries,
            ...more({ "roof:shape": "skillion" }),
          ]),
        ).toBe(townRoofsReadFlat([...entries, ...more({})]));
      }),
      { numRuns: 500 },
    );
  });
});
