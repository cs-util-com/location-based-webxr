/**
 * The alignments a running authoring visit's objects settle through (owner
 * decision D33, authoring plan 2026-09-28-0953 §6): for every object placed
 * or moved in the visit, for the code measured in it, and for each stable
 * sighting of the code in hand, the FIRST MATURE alignment at or after that
 * moment (`gps-plus-slam-app-framework/state/alignment-maturity`, 40 m of
 * session GPS extent) - or, while none has matured, the latest usable one,
 * which at the visit's end IS the end-of-visit fallback.
 *
 * WHY. The settle used to compose everything through the visit's alignment
 * at its END, so a note placed early and walked away from inherited all the
 * SLAM drift after it (8.4 m at 500 m and 1 % / 1 deg per 100 m,
 * `visit-settle.left-behind.test.ts`). The store keeps only the current
 * alignment, so the picks are folded here while it evolves; nothing is
 * dispatched or persisted (a replay re-solves the same alignments).
 *
 * The rule itself is the framework's (the QR mint, the GPS anchor's
 * `'mature-alignment'` start-up and this settle fold the same pick); this
 * module only keys it by object, measurement and sighting, and keeps the
 * events' times and walked distances for "the code event nearest each note"
 * (D33, D10b; reviews R1 and R3).
 *
 * @see visit-alignment-picks.ts.md
 */

import type { MintAlignmentInfo } from "gps-plus-slam-app-framework/ar/qr/qr-mint-level";
import {
  advanceMatureAlignmentPick,
  openMatureAlignmentPick,
  type AlignmentMoment,
  type MatureAlignmentPick,
} from "gps-plus-slam-app-framework/state/alignment-maturity";

import { stationKey } from "./station-key.js";
import {
  type CodeSighting,
  type TimedAlignment,
  type VisitAlignmentPicks,
} from "./visit-settle.js";

/**
 * Sightings within this window (ms) of the first one of a run are one
 * sighting: the newest replaces the rest, so the list keeps about one entry
 * per second of looking. A stable code is re-evaluated many times a second
 * while in view; "the sighting nearest a note" needs a resolution of the
 * walk's drift, about 1 cm per second at 1 % and walking pace, so 1 s loses
 * nothing measurable. It would matter only above tens of seconds. A run
 * also ends when the walked distance changed since it began (a GPS fix
 * moved it, about once a second): an entry never claims a distance its
 * merged sightings did not have (R3 of D33 picks by walked distance).
 */
export const SIGHTING_SPACING_MS = 1_000;

/**
 * The alignment as it stands at one moment, with what the mint gate knows
 * about it (fix count, GPS accuracy): a code re-minted through a pick
 * records the quality block of THAT alignment, not of the visit end one.
 */
interface PickedAlignmentMoment extends AlignmentMoment {
  readonly alignmentInfo?: MintAlignmentInfo | undefined;
  /** How far the author has walked in the visit by now
   *  (`walked-distance-tracker.ts`); absent when the caller does not know. */
  readonly walkedM?: number | undefined;
  /** The odometry frame this is the alignment of (`selectOdometryFrameMoves`);
   *  absent when the caller does not know. */
  readonly odometryFrame?: number | undefined;
}

/** The entry a move replaced (none for an item without one), kept while an
 *  undo can put it back. It still follows every alignment change: the move
 *  undone, the item settles as if it had never been made. */
export interface ParkedPick {
  /** The move was undone: the item has its earlier entry again. */
  restore(): void;
  /** The move can no longer be undone: the parked entry goes. */
  forget(): void;
}

