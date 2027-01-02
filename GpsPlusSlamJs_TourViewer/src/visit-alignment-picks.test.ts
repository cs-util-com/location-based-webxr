/**
 * The authoring settle's per-moment alignments (owner decision D33).
 *
 * Why these tests matter: the settle used to compose every object of a
 * visit through the alignment at the visit's END, so a note placed early
 * and walked away from inherited all the SLAM drift after it (8.4 m at
 * 500 m, `visit-settle.left-behind.test.ts`). This tracker is what lets the
 * settle use the first mature alignment after each object instead; it must
 * freeze at exactly that alignment, re-open on a move, keep one sighting
 * per second of looking with its time, and fall back to the latest usable
 * alignment when nothing matures before the visit ends.
 */
import { describe, expect, it } from "vitest";
import { isDeepStrictEqual } from "node:util";

import fc from "fast-check";
import { MATURE_GPS_EXTENT_M } from "gps-plus-slam-app-framework/state/alignment-maturity";

import {
  SIGHTING_SPACING_MS,
  createVisitAlignmentTracker,
  picksHeldAt,
} from "./visit-alignment-picks.js";
import { stationKey } from "./station-key.js";
import type { CodeSighting } from "./visit-settle.js";

const ZERO = { lat: 47.5, lon: 8.7 };

/** A distinguishable alignment: translation x = `tag`. */
function matrix(tag: number): number[] {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, tag, 0, 0, 1];
}
const moment = (tag: number, gpsExtentM: number) => ({
  alignmentMatrix: matrix(tag),
  zero: ZERO,
  gpsExtentM,
});
const tagOf = (a: readonly number[] | null | undefined): number | null =>
  a?.[12] ?? null;

function sighting(levelId: string, x: number): CodeSighting {
  return {
    text: `https://example.invalid/?qr=${levelId}`,
    levelId,
    odomPose: { position: [x, 0, 0], rotation: [0, 0, 0, 1] },
  };
}