export interface VisitAlignmentTracker {
  /** The alignment as it stands now (call on every change, and before
   *  every note below). */
  noteAlignment(now: PickedAlignmentMoment): void;
  /** An object was placed at `atMs` (re-opens it). */
  notePlacement(id: string, atMs: number): void;
  /** An object was moved at `atMs`: its entry re-opens, and the one it had
   *  is parked, for an undo of the move. */
  noteMove(id: string, atMs: number): ParkedPick;
  /** Station `stationId` was anchored at item `itemId`, just placed: its
   *  own entry (`stationKey`), the item's as it stands now. An item without
   *  an entry gives none. */
  noteStation(stationId: string, itemId: string): void;
  /** A code was measured in this visit at `atMs` (re-opens its pick);
   *  `levelId` keys it per code (M4c-2), absent for a caller that knows
   *  only one code. */
  noteMeasurement(atMs: number, levelId?: string): void;
  /** A stable sighting of a code at `atMs`; a code's sightings within a
   *  second at one walked distance merge into its newest. */
  noteSighting(sighting: CodeSighting, atMs: number): void;
  /** What the settle reads: every pick as it stands now. */
  picks(): VisitAlignmentPicks;
  /** Forget everything (a new visit). */
  reset(): void;
  /** A code's events are void (its printed size changed, M5a milestone
   *  review #1): its sightings and its measurement pick go. */
  forgetCode(levelId: string): void;
}

interface Timed {
  readonly atMs: number;
  /** The walked distance at the event's own moment (R1, R3 of D33). */
  readonly walkedM: number | undefined;
  /** The odometry frame it happened in: no alignment of another moves it. */
  readonly odometryFrame: number | undefined;
  pick: MatureAlignmentPick<PickedAlignmentMoment>;
}

const NO_ALIGNMENT: PickedAlignmentMoment = {
  alignmentMatrix: null,
  zero: null,
};

/** A pick's alignment as the settle reads it: 16 numbers, or null when no
 *  usable alignment was ever seen (the settle then uses the end one). */
function timedAlignment(t: Timed): TimedAlignment {
  const {
    alignmentMatrix: matrix,
    alignmentInfo,
    gpsExtentM,
  } = t.pick.alignment;
  const event = {
    atMs: t.atMs,
    ...(t.walkedM === undefined ? {} : { walkedM: t.walkedM }),
    ...(t.odometryFrame === undefined
      ? {}
      : { odometryFrame: t.odometryFrame }),
  };
  if (matrix === null) return { ...event, alignment: null };
  return {
    ...event,
    ...(gpsExtentM === undefined ? {} : { gpsExtentM }),
    alignment: Array.from(matrix),
    ...(alignmentInfo === undefined
      ? {}
      : { alignmentInfo: { ...alignmentInfo } }),
  };
}

/** `now` with the picks `then` settled a zip's items through: an event
 *  `then` had keeps its pick, every later one in the odometry frame of
 *  `then` goes through `through`, and one in another keeps its own. */
export function picksHeldAt(
  then: VisitAlignmentPicks,
  now: VisitAlignmentPicks,
  through: Pick<TimedAlignment, "alignment" | "alignmentInfo" | "gpsExtentM">,
): VisitAlignmentPicks {
  const end = {
    alignment: through.alignment,
    alignmentInfo: through.alignmentInfo,
    gpsExtentM: through.gpsExtentM,
    joinsZip: true as const,
  };
  const held = <T extends TimedAlignment>(
    t: T,
    was?: TimedAlignment | null,
  ): T => {
    if (was?.atMs === t.atMs) return { ...t, ...was };
    return t.odometryFrame === then.odometryFrame ? { ...t, ...end } : t;
  };
  const each = (
    map?: ReadonlyMap<string, TimedAlignment>,
    was?: ReadonlyMap<string, TimedAlignment>,
  ) => new Map([...(map ?? [])].map(([id, t]) => [id, held(t, was?.get(id))]));
  const sightingAs = (t: VisitAlignmentPicks["sightings"][number]) =>
    then.sightings.find(
      (s) => s.atMs === t.atMs && s.sighting.levelId === t.sighting.levelId,
    );
  return {
    objects: each(now.objects, then.objects),
    measurement: now.measurement && held(now.measurement, then.measurement),
    measurements: each(now.measurements, then.measurements),
    sightings: now.sightings.map((t) => held(t, sightingAs(t))),
    odometryFrame: now.odometryFrame,
  };
}