describe("createVisitAlignmentTracker (D33)", () => {
  it("fixes each object at the first mature alignment at or after its placement", () => {
    const t = createVisitAlignmentTracker();
    t.noteAlignment(moment(1, 5));
    t.notePlacement("early", 1_000);
    t.noteAlignment(moment(2, MATURE_GPS_EXTENT_M - 1));
    t.noteAlignment(moment(3, MATURE_GPS_EXTENT_M));
    t.notePlacement("late", 9_000);
    t.noteAlignment(moment(4, 300));
    t.noteAlignment(moment(5, 600));
    const picks = t.picks();
    expect(tagOf(picks.objects.get("early")?.alignment)).toBe(3);
    expect(picks.objects.get("early")?.atMs).toBe(1_000);
    // Placed after maturity: the alignment of its own moment.
    expect(tagOf(picks.objects.get("late")?.alignment)).toBe(3);
  });

  // Why this test matters: the fallback. A visit that ends before 40 m of
  // extent settles its objects through the end-of-visit alignment, which is
  // the latest one the open pick followed.
  it("follows the alignment to the latest usable one while none matures", () => {
    const t = createVisitAlignmentTracker();
    t.noteAlignment(moment(1, 2));
    t.notePlacement("pin", 0);
    t.noteMeasurement(10);
    t.noteAlignment(moment(2, 30));
    t.noteAlignment({ alignmentMatrix: null, zero: ZERO, gpsExtentM: 90 });
    const picks = t.picks();
    expect(tagOf(picks.objects.get("pin")?.alignment)).toBe(2);
    expect(tagOf(picks.measurement?.alignment)).toBe(2);
    expect(picks.measurement?.atMs).toBe(10);
  });

  it("re-opens an object on a move: a move is a new placement", () => {
    const t = createVisitAlignmentTracker();
    t.noteAlignment(moment(1, 100));
    t.notePlacement("pin", 0);
    t.noteAlignment(moment(2, 200));
    t.notePlacement("pin", 5_000);
    t.noteAlignment(moment(3, 300));
    expect(tagOf(t.picks().objects.get("pin")?.alignment)).toBe(2);
    expect(t.picks().objects.get("pin")?.atMs).toBe(5_000);
  });

  // Why: an undo puts the item back where it stood before the move, so it
  // must settle as if the move had never been: at the moment of its own
  // placement, through the first mature alignment after it - also when that
  // alignment came while the move stood. A snapshot put back would have
  // missed it.
  it("parks the entry a move replaces, advancing it, until the undo puts it back", () => {
    const t = createVisitAlignmentTracker();
    t.noteAlignment({ ...moment(1, 5), walkedM: 3 });
    t.notePlacement("pin", 0);
    const parked = t.noteMove("pin", 1_000);
    t.noteAlignment(moment(2, 45));
    t.noteAlignment(moment(3, 90));
    expect(t.picks().objects.get("pin")?.atMs).toBe(1_000);
    expect(t.picks().objects.size).toBe(1);
    parked.restore();
    t.noteAlignment(moment(4, 200));
    const pin = t.picks().objects.get("pin");
    expect(tagOf(pin?.alignment)).toBe(2);
    expect([pin?.atMs, pin?.walkedM]).toEqual([0, 3]);
  });

  it("puts back no entry for an item that had none before its move", () => {
    const t = createVisitAlignmentTracker();
    t.noteAlignment(moment(1, 5));
    const parked = t.noteMove("hosted", 1_000);
    expect(t.picks().objects.has("hosted")).toBe(true);
    parked.restore();
    expect(t.picks().objects.has("hosted")).toBe(false);
  });

  // Why: the first move's undo is gone once a second move was made, and
  // letting it go must not take the second one's parked entry along.
  it("drops a parked entry whose undo is gone, and only that one", () => {
    const t = createVisitAlignmentTracker();
    t.noteAlignment(moment(1, 100));
    t.notePlacement("pin", 0);
    const first = t.noteMove("pin", 1_000);
    const second = t.noteMove("pin", 2_000);
    first.forget();
    first.restore();
    expect(t.picks().objects.get("pin")?.atMs).toBe(2_000);
    second.restore();
    expect(t.picks().objects.get("pin")?.atMs).toBe(1_000);
    // Another visit: an entry of the last one is nothing to put back.
    const last = t.noteMove("pin", 3_000);
    t.reset();
    last.restore();
    expect(t.picks().objects.size).toBe(0);
  });

  // Why: a station is anchored where its first item was placed. When the
  // item is moved its own entry opens again, and the station's must not.
  it("gives a station its first item's moment, which the item's move leaves alone", () => {
    const t = createVisitAlignmentTracker();
    t.noteAlignment({ ...moment(1, 5), walkedM: 3 });
    t.notePlacement("pin", 0);
    t.noteStation("st", "pin");
    t.noteAlignment(moment(2, 20));
    expect(t.picks().objects.get(stationKey("st"))).toEqual(
      t.picks().objects.get("pin"),
    );
    t.noteAlignment(moment(3, 60));
    t.notePlacement("pin", 5_000);
    t.noteAlignment(moment(4, 300));
    const station = t.picks().objects.get(stationKey("st"));
    expect(tagOf(station?.alignment)).toBe(3);
    expect(station?.atMs).toBe(0);
    expect(station?.walkedM).toBe(3);
    // An item without an entry gives none: the settle then reads the item.
    t.noteStation("other", "nobody");
    expect(t.picks().objects.has(stationKey("other"))).toBe(false);
  });

  it("keeps no alignment for a placement before any usable one, until one comes", () => {
    const t = createVisitAlignmentTracker();
    t.notePlacement("pin", 0);
    expect(t.picks().objects.get("pin")?.alignment).toBeNull();
    t.noteAlignment(moment(7, 3));
    expect(tagOf(t.picks().objects.get("pin")?.alignment)).toBe(7);
  });

  // Why this test matters: a stable code is re-evaluated many times a
  // second; the settle needs the sighting nearest each note, which a
  // second's resolution gives without one entry per frame.
  it("keeps one sighting per second of looking, each with its own time and pick", () => {
    const t = createVisitAlignmentTracker();
    t.noteAlignment(moment(1, 100));
    for (let ms = 0; ms < 2_500; ms += 100)
      t.noteSighting(sighting("a", ms), ms);
    const kept = t.picks().sightings;
    expect(kept.map((s) => s.atMs)).toEqual([900, 1_900, 2_400]);
    // The newest of each run, frozen at the alignment of its moment.
    expect(kept.map((s) => s.sighting.odomPose.position[0])).toEqual([
      900, 1_900, 2_400,
    ]);
    expect(kept.every((s) => tagOf(s.alignment) === 1)).toBe(true);
    expect(SIGHTING_SPACING_MS).toBe(1_000);
  });

  // Why this test matters: the settle picks the sighting nearest a note in
  // WALKED distance (R3 of D33), so an entry must not claim a distance its
  // merged sightings did not have. A run that spans a step of the walk (a
  // GPS fix moved the walked distance) starts a new entry; within one step
  // the newest still replaces the rest. Found by the Tour Viewer e2e, whose
  // compressed time put a measurement and a sighting 51 m of walk later
  // into one run, so a pin next to the measurement lost its correction.
  it("starts a new sighting entry when the author walked during the run", () => {
    const t = createVisitAlignmentTracker();
    t.noteAlignment({ ...moment(1, 100), walkedM: 36 });
    t.noteSighting(sighting("a", 0), 0);
    t.noteSighting(sighting("a", 1), 100);
    t.noteAlignment({ ...moment(2, 100), walkedM: 87 });
    t.noteSighting(sighting("a", 2), 200);
    const kept = t.picks().sightings;
    expect(kept.map((s) => s.walkedM)).toEqual([36, 87]);
    expect(kept.map((s) => s.sighting.odomPose.position[0])).toEqual([1, 2]);
  });

  // Why this test matters: a code re-minted through a pick must record the
  // quality block (fix count, GPS accuracy) of THAT alignment, so the info
  // has to travel with the pick it belongs to.
  it("hands each pick the mint info of its own alignment", () => {
    const t = createVisitAlignmentTracker();
    const info = (n: number) => ({
      hasMatrix: true,
      sampleCount: n,
      gpsAccuracyM: 4,
    });
    t.noteAlignment({
      ...moment(1, MATURE_GPS_EXTENT_M),
      alignmentInfo: info(12),
    });
    t.noteMeasurement(0);
    t.noteAlignment({ ...moment(2, 300), alignmentInfo: info(90) });
    expect(t.picks().measurement?.alignmentInfo).toEqual(info(12));
    t.noteMeasurement(5);
    expect(t.picks().measurement?.alignmentInfo).toEqual(info(90));
  });

  // Why this test matters: D31 marks a code composed through an alignment
  // under 10 m of GPS extent as heading-uncertain, and since R7 of D33 the
  // settle's re-mint carries that marker, so the extent of the alignment a
  // pick froze at has to travel with it, like its mint info.
  it("hands each pick the GPS extent of its own alignment", () => {
    const t = createVisitAlignmentTracker();
    t.noteAlignment(moment(1, 6));
    t.noteMeasurement(0);
    expect(t.picks().measurement?.gpsExtentM).toBe(6);
    t.noteAlignment(moment(2, MATURE_GPS_EXTENT_M));
    t.noteAlignment(moment(3, 300));
    expect(t.picks().measurement?.gpsExtentM).toBe(MATURE_GPS_EXTENT_M);
  });

  // Why this test matters: the settle decides by WALKED distance which code
  // event a note shares its alignment with (review R1 of D33) and which
  // sighting corrects it (R3). Each event keeps the walked distance of its
  // own moment - not of the alignment its pick later freezes at - and an
  // event whose caller never told the distance keeps none.
  it("stamps each event with the walked distance at its own moment", () => {
    const t = createVisitAlignmentTracker();
    t.noteAlignment({ ...moment(1, 5), walkedM: 12 });
    t.noteMeasurement(0);
    t.notePlacement("pin", 10);
    t.noteSighting(sighting("a", 0), 20);
    t.noteAlignment({ ...moment(2, 300), walkedM: 70 });
    t.noteSighting(sighting("a", 1), 500);
    t.noteSighting(sighting("a", 2), 5_000);
    const picks = t.picks();
    expect(picks.measurement?.walkedM).toBe(12);
    expect(picks.objects.get("pin")?.walkedM).toBe(12);
    // Each sighting keeps the distance of its own moment: the one at 500 ms
    // is a new entry because the author walked since the first.
    expect(picks.sightings.map((s) => s.walkedM)).toEqual([12, 70, 70]);
    const bare = createVisitAlignmentTracker();
    bare.noteAlignment(moment(1, 5));
    bare.notePlacement("pin", 0);
    expect(bare.picks().objects.get("pin")?.walkedM).toBeUndefined();
  });

  it("never merges sightings of two different codes", () => {
    const t = createVisitAlignmentTracker();
    t.noteAlignment(moment(1, 100));
    t.noteSighting(sighting("a", 0), 0);
    t.noteSighting(sighting("b", 1), 100);
    expect(t.picks().sightings.map((s) => s.sighting.levelId)).toEqual([
      "a",
      "b",
    ]);
  });

  // Why this test matters (code book plan M4 milestone review #6; §8 #14's
  // run-merge PER CODE): with two codes in view at once, each detection
  // alternates between them. Merged only with the very last entry, every
  // detection became an entry - 8 a second for a whole visit, each advanced
  // on every alignment and scanned for every note. Each code's run merges
  // with that code's own latest entry.
  it("keeps one sighting per second per code while two codes are seen in turn", () => {
    const t = createVisitAlignmentTracker();
    t.noteAlignment(moment(1, 100));
    for (let ms = 0; ms < 2_000; ms += 100) {
      t.noteSighting(sighting(ms % 200 === 0 ? "a" : "b", ms), ms);
    }
    const kept = t.picks().sightings;
    expect(kept).toHaveLength(4);
    expect(kept.map((s) => s.sighting.levelId).sort()).toEqual([
      "a",
      "a",
      "b",
      "b",
    ]);
    // Still in time order, each the newest of its run.
    expect(kept.map((s) => s.atMs)).toEqual([800, 900, 1_800, 1_900]);
  });

  // Why this test matters (M5a milestone review #1; the 2026-10-08 field
  // test, owner decision D-F2): a code whose printed size is adopted was
  // solved at the wrong size until then, so its measurement pick goes and
  // its sightings are marked as of another size - kept, because they still
  // place the visit's objects. Only ITS events: the other code keeps its
  // own, unmarked.
  it("marks one code's sightings as of another size and forgets its measurement pick, and nothing else", () => {
    const t = createVisitAlignmentTracker();
    t.noteAlignment(moment(1, 100));
    t.noteMeasurement(0, "a");
    t.noteMeasurement(10, "b");
    t.noteSighting(sighting("a", 0), 0);
    t.noteSighting(sighting("b", 1), 2_000);
    t.noteSighting(sighting("a", 2), 4_000);
    t.forgetCode("a");
    const picks = t.picks();
    expect(
      picks.sightings.map((s) => [s.sighting.levelId, s.otherSize === true]),
    ).toEqual([
      ["a", true],
      ["b", false],
      ["a", true],
    ]);
    expect([...(picks.measurements?.keys() ?? [])]).toEqual(["b"]);
    // A sighting after the adoption is of the new size.
    t.noteSighting(sighting("a", 3), 6_000);
    expect(t.picks().sightings.at(-1)?.otherSize).toBeUndefined();
  });

  it("forgets everything on reset (a new visit)", () => {
    const t = createVisitAlignmentTracker();
    t.noteAlignment(moment(1, 100));
    t.notePlacement("pin", 0);
    t.noteMeasurement(0);
    t.noteSighting(sighting("a", 0), 0);
    t.reset();
    t.notePlacement("next", 1);
    const picks = t.picks();
    expect([...picks.objects.keys()]).toEqual(["next"]);
    expect(picks.objects.get("next")?.alignment).toBeNull();
    expect(picks.measurement).toBeNull();
    expect(picks.sightings).toEqual([]);
  });

  // Why this test matters: the settle reads the picks after the store has
  // moved on; a pick must not change when a caller mutates what it read.
  it("hands out copies", () => {
    const t = createVisitAlignmentTracker();
    t.noteAlignment(moment(1, 100));
    t.notePlacement("pin", 0);
    const first = t.picks().objects.get("pin")!.alignment as number[];
    first[12] = 99;
    expect(tagOf(t.picks().objects.get("pin")?.alignment)).toBe(1);
  });
});

describe("one measurement pick per code (code book plan M4c-2)", () => {
  // Why this test matters: a visit that measures two codes kept ONE
  // measurement pick, so the first code's was replaced by the second's and
  // its re-mint went through the wrong moment's alignment. Each code keeps
  // its own; `measurement` stays the latest, for the one-code settle.
  it("keeps each code's measurement at its own moment, and the latest as `measurement`", () => {
    const t = createVisitAlignmentTracker();
    t.noteAlignment(moment(1, MATURE_GPS_EXTENT_M));
    t.noteMeasurement(1_000, "a");
    t.noteAlignment(moment(2, MATURE_GPS_EXTENT_M + 10));
    t.noteMeasurement(5_000, "b");
    const picks = t.picks();
    expect(tagOf(picks.measurements?.get("a")?.alignment)).toBe(1);
    expect(tagOf(picks.measurements?.get("b")?.alignment)).toBe(2);
    expect(picks.measurement?.atMs).toBe(5_000);
    t.reset();
    expect(t.picks().measurements?.size).toBe(0);
  });
});

describe("createVisitAlignmentTracker (property)", () => {
  // Why this test matters: whatever order alignments and placements come
  // in, each object's pick is the definition - the first mature alignment
  // at or after its LAST placement, else the latest one since it.
  it("equals the search over the alignment history for every object", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.oneof(
            fc.record({
              kind: fc.constant("alignment" as const),
              extent: fc.double({ min: 0, max: 200, noNaN: true }),
            }),
            fc.record({
              kind: fc.constant("place" as const),
              id: fc.constantFrom("a", "b", "c"),
            }),
          ),
          { maxLength: 40 },
        ),
        (events) => {
          const t = createVisitAlignmentTracker();
          const history: { tag: number; extent: number }[] = [];
          const placedAt = new Map<string, number>();
          events.forEach((e, i) => {
            if (e.kind === "alignment") {
              history.push({ tag: i, extent: e.extent });
              t.noteAlignment(moment(i, e.extent));
            } else {
              placedAt.set(e.id, history.length);
              t.notePlacement(e.id, i);
            }
          });
          const picks = t.picks();
          for (const [id, from] of placedAt) {
            // The alignment current at the placement, then every later one.
            const seen = history.slice(Math.max(0, from - 1));
            const relevant = from === 0 ? history : seen;
            const mature = relevant.find(
              (h) => h.extent >= MATURE_GPS_EXTENT_M,
            );
            const expected = mature?.tag ?? relevant.at(-1)?.tag ?? null;
            expect(tagOf(picks.objects.get(id)?.alignment)).toBe(expected);
          }
        },
      ),
    );
  });
});