export function createVisitAlignmentTracker(): VisitAlignmentTracker {
  let current: PickedAlignmentMoment = NO_ALIGNMENT;
  const objects = new Map<string, Timed>();
  /** The entries moves replaced, while an undo can put them back. */
  const parked = new Set<{ readonly was: Timed | undefined }>();
  let measurement: Timed | null = null;
  /** Each code's measurement pick, by level id (M4c-2). */
  const measurements = new Map<string, Timed>();
  /** `windowStartMs`: when the run this entry stands for began. */
  const sightings: (Timed & {
    readonly sighting: CodeSighting;
    readonly windowStartMs: number;
    readonly otherSize?: true;
  })[] = [];

  const open = (atMs: number): Timed => ({
    atMs,
    walkedM:
      typeof current.walkedM === "number" && Number.isFinite(current.walkedM)
        ? current.walkedM
        : undefined,
    odometryFrame: current.odometryFrame,
    pick: openMatureAlignmentPick(current),
  });
  const advance = (t: Timed): void => {
    if (t.odometryFrame !== current.odometryFrame) return;
    t.pick = advanceMatureAlignmentPick(t.pick, current);
  };

  return {
    noteAlignment(now) {
      current = now;
      for (const t of objects.values()) advance(t);
      for (const { was } of parked) if (was !== undefined) advance(was);
      if (measurement !== null) advance(measurement);
      for (const t of measurements.values()) {
        if (t !== measurement) advance(t);
      }
      for (const t of sightings) advance(t);
    },
    notePlacement(id, atMs) {
      objects.set(id, open(atMs));
    },
    noteMove(id, atMs) {
      const entry = { was: objects.get(id) };
      parked.add(entry);
      objects.set(id, open(atMs));
      return {
        restore() {
          // Gone with its visit, or let go: nothing to put back.
          if (!parked.delete(entry)) return;
          if (entry.was === undefined) objects.delete(id);
          else objects.set(id, entry.was);
        },
        forget() {
          parked.delete(entry);
        },
      };
    },
    noteStation(stationId, itemId) {
      const item = objects.get(itemId);
      if (item !== undefined) objects.set(stationKey(stationId), { ...item });
    },
    noteMeasurement(atMs, levelId) {
      measurement = open(atMs);
      if (levelId !== undefined) measurements.set(levelId, measurement);
    },
    noteSighting(sighting, atMs) {
      // The run is per code (M4 milestone review #6): two codes seen in
      // turn would otherwise add an entry per detection.
      let index = sightings.length - 1;
      while (
        index >= 0 &&
        sightings[index]?.sighting.levelId !== sighting.levelId
      ) {
        index -= 1;
      }
      const last = index < 0 ? undefined : sightings[index];
      const entry = open(atMs);
      const sameRun =
        last !== undefined &&
        last.walkedM === entry.walkedM &&
        atMs - last.windowStartMs < SIGHTING_SPACING_MS;
      if (sameRun) sightings.splice(index, 1);
      sightings.push({
        ...entry,
        sighting,
        windowStartMs:
          sameRun && last !== undefined ? last.windowStartMs : atMs,
      });
    },
    picks() {
      return {
        objects: new Map(
          [...objects].map(([id, t]) => [id, timedAlignment(t)] as const),
        ),
        measurement: measurement === null ? null : timedAlignment(measurement),
        measurements: new Map(
          [...measurements].map(([id, t]) => [id, timedAlignment(t)] as const),
        ),
        sightings: sightings.map((t) => ({
          ...timedAlignment(t),
          sighting: t.sighting,
          ...(t.otherSize === true ? { otherSize: true as const } : {}),
        })),
        ...(current.odometryFrame === undefined
          ? {}
          : { odometryFrame: current.odometryFrame }),
      };
    },
    forgetCode(levelId) {
      measurements.delete(levelId);
      // Kept, marked: they still place the visit's objects - a pin moved
      // through one stays where it was moved (D-F2) - but no longer the
      // code itself.
      sightings.forEach((t, i) => {
        if (t.sighting.levelId === levelId) {
          sightings[i] = { ...t, otherSize: true };
        }
      });
    },
    reset() {
      current = NO_ALIGNMENT;
      objects.clear();
      parked.clear();
      measurement = null;
      measurements.clear();
      sightings.length = 0;
    },
  };
}