describe("picksHeldAt", () => {
  // Why these tests matter: a zip already holds what was settled through the
  // earlier picks. A later alignment reaching any of them, or anything that
  // came after, would put codes and items out of step with that zip.
  it("keeps every earlier pick and sends later events through the given end", () => {
    const t = createVisitAlignmentTracker();
    t.noteAlignment(moment(1, 5));
    t.notePlacement("early", 1_000);
    t.notePlacement("moved", 1_100);
    t.noteMeasurement(1_200, "a");
    t.noteSighting(sighting("a", 0), 2_000);
    const then = t.picks();
    t.noteAlignment({ ...moment(2, 90), walkedM: 7 });
    t.noteMove("moved", 9_000);
    t.notePlacement("late", 9_100);
    t.noteMeasurement(9_200, "b");
    t.noteSighting(sighting("a", 1), 9_300);
    const held = picksHeldAt(then, t.picks(), { alignment: matrix(3) });

    const tags = (map: ReadonlyMap<string, { alignment: unknown }>) =>
      Object.fromEntries(
        [...map].map(([id, p]) => [id, tagOf(p.alignment as number[])]),
      );
    expect(tags(held.objects)).toEqual({ early: 1, moved: 3, late: 3 });
    expect(tags(held.measurements!)).toEqual({ a: 1, b: 3 });
    expect(tagOf(held.measurement?.alignment)).toBe(3);
    expect(held.sightings.map((s) => tagOf(s.alignment))).toEqual([1, 3]);
    // Which code event is nearest is still read from the walk.
    expect(held.objects.get("late")?.walkedM).toBe(7);
  });

  // Why this test matters: after a tracking reset the zip's alignment says
  // nothing about where a later event was, and a code event from before it is
  // no neighbour of a later item, however little was walked between them.
  it("leaves the events of another odometry frame their own pick", () => {
    const t = createVisitAlignmentTracker();
    t.noteAlignment({ ...moment(1, 5), walkedM: 3, odometryFrame: 0 });
    t.notePlacement("early", 1_000);
    t.noteMeasurement(1_200, "a");
    const then = t.picks();
    t.notePlacement("between", 1_500);
    t.noteAlignment({ ...moment(2, 90), walkedM: 4, odometryFrame: 1 });
    t.notePlacement("late", 9_000);
    const held = picksHeldAt(then, t.picks(), { alignment: matrix(3) });
    const { objects, measurement } = held;
    expect(tagOf(objects.get("early")?.alignment)).toBe(1);
    expect(tagOf(objects.get("between")?.alignment)).toBe(3);
    expect(tagOf(objects.get("late")?.alignment)).toBe(2);
    expect(
      ["early", "between", "late"].map((id) => objects.get(id)?.odometryFrame),
    ).toEqual([0, 0, 1]);
    expect(measurement?.odometryFrame).toBe(0);
    expect(held.odometryFrame).toBe(1);
  });

  // Why this test matters: the alignment of a new odometry frame is no
  // better-known version of the old one's, so it must not carry on what was
  // measured before the origin moved, however young that pick still is.
  it("stops moving a pick once its odometry frame is over", () => {
    const t = createVisitAlignmentTracker();
    t.noteAlignment({ ...moment(1, 5), odometryFrame: 0 });
    t.notePlacement("early", 1_000);
    t.noteAlignment({ ...moment(2, 10), odometryFrame: 0 });
    t.noteAlignment({ ...moment(3, 15), odometryFrame: 1 });
    t.notePlacement("late", 2_000);
    t.noteAlignment({ ...moment(4, 20), odometryFrame: 1 });
    const { objects } = t.picks();
    expect(tagOf(objects.get("early")?.alignment)).toBe(2);
    expect(tagOf(objects.get("late")?.alignment)).toBe(4);
  });

  it("changes nothing when nothing came since", () => {
    const t = createVisitAlignmentTracker();
    t.noteAlignment(moment(1, 5));
    t.notePlacement("pin", 1_000);
    t.noteMeasurement(1_200, "a");
    t.noteSighting(sighting("a", 0), 2_000);
    const then = t.picks();
    expect(picksHeldAt(then, t.picks(), { alignment: matrix(3) })).toEqual(
      then,
    );
  });

  // Why this test matters: a second failed Finish holds picks that are held
  // already. Whatever came in whatever order, what the zip had keeps its
  // alignment, everything later goes through the end, and holding the result
  // again changes nothing.
  it("splits any visit at the zip, and holding twice is holding once (property)", () => {
    const event = fc.record({
      kind: fc.constantFrom("align", "place", "move", "measure", "sight"),
      id: fc.constantFrom("a", "b", "c"),
      extent: fc.double({ min: 0, max: 100, noNaN: true }),
      stepMs: fc.integer({ min: 1, max: 2_000 }),
    });
    const events = fc.array(event, { maxLength: 25 });
    fc.assert(
      fc.property(events, events, (before, after) => {
        const t = createVisitAlignmentTracker();
        let tag = 0;
        let atMs = 0;
        const play = (some: typeof before) => {
          for (const { kind, id, extent, stepMs } of some) {
            atMs += stepMs;
            if (kind === "align") t.noteAlignment(moment((tag += 1), extent));
            if (kind === "place") t.notePlacement(id, atMs);
            if (kind === "move") t.noteMove(id, atMs);
            if (kind === "measure") t.noteMeasurement(atMs, id);
            if (kind === "sight") t.noteSighting(sighting(id, atMs), atMs);
          }
        };
        play(before);
        const then = t.picks();
        const zipMs = atMs;
        play(after);
        const now = t.picks();
        const end = { alignment: matrix(-1), gpsExtentM: 77 };
        const held = picksHeldAt(then, now, end);

        const all = (picks: typeof now) => [
          ...picks.objects.values(),
          ...(picks.measurements?.values() ?? []),
          ...picks.sightings,
          ...(picks.measurement ? [picks.measurement] : []),
        ];
        const earlier = all(then);
        expect(all(held).map((p) => p.atMs)).toEqual(
          all(now).map((p) => p.atMs),
        );
        // Without an alignment its quality is read nowhere.
        const read = (picks: ReturnType<typeof all>) =>
          picks.map((p) =>
            p.alignment === null ? { atMs: p.atMs, alignment: null } : p,
          );
        const later = all(held).filter((p) => p.atMs > zipMs);
        expect(later).toEqual(later.map((p) => ({ ...p, ...end })));
        const kept = all(held).filter((p) => p.atMs <= zipMs);
        const without = kept.filter(
          (p) => !read(earlier).some((e) => isDeepStrictEqual(e, read([p])[0])),
        );
        expect(without).toEqual([]);
        expect(picksHeldAt(then, held, end)).toEqual(held);
      }),
    );
  });
});
