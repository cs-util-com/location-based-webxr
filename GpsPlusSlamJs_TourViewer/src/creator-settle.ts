/**
 * The creator's AR visit settle (code book refactor plan M2, split out of
 * `creator-setup.ts` unchanged; authoring plan 2026-09-28-0953 §3.2, M2c;
 * UI round 1, U3): at a visit's end or a Finish, the code's saved position
 * decided and every object placed in the visit given its geo; the refused
 * correction's line, the earlier objects' frame choice, the page-side
 * visit log and the summary after Finish.
 *
 * @see creator-settle.ts.md
 */

import type { MintAlignmentInfo } from "gps-plus-slam-app-framework/ar/qr/qr-mint-level";
import type { QrGeoPose } from "gps-plus-slam-app-framework/ar/qr/qr-gps-vote";
import type { TourObject } from "gps-plus-slam-app-framework/ar/tour-manifest";
import {
  GPS_POINT_SOURCE_SYNTHETIC_QR,
  gpsPointSourceOf,
  type LatLong,
} from "gps-plus-slam-app-framework/core";
import {
  selectAlignmentMatrix,
  selectGpsPositions,
  selectOdometryPositions,
  selectZeroReference,
} from "gps-plus-slam-app-framework/state";
import { selectOdometryFrameMoves } from "gps-plus-slam-app-framework/state/odometry-frame-slice";
import { createLogger } from "gps-plus-slam-app-framework/utils/logger";
import {
  alignmentTurnDeg,
  codePositionSentence,
  type CodePositionOutcome,
} from "./code-position-rule.js";
import {
  planCodePosition,
  type CodePositionPlan,
  type CodePositionSettleInput,
} from "./code-position-settle.js";
import {
  codeDeviceFit,
  codeFitPose,
  codeFitSightings,
  deviceWalkMoreM,
  type DeviceFit,
} from "./code-device-fit.js";
import { isReliable, type PositionQuality } from "./code-position-rule.js";
import {
  displacementSamples,
  MOVED_CODE_FLOOR_M,
  type DisplacementSample,
} from "./code-displacement.js";
import {
  judgeCodeSpots,
  spotByAlignment,
  type SpotSighting,
} from "./code-spot-settle.js";
import {
  applyCodeSpotDecision,
  MOVE_CONFIRM_AFTER_MS,
  type CodeSpotDecision,
  type CodeSpotMemory,
  type SpotRef,
} from "./code-spots.js";
import { objectPoseNue } from "./content-placement.js";
import {
  readCodeSpots,
  writeCodeSpots,
  type StoredSpot,
} from "./level-spots.js";
import {
  odomNueFromWebXr,
  throughAlignment,
  type NuePose,
} from "./visit-anchoring.js";
import type { CreatorAlignmentPicks } from "./creator-alignment-picks.js";
import type { CreatorDraft } from "./creator-draft.js";
import type { CreatorCodes } from "./creator-codes.js";
import type { CreatorPreviews } from "./creator-previews.js";
import { moveStationsWithCode } from "./station-code-move.js";
import type {
  CreatorObject,
  DocumentChange,
  SettleBatch,
} from "./creator-document.js";
import { follow } from "./object-editing.js";
import { correctionRefusedLine } from "./qr-author-mode.js";
import type { TourViewerSeams } from "./seams.js";
import { buildSummaryModel, codeLabel } from "./summary-model.js";
import type { SummaryPanel } from "./summary-panel.js";
import { visitSettled } from "./tour-authoring-actions.js";
import { manifestNow, nextStep, type SettleKept } from "./tour-document.js";
import { settleUndoTarget, type SettleCodeChange } from "./creator-undo.js";
import type {
  TourViewerSession,
  TourViewerStore,
} from "./tour-viewer-session.js";
import { buildVisitLogEntry, newVisitId, type VisitLog } from "./visit-log.js";
import {
  planVisitSettle,
  visitEndChoice,
  liveCodeChoices,
  type CodeMeasurement,
  type LiveCodeChoices,
  type VisitSettle,
  type VisitSettleInput,
  storedGeo,
  type CodeSighting,
  type CorrectionRefusal,
  type SettleBasis,
  type SettleChoice,
  readAlignment,
  type TimedAlignment,
  type VisitAlignmentPicks,
  type VisitPlacement,
} from "./visit-settle.js";
import { picksHeldAt } from "./visit-alignment-picks.js";
import { STATION_PREFIX, stationKey } from "./station-key.js";
import {
  hasStationPoints,
  stationPointsOf,
  withPointsAlong,
  withPointsInWorld,
} from "./station-points.js";

const log = createLogger("CreatorSettle");

/** Said when a visit's settle threw. */
const VISIT_UNCORRECTED =
  "The positions of this visit's items could not be corrected: they stand where they were placed, which can be some metres off. Check them on the map.";
/** The same for a Finish: its visit still runs, and its end settles again. */
const NOT_SAVED_UNCORRECTED =
  "The tour was not saved: the positions of this visit's items could not be corrected. Close AR, then save it on the page.";

/** What a visit settled through (`visitSettles`). */
interface VisitSettleRecord {
  readonly basis: SettleBasis;
  readonly alignment: number[];
  /** The store's alignment when the settle ran. */
  readonly visitAlignment: ReturnType<typeof selectAlignmentMatrix>;
  readonly zero: LatLong;
  /** The sighting a code correction used; null otherwise. */
  readonly sighting: CodeSighting | null;
  /** The code the end choice went through - the code seen last (M5a) -
   *  before any re-mint; null without one. */
  readonly referenceLevel: {
    readonly id: string;
    readonly json: string;
  } | null;
  /** A code correction the plausibility bound refused; null otherwise. */
  readonly refused: CorrectionRefusal | null;
  /** The placements settled through it: what `settleLate` leaves alone. */
  readonly settled: Set<VisitPlacement>;
}

/** What a settle reads of its visit's alignment. */
interface VisitView {
  readonly visit: number;
  readonly state: ReturnType<TourViewerStore["getState"]>;
  readonly picks: VisitAlignmentPicks;
  readonly gpsExtentM: number | undefined;
  readonly alignmentInfo: MintAlignmentInfo;
}

/** What a settle went through; `end` is its own end alignment, corrected
 *  onto the code it saw. */
interface SettledView extends VisitView {
  readonly end: number[];
}

/** One code's automatic code-spot result in a visit (M6 v5.1). */
interface CodeSpotResult {
  readonly decision: CodeSpotDecision;
  readonly memoryBefore: CodeSpotMemory<StoredSpot>;
  /** Sightings at a second print: they correct nothing. */
  readonly excluded: readonly CodeSighting[];
  /** No keep-or-replace for the code in this visit. */
  readonly skipU3: boolean;
}

/** The visit's automatic code-spot results, as the settle uses them. */
interface VisitSpots {
  /** Codes to move, with the memory before the move. */
  readonly moves: Map<string, CodeSpotMemory<StoredSpot>>;
  readonly skip: Set<string>;
  readonly excluded: Set<CodeSighting>;
  /** Codes the rule could not judge (too short a walk, no gated fit, a
   *  frame change): a far one says so on the result screen. */
  readonly unjudged: Set<string>;
}

/** What every stored code's spot judgement in one visit shares. */
interface SpotVisit {
  readonly visit: number;
  readonly picks: VisitAlignmentPicks;
  readonly zero: LatLong;
  readonly visitAlignment: ReturnType<typeof selectAlignmentMatrix>;
  /** The visit's end alignment, read: where it saw each sighting. */
  readonly end: number[] | null;
  readonly endQuality: { extentM: number | null; accuracyM: number | null };
  readonly inHandId: string | null;
  /** THIS visit's device fixes: sliced at the visit's start, defensively
   *  (the store resets its lists at every session end, after the settle). */
  readonly samples: readonly DisplacementSample[];
  readonly frameChanged: boolean;
  /** The visit's device-only view of a code when its alignment is held by
   *  a stored code's votes (`deviceViewOf`); null otherwise. */
  readonly device: DeviceView | null;
}

/**
 * A visit whose alignment a stored code's votes still hold at its end -
 * they are re-cast with every device fix while the code is held, and only
 * the moved-code check withdraws them. Through that alignment the code
 * sits where it is stored by construction, so the settle reads every code
 * through the visit's own device fixes instead (`code-device-fit.ts`).
 */
interface DeviceView {
  /** The device-only fit; null when the walk cannot judge a code (too few
   *  fixes, too short a walk for their accuracy, a tracking restart): the
   *  visit then changes, stamps and logs no code, and its new codes claim
   *  no quality. */
  readonly fit: DeviceFit | null;
  /** The visit's device fixes. */
  readonly samples: readonly DisplacementSample[];
  /** The fit's own walk - the shorter of the GPS spread and the phone's
   *  tracking - and its accuracy: what a code judged or minted through
   *  the fit is judged and stamped with. */
  readonly quality: PositionQuality;
  /** Without a fit: how much farther the walk had to go, when a short
   *  walk was the cause (the result line's hint). */
  readonly walkMoreM?: number;
}

/** A plan for a stored code in a visit its votes lined up whose own GPS
 *  cannot judge it: kept as stored, nothing to re-mint or stamp. */
function linedUpByCode(
  plan: CodePositionPlan | null,
  walkMoreM: number | undefined,
): CodePositionPlan | null {
  return plan === null
    ? null
    : {
        ...plan,
        decision: {
          kind: "keep",
          reason: "code-placed",
          ...(walkMoreM === undefined ? {} : { walkMoreM }),
        },
        measurement: null,
        pick: null,
      };
}

/** The mint gate's view without its accuracy: a level minted through it
 *  claims no quality (`qualityOfLevel` reads it as unknown). */
function withoutAccuracy(info: MintAlignmentInfo): MintAlignmentInfo {
  const { gpsAccuracyM: _dropped, ...rest } = info;
  return rest;
}

/** One kept sighting as the fit reads it: its time, its odometry pose, and
 *  where the visit's end alignment saw it. */
function spotSightingOf(
  s: { atMs: number; sighting: CodeSighting },
  end: readonly number[] | null,
): SpotSighting {
  const codeOdomNue = odomNueFromWebXr(s.sighting.odomPose);
  const through = end === null ? null : throughAlignment(codeOdomNue, end);
  return through === null
    ? { atMs: s.atMs, codeOdomNue }
    : {
        atMs: s.atMs,
        codeOdomNue,
        seenNue: [through.position[0], through.position[2]],
      };
}

const atOther = (c: SpotRef | "new" | null | undefined): boolean =>
  c !== null && c !== undefined && c !== "new" && c.kind !== "current";
const atHome = (c: SpotRef | "new" | null | undefined): boolean =>
  c !== null && c !== undefined && c !== "new" && c.kind === "current";

/** A code's spot decision as the settle applies it: the sightings that
 *  correct nothing, and whether the keep-or-replace rule runs. */
function spotResult(
  decision: CodeSpotDecision,
  classes: readonly (SpotRef | "new" | null)[],
  sightings: readonly CodeSighting[],
  memoryBefore: CodeSpotMemory<StoredSpot>,
): CodeSpotResult {
  // After an undo every sighting at a known spot other than the one it
  // restores is at a second print: the old current one, and any copy (M6
  // milestone review #1).
  const second =
    decision.kind === "undo"
      ? (c: SpotRef | "new" | null | undefined) =>
          atHome(c) ||
          (atOther(c) &&
            c !== undefined &&
            c !== null &&
            c !== "new" &&
            c.kind !== "previous")
      : atOther;
  return {
    decision,
    memoryBefore,
    excluded: sightings.filter((_, i) => second(classes[i])),
    skipU3:
      decision.kind === "undo" ||
      decision.kind === "copy" ||
      (decision.kind === "none" && atOther(classes.at(-1))),
  };
}

export interface CreatorSettle {
  /** Settle the running visit (at its end, or at a Finish tapped in it).
   *  An error is said in the placement note and thrown on; one at a Finish
   *  leaves the visit unsettled, so its end settles it. */
  settleVisit(trigger: "visit-end" | "finish"): void;
  /** What `visit` settled through, once it settled. */
  record(visit: number): VisitSettleRecord | undefined;
  /** An item minted through its settled visit's record: logged as that
   *  settle's late arrival. */
  lateArrival(visit: number, object: TourObject): void;
  /** The item `id` was placed or moved in `visit`, and the document has
   *  that only now (it waited for the draft question). When its visit
   *  settled without it, it and the station it started are put where that
   *  settle's record puts them, and logged as its late arrival. When its
   *  visit's settle threw, it may have left no record to settle through,
   *  and while an item of that visit stands uncorrected, that is said
   *  again. `placed` is the pose it was placed or moved to: an item with
   *  the document's own heading gets that one, whatever turned its station
   *  since. Never throws. */
  settleLate(visit: number, id: string, placed: QrGeoPose): void;
  /** Forget the running visit's settle (a Finish that failed). With
   *  `zipWritten` the visit still settles on through what it settled
   *  through, whatever alignment comes after. */
  unsettle(visit: number | null, zipWritten?: boolean): void;
  /** The refused correction's line as the live line's lead, or "". */
  refusalLead(): string;
  /** Re-judge the latest sighting's refusal, moving nothing. */
  judgeRefusal(): void;
  /** Re-judge the refusal when a GPS fix landed since the last look (the
   *  new alignment may admit or refuse the correction), moving nothing;
   *  called on every render (M5b: it used to ride the move prompt, which
   *  M6 removes). */
  judgeOnNewFix(): void;
  /** Draw the earlier visits' objects through the codes this visit saw. */
  placeEarlierObjects(): void;
  /** The visit's sighting of the code in hand as an edit made now goes
   *  through it: null for one at a second print of the code, which
   *  corrects nothing, as at the visit's end. */
  sightingForEdits(): CodeSighting | null;
  /** The result screen's line about the codes' positions (per code). */
  positionSentence(): string;
  /** A Finish wrote the tour: its line was said. */
  afterFinish(): void;
  /** The summary after Finish. */
  showSummary(): void;
  /** A visit ended: its refusal goes. */
  endVisit(): void;
  /** A tour closed: its decisions go. */
  reset(): void;
  /** The strip's Undo took `visit`'s settle back (the persistent Undo):
   *  the result line's outcomes of its codes go, and what the visit log
   *  says it moved or saved. The visit is not settled again after it: a Finish that fails
   *  withdraws the offer, and one that writes the tour ends the visit. */
  settleUndone(visit: number): void;
  /** How many Finishes wrote the tour since it opened: a settle's undo
   *  compares it with the count at its offer (the zip has the change). */
  finishesWritten(): number;
}

/** `entry` stands at a spot of `visit`, not at its geo: the settle put it
 *  there. */
function standsInVisit(entry: CreatorObject, visit: number): boolean {
  const placement = entry.placed?.placement;
  return placement?.visit === visit && placement.place !== "geo";
}

/** A settled item for the recording: at the geo its choice gave it, with
 *  what it keeps in its station's frame as `batch` leaves it. */
function asLogged(batch: SettleBatch, object: TourObject): TourObject {
  const now = batch.objects().find((o) => o.object.id === object.id);
  return now === undefined ? object : { ...now.object, geo: object.geo };
}

/** The frame `object`'s station has in `batch` now. */
function stationGeoOf(
  batch: SettleBatch,
  object: TourObject,
): QrGeoPose | undefined {
  return batch.state().stations.find((s) => s.id === object.station)?.geo;
}

/** `object` put at its corrected geo in `batch`, and what it keeps in its
 *  station's frame rigidly with it: from where the batch has it now, its
 *  station moved already or not. */
function moveWithPoints(batch: SettleBatch, object: TourObject): void {
  const station = stationGeoOf(batch, object);
  const now = hasStationPoints(object)
    ? batch.objects().find((o) => o.object.id === object.id)
    : undefined;
  batch.move(
    now === undefined || station === undefined
      ? object
      : withPointsAlong(object, now.object.geo, station),
  );
}

/**
 * The poses `plan` settled `placed` (of `visit`) to, written into `batch`.
 *
 * The stations first, each to where its first item
 * settles: a station moves its items rigidly, and each settled
 * item is then put at its own settled spot - so none is moved by the
 * settle twice, and a station stays anchored at its first item. An
 * item of such a station that is not settled here (earlier work
 * moved into it, a restored draft) is put back where it stood: the
 * visit's correction says nothing about it (as the code move's `stay`).
 */
function poseSettled(
  batch: SettleBatch,
  plan: VisitSettle,
  placed: VisitSettleInput["placed"],
  visit: number,
): void {
  const own = new Set(
    placed.flatMap((p) => (p.placement?.visit === visit ? [p.object.id] : [])),
  );
  const settling = new Set(plan.stations.map((s) => s.id));
  const stay = batch
    .objects()
    .filter(
      (o) =>
        !own.has(o.object.id) &&
        o.object.station !== undefined &&
        settling.has(o.object.station),
    );
  /** The frame each corrected station had before. */
  const reposed = new Map<string, QrGeoPose>();
  for (const { id, at } of plan.stations) {
    const frame = batch.state().stations.find((s) => s.id === id);
    if (frame === undefined) continue;
    const { lat, lon, alt } = frame.geo;
    if (lat === at.lat && lon === at.lon && alt === at.alt) continue;
    reposed.set(id, frame.geo);
    batch.moveStation(id, { ...frame.geo, ...at });
  }
  /** `object` with what it keeps in its station's frame where it was in
   *  the world, though the settle moved that station. */
  const pointsStaying = (object: TourObject): TourObject => {
    const from = reposed.get(object.station ?? "");
    const to = stationGeoOf(batch, object);
    return from === undefined || to === undefined
      ? object
      : withPointsInWorld(object, from, to);
  };
  for (const o of stay) {
    if (o.object.station === undefined || !reposed.has(o.object.station)) {
      continue;
    }
    batch.move(pointsStaying(o.object));
  }
  for (const { index, object } of plan.objects) {
    const entry = placed[index];
    if (entry === undefined || entry.object === object) continue;
    // Its AR placement is kept: a later settle of this visit recomputes
    // it from there (a Finish's tap settle, then the visit's end).
    if (entry.placement?.pointsStay === true) {
      batch.move(pointsStaying(object));
    } else {
      moveWithPoints(batch, object);
    }
  }
}

export function wireCreatorSettle(deps: {
  ctx: TourViewerSession;
  arStore: Pick<TourViewerStore, "getState" | "dispatch">;
  seams: Pick<TourViewerSeams, "getScene">;
  previews: Pick<CreatorPreviews, "inVisit" | "placeEarlier" | "sync">;
  alignmentPicks: Pick<CreatorAlignmentPicks, "sync" | "picks" | "gpsExtent">;
  draft: Pick<CreatorDraft, "warnNoBackup" | "recordVisit">;
  /** The codes: in hand, its measurement and sightings, every stored
   *  pose, the visit's stored-code sightings. */
  codes: Pick<
    CreatorCodes,
    | "inHand"
    | "measurement"
    | "sighting"
    | "saveLevel"
    | "applySettle"
    | "visitCodes"
    | "references"
    | "numbering"
    | "storedSightings"
    | "savedText"
    | "measuredIn"
  >;
  /** The page-side visit log (`creator-setup.ts` owns it). */
  visitLog: Pick<VisitLog, "entries">;
  /** This page load's id, a visit id's prefix. */
  pageId: string;
  summary?: Pick<SummaryPanel, "show" | "hide">;
  alignmentInfo: () => MintAlignmentInfo;
  /** The printed size a code's text is solved at (`creator-measuring`'s
   *  `sizeOf`, M4c-3). */
  sizeOf: (text: string) => number;
  /** A settle of `visit` just took a step that changed a stored code
   *  automatically: the AR strip's persistent Undo offers it, named
   *  `target` (`creator-undo.ts`). Absent: nothing offers it. */
  offerUndo?: (target: string, visit: number) => void;
  /** `visit`'s settle was forgotten (a Finish that wrote nothing): its
   *  offer goes - the re-settle re-applies its decisions, so there is
   *  nothing new to take back. */
  withdrawUndo?: (visit: number) => void;
}): CreatorSettle {
  const { ctx, arStore, seams } = deps;
  /** What each settle since the last Finish decided, per code (M5c): the
   *  result screen's line (`positionSentence`); `visit`, the settle's, so
   *  the strip's Undo of that settle takes its outcomes back. */
  let codePositionOutcomes: (CodePositionOutcome & {
    levelId: string;
    visit: number;
  })[] = [];
  /** By level: the visit whose settle CHANGED that code's saved position,
   *  and the plan it applied - re-applied when a failed Finish settles it
   *  again (M5c: one per code). */
  const appliedCodes = new Map<
    string,
    {
      visit: number;
      plan: CodePositionPlan;
      /** Made by an earlier settle of the visit, before a failed Finish: an
       *  Undo of the last settle leaves it. */
      reapplied: boolean;
    }
  >();
  /** By level: the automatic code-spot decision a settle made in its visit
   *  (code book plan M6 v5.1), re-applied AS MADE when a failed Finish
   *  settles the visit again - never judged a second time against the level
   *  it already changed (M6 v5 review #4). */
  const spotDecisions = new Map<
    string,
    { visit: number; result: CodeSpotResult }
  >();
  /** The code-spot decisions the recording has not got yet: of a settle
   *  that threw before its log too, for the visit's next one. */
  let spotsToLog: { levelId: string; decision: CodeSpotDecision }[] = [];
  /** Finishes that wrote the tour since it opened (`finishesWritten`). */
  let finishes = 0;

  /** The code correction this visit's latest sighting would make, when
   *  the plausibility bound refused it (M2c review #2): the panel says so
   *  until the visit ends or a sighting is accepted. */
  let liveRefusal: CorrectionRefusal | null = null;

  /** A refused correction's line, as the live line's lead. */
  function refusalLead(): string {
    if (liveRefusal === null) return "";
    // With several codes the line names its code, by the one numbering the
    // summary uses too (M5b).
    const numbering = deps.codes.numbering();
    const index =
      liveRefusalCode === null ? -1 : numbering.indexOf(liveRefusalCode);
    const name =
      numbering.length > 1 && index >= 0
        ? `${codeLabel(index, numbering.length)}: `
        : "";
    return `${name}${correctionRefusedLine(liveRefusal)} · `;
  }

  /**
   * The visit's codes for the settle and the live judge (M4c-2; one builder
   * since M5a's review): the code in hand first - with `inHandPick` as its
   * measurement pick when a changed position is re-minted through a
   * sighting's pick - then every other code the visit measured, or sighted
   * with a stored pose. Undefined with one code: the legacy fields decide.
   * An EMPTY hand still lists the others (webxr PR #556 review).
   */
  function visitCodeList(
    visit: number,
    level: { id: string; json: string } | null,
    measurement: CodeMeasurement | null,
    picks: ReturnType<typeof deps.alignmentPicks.picks>,
    inHandPick?: ReturnType<typeof deps.alignmentPicks.picks>["measurement"],
    /** Other stored codes whose position this settle changes (M5c): each
     *  is re-minted from its measurement through its pick. */
    otherRemints: ReadonlyMap<
      string,
      {
        measurement: CodeMeasurement;
        pick: ReturnType<typeof deps.alignmentPicks.picks>["measurement"];
      }
    > = new Map(),
  ): VisitSettleInput["codes"] {
    const others = deps.codes
      .visitCodes(visit)
      .filter((c) => c.level.id !== level?.id)
      .map((c) => {
        const remint = otherRemints.get(c.level.id);
        return remint === undefined
          ? {
              ...c,
              measurementPick: picks.measurements?.get(c.level.id) ?? null,
            }
          : {
              ...c,
              measurement: remint.measurement,
              measurementPick: remint.pick,
            };
      });
    // A code whose sightings a size adoption set aside (D-F2) is a code of
    // the visit for its objects still, at its saved text: the objects
    // placed or moved through it settle through it. The code itself is
    // decided from none of them: it is not among the visit's codes
    // (`visitCodes`) until it is seen again, at the new size.
    const listed = new Set([level?.id, ...others.map((c) => c.level.id)]);
    for (const s of picks.sightings) {
      const id = s.sighting.levelId;
      if (s.otherSize !== true || listed.has(id)) continue;
      listed.add(id);
      const json = deps.codes.savedText(id) ?? ctx.currentLevelTexts?.get(id);
      if (json === undefined || json === null) continue;
      others.push({
        level: { id, json },
        measurement: null,
        measurementPick: null,
      });
    }
    if (others.length === 0) return undefined;
    if (level === null) return others;
    return [
      {
        level,
        measurement,
        // An explicit null pick is a pick (M5b review #10); only an absent
        // one falls back to the measurement's.
        measurementPick:
          inHandPick !== undefined
            ? inHandPick
            : (picks.measurements?.get(level.id) ?? null),
      },
      ...others,
    ];
  }

  /** This visit's live choices (M5b): each code's, and the code seen last.
   *  Null outside a visit, before the scene exists, or without an
   *  alignment and a zero. */
  function liveChoices(): LiveCodeChoices | null {
    if (!deps.previews.inVisit() || seams.getScene() === null) return null;
    const state = arStore.getState();
    const visit = ctx.arSessionGeneration;
    const level = deps.codes.inHand();
    const measurement = deps.codes.measurement();
    const alignment = selectAlignmentMatrix(state);
    const zero = selectZeroReference(state);
    // A sighting at a second print corrects nothing live either (M6 v5
    // review #3): no fit yet, so judged by where the alignment sees it.
    const all = deps.alignmentPicks.picks();
    const second = secondPrintSightings(all, visit, alignment, zero);
    const picks =
      second.size === 0
        ? all
        : {
            ...all,
            sightings: all.sightings.filter((s) => !second.has(s.sighting)),
          };
    const handSighting = deps.codes.sighting();
    const codes = visitCodeList(visit, level, measurement, picks);
    const input: VisitSettleInput = {
      visit,
      placed: [],
      alignment,
      zero,
      mintedLevel: level,
      measurement,
      sighting:
        handSighting !== null && second.has(handSighting) ? null : handSighting,
      gpsAccuracyM: deps.alignmentInfo().gpsAccuracyM,
      alignmentInfo: deps.alignmentInfo(),
      nowIso: new Date().toISOString(),
      picks,
      ...(codes === undefined ? {} : { codes }),
    };
    return liveCodeChoices(input);
  }

  /**
   * The visit's sightings that lie at a known spot of their code OTHER than
   * its current one - a second print, or the spot an automatic move left -
   * by where `alignment` sees them, within the floor (code book plan M6
   * v5.1). The live view has no fit; the settle's own judgement uses one.
   */
  function secondPrintSightings(
    picks: VisitAlignmentPicks,
    visit: number,
    alignment: ReturnType<typeof selectAlignmentMatrix>,
    zero: LatLong | null,
  ): Set<CodeSighting> {
    const out = new Set<CodeSighting>();
    const end = readAlignment(alignment);
    if (end === null || zero === null) return out;
    const hand = deps.codes.inHand();
    // Each level read once per call: this runs on every detection (M6
    // milestone review #7).
    const memoryById = new Map(
      [
        ...(hand === null ? [] : [hand]),
        ...deps.codes.visitCodes(visit).map((c) => c.level),
      ].map((l) => [l.id, readCodeSpots(l.json)]),
    );
    for (const s of picks.sightings) {
      const memory = memoryById.get(s.sighting.levelId) ?? null;
      if (memory !== null && atSecondPrint(memory, s, end, zero)) {
        out.add(s.sighting);
      }
    }
    return out;
  }

  function sightingForEdits(): CodeSighting | null {
    const sighting = deps.codes.sighting();
    if (sighting === null) return null;
    const state = arStore.getState();
    const second = secondPrintSightings(
      deps.alignmentPicks.picks(),
      ctx.arSessionGeneration,
      selectAlignmentMatrix(state),
      selectZeroReference(state),
    );
    return second.has(sighting) ? null : sighting;
  }

  /** `s` lies, as `end` sees it, at a known spot of its code other than
   *  the current one - by the settle's own rule without a fit, with its
   *  margin (`spotByAlignment`, M6 milestone review #6). */
  function atSecondPrint(
    memory: CodeSpotMemory<StoredSpot>,
    s: { atMs: number; sighting: CodeSighting },
    end: readonly number[],
    zero: LatLong,
  ): boolean {
    if (memory.previous === null && memory.copies.length === 0) return false;
    const seen = spotSightingOf(s, end).seenNue;
    if (seen === undefined) return false;
    return atOther(spotByAlignment(seen, knownSpotsNue(memory, zero)));
  }

  /** The code the live refusal was judged for (the code seen last). */
  let liveRefusalCode: string | null = null;
  /** The visit and fix count of the last per-fix re-judge. */
  let judgedAt: { visit: number; count: number } | null = null;

  /**
   * Re-judge the refusal through the CURRENT alignment - for the code seen
   * last (M5b) - and update `liveRefusal` from it, WITHOUT moving the
   * earlier objects: `judgeOnNewFix` calls it on every new fix, and the
   * objects' frames change only in `placeEarlierObjects` (a sighting of a
   * code or an explicit action; §7m #8, the owner's drift complaint). Null,
   * with `liveRefusal` left as it was, outside a visit (no frame) or before
   * the scene exists.
   */
  function judgeRefusal(): LiveCodeChoices | null {
    // Nothing to judge outside a visit - and nothing to read either.
    const live = liveChoices();
    if (live === null) return null;
    // The line is judged for the code seen last (M5b).
    const last = live.last === null ? undefined : live.byCode.get(live.last);
    liveRefusal = last?.refused ?? null;
    liveRefusalCode = live.last;
    return live;
  }

  /** Draw the earlier visits' objects through the codes this visit sighted
   *  (`creator-previews.ts`, M5b): one frame per code whose correction was
   *  accepted, at that code's stored pose. Cheap: one matrix per code. */
  function placeEarlierObjects(): void {
    const live = judgeRefusal();
    if (live === null) return;
    const geoById = new Map(
      deps.codes.references().map((r) => [r.levelId, r.geo] as const),
    );
    // A corrected code draws its nearest objects through its correction; a
    // code measured here draws them plainly (no stored pose to correct
    // through, M5 design review #6); a refused or unsighted one not at all.
    type Frame = {
      levelId: string;
      alignment: readonly number[] | null;
      geo: QrGeoPose;
    };
    const frames = [...live.byCode].flatMap(([levelId, choice]): Frame[] => {
      const geo = geoById.get(levelId) ?? null;
      if (geo === null) return [];
      if (choice.basis === "code-corrected") {
        return [{ levelId, alignment: choice.alignment, geo }];
      }
      return choice.basis === "measured-here"
        ? [{ levelId, alignment: null, geo }]
        : [];
    });
    deps.previews.placeEarlier(frames);
  }

  /**
   * What each settled visit settled through, by `arSessionGeneration`
   * (authoring plan 2026-09-28-0953 §3.2; M2c review #1 and #6). Two jobs:
   *
   * - A visit settles ONCE. A Finish tapped during a visit settles it at
   *   the tap, and the session end the Finish then causes finds it here and
   *   does nothing - a second settle would re-mint the code a moment after
   *   the zip was written. Keyed by the visit a settle actually RAN for:
   *   the generation read at any other moment is not that visit, because
   *   between visits it already names the NEXT one (a page-side Finish once
   *   marked the next visit settled that way, so it never settled).
   * - A photo of the visit that lands AFTER its settle (the encode is
   *   async) is minted through the same record when it lands: the visit's
   *   END choice. The visit's other objects went through their own picks
   *   (D33), so a late photo can differ from them by the drift between its
   *   capture and the visit's end.
   *
   * Recorded even for a visit with nothing to settle yet, for that photo.
   */
  const visitSettles = new Map<number, VisitSettleRecord>();
  /** The visits whose end threw. Before the document took the settle,
   *  nothing is settled, with or without a record left; after it, all is
   *  (`standsUncorrected` tells which). */
  const uncorrectedVisits = new Set<number>();

  /**
   * Settle the running AR visit (authoring plan 2026-09-28-0953 §3.2, M2c):
   * the code measured in it and every object placed in it get their geo
   * recomputed from its odometry pose (`visit-settle.ts` decides through
   * which alignment: each object's own pick, near a code event the
   * code's, D33 and its review R1 and R3), the
   * draft is rewritten so a reload keeps it, and the troubleshooting
   * recording gets a `tourAuthoring/settled` action.
   *
   * READS THE STORE, SO IT MUST RUN BEFORE THE SESSION'S TEARDOWN:
   * `teardownArSessionState` resets the alignment (`ar-entry.ts` calls
   * `endAuthorVisit` first; a test pins the order).
   */
  function settleVisit(trigger: "visit-end" | "finish"): void {
    const visit = ctx.arSessionGeneration;
    if (visitSettles.has(visit)) return;
    let logTaken = (): void => undefined;
    try {
      try {
        settleOnce(visit, trigger, (write) => {
          logTaken = write;
        });
      } finally {
        // After the step, so it marks what the document has: after a throw
        // the visit's walk, and no change that was not made.
        logTaken();
      }
    } catch (err) {
      if (trigger === "finish") {
        unsettleRunningVisit(visit);
        sayOnce(NOT_SAVED_UNCORRECTED);
      } else {
        uncorrectedVisits.add(visit);
        sayOnce(VISIT_UNCORRECTED);
      }
      throw err;
    }
  }

  /** Put `text` before the placement note (the AR line shows only its
   *  start), unless it says it already. */
  function sayOnce(text: string): void {
    const note = ctx.placementNote ?? "";
    if (note.includes(text)) return;
    ctx.placementNote = note === "" ? text : `${text} ${note}`;
  }

  /** What a zip of the running visit was settled through, when its Finish
   *  failed after it: the visit settles on through that, so its codes and
   *  items stay in step with the zip's. */
  let zipView: SettledView | null = null;
  /** What the last settle went through. */
  let settledView: SettledView | null = null;

  function viewOf(visit: number, state: VisitView["state"]): VisitView {
    const own = deps.alignmentPicks.picks();
    const zip = zipView?.visit === visit ? zipView : null;
    const picks =
      zip === null
        ? own
        : picksHeldAt(zip.picks, own, { ...zip, alignment: zip.end });
    if (
      zip !== null &&
      selectOdometryFrameMoves(zip.state) === selectOdometryFrameMoves(state)
    ) {
      return { ...zip, picks };
    }
    // Without a zip, or with one whose alignment says nothing of an odometry
    // whose origin moved since.
    const gpsExtentM = deps.alignmentPicks.gpsExtent();
    const alignmentInfo = deps.alignmentInfo();
    return { visit, state, picks, gpsExtentM, alignmentInfo };
  }

  /** `settleVisit` for a visit that has no record yet; `logs` gets
   *  what writes the visit's log entry, to be called once the step is
   *  taken. */
  function settleOnce(
    visit: number,
    trigger: "visit-end" | "finish",
    logs: (write: () => void) => void,
  ): void {
    // The picks see the alignment as it stands at the end (the fallback).
    deps.alignmentPicks.sync();
    const state = arStore.getState();
    const view = viewOf(visit, state);
    const { picks: allPicks, alignmentInfo } = view;
    const visitAlignment = selectAlignmentMatrix(view.state);
    const zero = selectZeroReference(view.state);
    // The end alignment's extent: the D31 marker of a code re-minted
    // through it (R7 of D33).
    const alignmentGpsExtentM = view.gpsExtentM;
    const { gpsAccuracyM } = alignmentInfo;
    const endQuality = {
      extentM: alignmentGpsExtentM ?? null,
      accuracyM: gpsAccuracyM ?? null,
    };
    // A visit whose alignment a stored code's votes still hold reads every
    // code through its own device fixes instead (`DeviceView`).
    const device = deviceViewOf(view.state, zero, visitAlignment, endQuality);
    // The automatic code spots (code book plan M6 v5.1) come FIRST: an undo
    // rewrites a code's level, which everything below reads.
    const spots = settleCodeSpots(
      visit,
      state,
      allPicks,
      zero,
      visitAlignment,
      endQuality,
      device,
    );
    // A sighting of a second print corrects nothing in this settle.
    const picks =
      spots.excluded.size === 0
        ? allPicks
        : {
            ...allPicks,
            sightings: allPicks.sightings.filter(
              (s) => !spots.excluded.has(s.sighting),
            ),
          };
    const handSighting = deps.codes.sighting();
    const inHandSighting =
      handSighting !== null && spots.excluded.has(handSighting)
        ? null
        : handSighting;
    // A STORED code this visit saw: keep its saved position, or replace it
    // with this visit's view of it (UI round 1, U3). A change is made by
    // handing the settle a measurement of the code, so it is re-minted as
    // if measured here - through the sighting's own pick.
    const level = deps.codes.inHand();
    // U3 per code (code book plan M5c): every STORED code the visit saw
    // gets its own decision - the code in hand, and each other code it
    // sighted - each through its own latest sighting and pick
    // (`planCodePosition` filters the picks by level). A settle redone after
    // a failed Finish re-applies the decision it already made for a code:
    // the code is at its new spot, the objects near it have moved once,
    // and the visit log keeps the saved pose (U3 milestone review #8).
    const decide = (
      code: { id: string; json: string },
      measurement: CodeMeasurement | null,
      sighting: CodeSighting | null,
    ): { plan: CodePositionPlan | null; reapplied: boolean } => {
      const done = appliedCodes.get(code.id);
      if (done !== undefined && done.visit === visit) {
        return { plan: done.plan, reapplied: true };
      }
      // Undone, or seen at a second print: no keep-or-replace this visit.
      if (spots.skip.has(code.id)) return { plan: null, reapplied: false };
      const seen =
        sighting ??
        picks.sightings.filter((s) => s.sighting.levelId === code.id).at(-1)
          ?.sighting ??
        null;
      const fit = deviceFitFor(device, code.id, picks, sighting, alignmentInfo);
      const plan = planCodePosition({
        visit,
        mintedLevel: code,
        measurement,
        sighting,
        picks,
        alignment: visitAlignment,
        zero,
        endQuality,
        // The size the code was solved at in this visit: its
        // measurement's, else its sighting's - a stored code is solved at
        // the size the tour stores for it, not the field's (M4 milestone
        // review #2).
        sizeM: measurement?.sizeM ?? sizeOfSighting(seen),
        // The automatic code-spot rule's move (M6), re-minted here.
        automaticMove: spots.moves.has(code.id),
        ...(fit === null ? {} : { deviceFit: fit }),
      });
      return {
        plan:
          device !== null && fit === null
            ? linedUpByCode(plan, device.walkMoreM)
            : plan,
        reapplied: false,
      };
    };
    /** The keep-or-replace plan as the code's known spots allow it (M6
     *  milestone review #2, #3): an improvement or a move that would land
     *  within the floor of another known spot is kept instead, so two
     *  spots never sit closer than the floor; a far code the visit could
     *  not judge says so. A move needs the check too (PR #566 review): its
     *  floor clearance was judged on the visit's unfiltered sightings, but
     *  it is minted from the filtered ones, which can be another sighting
     *  and so another pose. */
    const withinSpots = (
      code: { id: string; json: string },
      plan: CodePositionPlan | null,
    ): CodePositionPlan | null => {
      if (plan === null || zero === null) return plan;
      if (
        (plan.decision.kind === "replace" || plan.decision.kind === "move") &&
        nearAnotherSpot(code, plan)
      ) {
        return {
          ...plan,
          decision: { kind: "keep", reason: "far" },
          measurement: null,
          pick: null,
        };
      }
      if (
        spots.unjudged.has(code.id) &&
        plan.decision.kind === "keep" &&
        plan.decision.reason === "far"
      ) {
        return {
          ...plan,
          decision: {
            kind: "keep",
            reason: "far-unjudged",
            offsetM: plan.offsetM,
          },
        };
      }
      return plan;
    };
    /** The zip has the visit's items already: a code improved now would take
     *  them along from where they are right. A real move leaves items. */
    const withZip = (plan: CodePositionPlan | null): CodePositionPlan | null =>
      zipView?.visit === visit && plan?.decision.kind === "replace"
        ? {
            ...plan,
            decision: { kind: "keep", reason: "zip-written" },
            measurement: null,
            pick: null,
          }
        : plan;
    /** A decision as the spots and a written zip allow it; a re-applied one
     *  stays as made. */
    const adjusted = (
      code: { id: string; json: string },
      d: { plan: CodePositionPlan | null; reapplied: boolean },
    ) => (d.reapplied ? d : { ...d, plan: withZip(withinSpots(code, d.plan)) });
    /** The pose a replace or a move would mint lies within the floor of a
     *  known spot of the code other than its current one. */
    const nearAnotherSpot = (
      code: { id: string; json: string },
      plan: CodePositionPlan,
    ): boolean => {
      const memory = readCodeSpots(code.json);
      if (memory === null || zero === null) return false;
      const known = knownSpotsNue(memory, zero);
      const home = known[0]!.pose.position;
      const n = home[0] + plan.offsetNorthM;
      const e = home[2] + plan.offsetEastM;
      return known.some(
        ({ spot, pose }) =>
          spot.kind !== "current" &&
          Math.hypot(pose.position[0] - n, pose.position[2] - e) <
            MOVED_CODE_FLOOR_M,
      );
    };
    const inHandDecision =
      level === null
        ? { plan: null, reapplied: false }
        : adjusted(
            level,
            decide(level, deps.codes.measurement(), inHandSighting),
          );
    const position = inHandDecision.plan;
    // The other stored codes the visit sighted (not measured here): each
    // with its own decision, folded into ITS entry of the code list.
    const otherDecisions = new Map<
      string,
      {
        code: { id: string; json: string };
        plan: CodePositionPlan;
        reapplied: boolean;
      }
    >();
    for (const c of deps.codes.visitCodes(visit)) {
      if (c.level.id === level?.id || c.measurement !== null) continue;
      const d = adjusted(c.level, decide(c.level, null, null));
      if (d.plan !== null) {
        otherDecisions.set(c.level.id, {
          code: c.level,
          plan: d.plan,
          reapplied: d.reapplied,
        });
      }
    }
    const remint = position?.measurement ?? null;
    // A visit whose votes still hold its alignment settles its own
    // objects, stations and new codes through its device fit as well, so
    // they stay with the codes corrected through it (`throughDevice`);
    // without a fit they keep the vote-held frame, and a new code minted
    // through it claims no quality.
    const settleEnd = device?.fit?.alignment ?? visitAlignment;
    const settlePicks =
      device === null ? picks : throughDevice(picks, device, alignmentInfo);
    const unclaimed = device !== null && device.fit === null;
    // The stations this visit started: they settle with its objects.
    const stations = stationsStartedIn(visit);
    const input = {
      visit,
      placed: ctx.tourDocument.entries(),
      stations,
      alignment: settleEnd,
      zero,
      mintedLevel: level,
      measurement: remint ?? deps.codes.measurement(),
      sighting: inHandSighting,
      alignmentInfo: unclaimed ? withoutAccuracy(alignmentInfo) : alignmentInfo,
      alignmentGpsExtentM: unclaimed
        ? undefined
        : device?.fit
          ? (device.quality.extentM ?? undefined)
          : alignmentGpsExtentM,
      gpsAccuracyM,
      nowIso: new Date().toISOString(),
      // Each object at its own moment (D33); a re-minted stored code at its
      // sighting's.
      picks:
        remint === null || position === null
          ? settlePicks
          : { ...settlePicks, measurement: position.pick },
    };
    // The visit's codes (M4c-2): the code in hand first - with this
    // settle's re-mint when its position changed - then every other code
    // the visit measured, or sighted with a stored pose, each with its own
    // re-mint (M5c). One code: the legacy fields decide, exactly as before.
    // An EMPTY hand still settles the others (webxr PR #556 review).
    const remintsOf = (reappliedOnly: boolean) =>
      new Map(
        [...otherDecisions].flatMap(([id, d]) =>
          d.plan.measurement === null || (reappliedOnly && !d.reapplied)
            ? []
            : [[id, { measurement: d.plan.measurement, pick: d.plan.pick }]],
        ),
      );
    const codes = visitCodeList(
      visit,
      level,
      input.measurement,
      settlePicks,
      remint !== null && position !== null ? position.pick : undefined,
      remintsOf(false),
    );
    const settleInput = codes === undefined ? input : { ...input, codes };
    // The visit's END choice - late photos, the visit log's path, the
    // settled log's basis - through the code seen last (code book plan
    // M5a); it exists whenever the alignment and the zero read, also for a
    // visit that settles nothing else (M5 design review #1).
    const choice = visitEndChoice(settleInput);
    const plan =
      choice === null || zero === null ? null : planVisitSettle(settleInput);
    /** The settle re-minted `levelId`: its decision was applied. */
    const remintedHere = (levelId: string): boolean =>
      plan?.levels.some((l) => l.id === levelId) ?? false;
    const applied =
      position !== null &&
      remint !== null &&
      plan !== null &&
      level !== null &&
      remintedHere(level.id);
    // Every decision of this settle, the code in hand's first.
    const decisions = [
      ...(position === null || level === null
        ? []
        : [
            {
              code: level,
              plan: position,
              reapplied: inHandDecision.reapplied,
              applied,
            },
          ]),
      ...[...otherDecisions.values()].map((d) => ({
        ...d,
        applied: d.plan.measurement !== null && remintedHere(d.code.id),
      })),
    ];
    // How far the visit's own alignment was turned to fit the code it was
    // corrected through: that code's result line says so when it is a lot
    // (the 2026-10-08 field test, F3; owner decision D-F3).
    const turnOf = (levelId: string): { turnDeg?: number } =>
      choice !== null &&
      choice.basis === "code-corrected" &&
      choice.level?.id === levelId &&
      settleEnd !== null
        ? { turnDeg: alignmentTurnDeg(choice.alignment, settleEnd) }
        : {};
    /** `which` decisions count from here: the document has what they
     *  changed. Not before it, or a settle that failed on the way would have
     *  the next one re-apply them without what goes with them. */
    const decided = (which = decisions): void => {
      for (const d of which) {
        const { plan: made, reapplied } = d;
        if (d.applied) {
          appliedCodes.set(d.code.id, { visit, plan: made, reapplied });
        }
        if (reapplied) continue;
        codePositionOutcomes.push({
          decision: d.plan.decision,
          applied: d.applied,
          levelId: d.code.id,
          visit,
          ...turnOf(d.code.id),
        });
      }
    };
    const writeLog = visitLogger(
      visit,
      state,
      // The path through the fit its codes are logged through.
      device?.fit?.alignment ?? choice?.alignment ?? null,
      spots.excluded,
      device,
      picks,
    );
    logs(writeLog);
    if (choice === null || zero === null) {
      decided();
      return;
    }
    const record: VisitSettleRecord = {
      basis: choice.basis,
      alignment: choice.alignment,
      visitAlignment,
      zero,
      sighting: choice.basis === "code-corrected" ? choice.sighting : null,
      referenceLevel: choice.level,
      refused: choice.refused,
      settled: new Set(),
    };
    settledView = { ...view, end: choice.alignment };
    visitSettles.set(visit, record);
    const logged = decisions.map((d) => ({
      levelId: d.plan.levelId,
      decision: d.plan.decision,
      offsetM: d.plan.offsetM,
      candidate: d.plan.candidate,
      stored: d.plan.stored,
      applied: d.applied,
      movedWithCode: [] as {
        id: string;
        before: QrGeoPose;
        after: QrGeoPose;
      }[],
    }));
    if (plan === null) {
      decided();
      // Nothing to recompute, but a decision about a code is still the
      // recording's to keep.
      if (logged.length > 0 || spotsToLog.length > 0) {
        logSettle(visit, trigger, record, [], null, null, [], logged);
      }
      return;
    }
    // Every move and the codes re-minted reach the document as ONE change
    // at the end, and the draft follows it in one write round (several
    // writes, not atomic). An undo of a code changed by itself leads to what
    // this settle makes with that code kept (`keptSettle`).
    const batch = ctx.tourDocument.settleBatch();
    poseSettled(batch, plan, input.placed, visit);
    // Every code's pose BEFORE this settle re-mints any: each earlier
    // object belongs to one code, judged against these (M5 design review
    // #7 - two improved codes moved one object twice).
    const poseBefore = deps.codes.references();
    // The known spots other than the current one of every code this visit
    // saw - its own second prints included (M5c review #4, M6 v3 review
    // #12): an object nearer one of them belongs there, not to the code
    // being improved. Before the re-mint, so a memory written now counts.
    const elsewhere = [
      ...(level === null ? [] : [level]),
      ...deps.codes.visitCodes(visit).map((c) => c.level),
    ].flatMap((l) => {
      const memory = readCodeSpots(l.json);
      if (memory === null) return [];
      return [
        ...(memory.previous === null ? [] : [memory.previous.geo]),
        ...memory.copies.map((c) => c.geo),
      ];
    });
    // An automatic move's level remembers the spot it left (M6 v5.1); a
    // move re-applied after a failed Finish already does.
    const newlyMoved = new Set(
      decisions.flatMap((d) =>
        d.applied && !d.reapplied && d.plan.decision.kind === "move"
          ? [d.code.id]
          : [],
      ),
    );
    const levels = plan.levels.map((l) => {
      const before = spots.moves.get(l.id);
      const now = readCodeSpots(l.json);
      if (before === undefined || now === null || !newlyMoved.has(l.id)) {
        return l;
      }
      const memory = applyCodeSpotDecision(
        before,
        { kind: "move" },
        now.current,
      );
      return { ...l, json: writeCodeSpots(l.json, memory) };
    });
    // `plan.level` with the memory written: its own shape, the json swapped.
    const levelOf = (l: { id: string; json: string } | null) => {
      if (l === null) return null;
      const json = levels.find((x) => x.id === l.id)?.json ?? l.json;
      return json === l.json ? l : { ...l, json };
    };
    // The code in hand, re-minted; with an empty hand `plan.level` is
    // another code's, which must not take the hand.
    const inHandLevel =
      plan.level !== null && plan.level.id === level?.id
        ? levelOf(plan.level)
        : null;
    // Saved with the moves, at the end: the code in hand first, then the
    // visit's other measured codes, re-minted too (M4c-2).
    const settledLevels = [
      ...(inHandLevel === null ? [] : [inHandLevel]),
      ...levels.filter((other) => other.id !== inHandLevel?.id),
    ];
    // An IMPROVED position takes the pins and photos near it along, so
    // they keep their place next to the poster (owner decision
    // 2026-10-06); a real move leaves them where they are (D19). Each
    // object goes with ONE code at most.
    // The stations this visit started were settled with it, through the
    // improved code already: no code moves them again.
    const claimed = new Set<string>(stations.map((s) => stationKey(s.id)));
    let movedWithCodes = false;
    decisions.forEach((d, i) => {
      if (!d.applied || d.reapplied || d.plan.decision.kind !== "replace") {
        return;
      }
      const after = levels.find((l) => l.id === d.code.id);
      if (after === undefined) return;
      const moved = moveEarlierWithCode(
        batch,
        visit,
        d.code.id,
        d.code.json,
        after.json,
        poseBefore,
        claimed,
        elsewhere,
      );
      if (moved.length > 0) movedWithCodes = true;
      logged[i]?.movedWithCode.push(...moved);
    });
    const settledItems = plan.objects.map((o) => ({
      ...o,
      object: asLogged(batch, o.object),
    }));
    /** Record the settle; one that `waits` has applied nothing yet. */
    const logThis = (waits: boolean): void => {
      logSettle(
        visit,
        trigger,
        record,
        settledItems,
        levelOf(plan.level),
        plan.levelAlignment,
        levels,
        waits ? logged.map((l) => ({ ...l, applied: false })) : logged,
        waits,
      );
    };
    /** Offer the Undo of this settle's step, when it is the one an undo
     *  takes back now and changed a stored code automatically. */
    const offerSettle = (): void => {
      // The step's codes, each named by the automatic decision that
      // changed it: offered only when one is among them. A decision
      // re-applied after a failed Finish is no new change (its first
      // settle's offer went with the unsettle).
      const changes = (
        nextStep(ctx.tourDocument.state(), "undo")?.codes ?? []
      ).map((c): SettleCodeChange => {
        const d = decisions.find((x) => x.applied && x.code.id === c.id);
        if (d === undefined || d.reapplied) return null;
        // Changed since the decision, by a settle that waited too: the undo
        // would lead there, not to the code it was decided against.
        if ((c.to ?? d.code.json) !== d.code.json) return null;
        if (d.plan.decision.kind === "replace") return "improvement";
        return d.plan.decision.kind === "move" ? "move" : null;
      });
      const target = settleUndoTarget(changes);
      if (target !== null) deps.offerUndo?.(target, visit);
    };
    /** Draw what moved with the codes, once the document has it: an error of
     *  the scene takes nothing of the settle back. */
    const drawMoved = (): void => {
      if (!movedWithCodes) return;
      follow(() => {
        deps.previews.sync();
        placeEarlierObjects();
      });
    };
    // The state this step's undo leads to keeps every stored code, but for
    // a change an earlier settle of the visit made, made again after a
    // failed Finish: that is not this step's to take back.
    const keptHand = inHandDecision.reapplied
      ? { measurement: input.measurement, picks: input.picks }
      : { measurement: deps.codes.measurement(), picks: settlePicks };
    const taken = deps.codes.applySettle(
      batch,
      settledLevels,
      "the settle of this visit",
      decisions.some((d) => d.applied && !d.reapplied)
        ? keptSettle({
            ...input,
            ...keptHand,
            codes: visitCodeList(
              visit,
              level,
              keptHand.measurement,
              settlePicks,
              inHandDecision.reapplied ? position?.pick : undefined,
              remintsOf(true),
            ),
          })
        : undefined,
    );
    if (taken?.held === true) {
      // Waits for the draft question: what it changes counts, and is
      // logged, once it lands; dropped, it changed nothing. A code it keeps
      // waits for nothing.
      decided(decisions.filter((d) => !d.applied));
      void taken.landed?.then((landed) => {
        if (!landed) return;
        decided(decisions.filter((d) => d.applied));
        writeLog();
        logThis(false);
        // Not after a failed Finish: the visit settles again, and that
        // would reverse the Undo.
        if (visitSettles.get(visit) === record) offerSettle();
        drawMoved();
      });
    } else {
      decided();
    }
    for (const { placement } of input.placed) {
      if (placement !== undefined) record.settled.add(placement);
    }
    noteUnlanded(taken);
    if (taken !== null && taken.held !== true) offerSettle();
    if (taken?.held !== true) drawMoved();
    logThis(taken?.held === true);
  }

  /** What the settle of `input` makes, its stored codes kept where they
   *  stand: the visit's items corrected onto them, and the codes measured
   *  in the visit refined. Undefined when there is nothing to settle. */
  function keptSettle(input: VisitSettleInput): SettleKept | undefined {
    const plan = planVisitSettle(input);
    if (plan === null) return undefined;
    const batch = ctx.tourDocument.settleBatch();
    poseSettled(batch, plan, input.placed, input.visit);
    return {
      changes: batch.changes,
      codes: plan.levels.map(({ id, json }) => ({ id, json })),
    };
  }

  /**
   * The automatic code spots of this visit (code book plan M6 v5.1): for
   * every STORED code it sighted, the viewer's rigid fit of each kept
   * sighting against each known spot of the code (`code-spot-settle.ts`),
   * and `code-spots.ts`'s decision, applied here as far as it rewrites the
   * code's level BEFORE the settle reads it:
   * - an undo restores the spot the move left (exactly) and remembers the
   *   moved-to spot as a second print; it is the visit log's boundary;
   * - a confirmation keeps the spot the move left as a copy;
   * - a move is handed to the keep-or-replace path (`moves`), which
   *   re-mints the code; the settle then writes the memory;
   * - a sighting at a known spot other than the current one (a second
   *   print, or the spot a move left while the visit also saw the code at
   *   home) corrects nothing (`excluded`), and its code gets no
   *   keep-or-replace in this visit (`skip`).
   * Only this visit's fixes are fitted, sliced at its start: defensive,
   * because the store resets its lists at every session end (after the
   * settle), and an earlier visit's odometry has another origin.
   */
  function settleCodeSpots(
    visit: number,
    state: ReturnType<typeof arStore.getState>,
    picks: ReturnType<typeof deps.alignmentPicks.picks>,
    zero: LatLong | null,
    visitAlignment: ReturnType<typeof selectAlignmentMatrix>,
    endQuality: { extentM: number | null; accuracyM: number | null },
    device: DeviceView | null,
  ): VisitSpots {
    const out: VisitSpots = {
      moves: new Map(),
      skip: new Set(),
      excluded: new Set(),
      unjudged: new Set(),
    };
    if (zero === null) return out;
    const inHand = deps.codes.inHand();
    const measured = deps.codes.measurement();
    const measuredHere = (id: string) =>
      measured !== null && measured.levelId === id && measured.visit === visit;
    const stored = [
      ...(inHand === null || measuredHere(inHand.id) ? [] : [inHand]),
      ...deps.codes
        .visitCodes(visit)
        .filter((c) => c.measurement === null && c.level.id !== inHand?.id)
        .map((c) => c.level),
    ];
    const shared: SpotVisit = {
      visit,
      picks,
      zero,
      visitAlignment,
      end: readAlignment(visitAlignment),
      endQuality,
      inHandId: inHand?.id ?? null,
      samples: device?.samples ?? visitSamples(state, zero),
      frameChanged: frameChangedIn(state),
      device,
    };
    for (const code of stored) {
      const done = spotDecisions.get(code.id);
      if (done !== undefined && done.visit === visit) {
        recordSpots(out, code.id, done.result);
        continue;
      }
      const result = judgeCodeAtSpots(code, shared);
      if (result === null) continue;
      if (
        result.decision.kind === "undo" ||
        result.decision.kind === "confirm"
      ) {
        deps.codes.saveLevel({
          id: code.id,
          json: writeCodeSpots(
            code.json,
            applyCodeSpotDecision(
              result.memoryBefore,
              result.decision,
              result.memoryBefore.current,
            ),
          ),
        });
      }
      // Said and recorded from here: the save above stands, whatever becomes
      // of the settle.
      if (result.decision.kind === "undo") {
        codePositionOutcomes.push({
          decision: { kind: "undo" },
          applied: true,
          levelId: code.id,
          visit,
        });
      }
      spotsToLog.push({ levelId: code.id, decision: result.decision });
      spotDecisions.set(code.id, { visit, result });
      recordSpots(out, code.id, result);
    }
    return out;
  }

  /** The stations `visit` started, as its settle takes them. */
  function stationsStartedIn(
    visit: number,
  ): NonNullable<VisitSettleInput["stations"]>[number][] {
    return [...ctx.tourDocument.stationPlacements()].flatMap(
      ([id, { visit: at, local, item }]) =>
        at === visit ? [{ id, placement: { visit: at, local }, item }] : [],
    );
  }

  function settleLate(visit: number, id: string, geo: QrGeoPose): void {
    // A step of the settle's, not of the creator's.
    ctx.tourDocument.settleLate(() => {
      settleItem(visit, id, geo);
    });
  }

  function settleItem(visit: number, id: string, geo: QrGeoPose): void {
    try {
      settleLanded(visit, id, geo);
      if (uncorrectedVisits.has(visit) && standsUncorrected(visit)) {
        sayOnce(VISIT_UNCORRECTED);
      }
    } catch (err) {
      // Not thrown on: whoever landed the item still has its row to free.
      log.error("The late settle of an item threw:", err);
      if (standsUncorrected(visit, id)) sayOnce(VISIT_UNCORRECTED);
    }
  }

  /** An item placed in `visit` (with `id`: that one) was not settled in it. */
  function standsUncorrected(visit: number, id?: string): boolean {
    const settled = visitSettles.get(visit)?.settled;
    return ctx.tourDocument
      .entries()
      .some(
        ({ object, placement }) =>
          (id === undefined || object.id === id) &&
          placement?.visit === visit &&
          settled?.has(placement) !== true,
      );
  }

  function settleLanded(visit: number, id: string, geo: QrGeoPose): void {
    const record = visitSettles.get(visit);
    // Not settled yet: the visit's own settle takes it, unless it threw.
    if (record === undefined) return;
    const placed = ctx.tourDocument
      .entries()
      .filter(
        ({ object, placement }) =>
          object.id === id &&
          placement !== undefined &&
          !record.settled.has(placement),
      )
      // An item with the document's own heading has the one it was placed
      // with, though a settle that waited turned its station since.
      .map((entry) =>
        entry.placement?.facing === "geo"
          ? { ...entry, object: { ...entry.object, geo } }
          : entry,
      );
    if (placed.length === 0) return;
    // Through what the visit settled through at its end, as a late photo:
    // the picks went with the visit.
    const plan = planVisitSettle({
      visit,
      placed,
      stations: stationsStartedIn(visit).filter((s) => s.item === id),
      alignment: record.alignment,
      zero: record.zero,
      mintedLevel: null,
      measurement: null,
      sighting: null,
      alignmentInfo: deps.alignmentInfo(),
      nowIso: new Date().toISOString(),
    });
    if (plan === null) return;
    const batch = ctx.tourDocument.settleBatch();
    poseSettled(batch, plan, placed, visit);
    noteUnlanded(deps.codes.applySettle(batch, [], "the settle of this visit"));
    // Marked settled first: an error of the scene takes nothing of it back.
    for (const { object } of plan.objects) {
      lateArrival(visit, asLogged(batch, object));
    }
    deps.previews.sync();
  }

  function lateArrival(visit: number, object: TourObject): void {
    const settled = visitSettles.get(visit);
    if (settled === undefined) return;
    const { basis, alignment, refused } = settled;
    const placement = ctx.tourDocument
      .entries()
      .find((e) => e.object.id === object.id)?.placement;
    if (placement !== undefined) settled.settled.add(placement);
    logSettle(
      visit,
      "late-arrival",
      settled,
      [{ object, basis, alignment, refused }],
      null,
      null,
      [],
    );
  }

  /** THIS visit's device fixes, sliced at its start: defensive, because
   *  the store resets its lists at every session end (after the settle),
   *  and an earlier visit's odometry has another origin. */
  function visitSamples(
    state: ReturnType<typeof arStore.getState>,
    zero: LatLong | null,
  ): DisplacementSample[] {
    const start = ctx.gpsSamplesAtSessionStart;
    return displacementSamples({
      gpsPositions: selectGpsPositions(state).slice(start),
      odometryPositions: selectOdometryPositions(state).slice(start),
      zero,
    });
  }

  /** The tracking restarted in this visit: its odometry is two frames. */
  function frameChangedIn(state: ReturnType<typeof arStore.getState>): boolean {
    // Read defensively: a store without the QR slice has no frame changes.
    const qrSlice = (state as { qrDetected?: { frameEpoch?: number } })
      .qrDetected;
    return (qrSlice?.frameEpoch ?? 0) !== ctx.frameEpochAtSessionStart;
  }

  /** The visit's device-only view (`DeviceView`) when a stored code's
   *  votes are still in its GPS history - and so in its alignment - at
   *  the settle; null for a visit without votes (one that never voted, or
   *  whose votes the moved-code check withdrew): its alignment is its own
   *  GPS already, and it settles as it always did. */
  function deviceViewOf(
    state: ReturnType<typeof arStore.getState>,
    zero: LatLong | null,
    visitAlignment: ReturnType<typeof selectAlignmentMatrix>,
    endQuality: { extentM: number | null; accuracyM: number | null },
  ): DeviceView | null {
    const voted = selectGpsPositions(state).some(
      (p) => gpsPointSourceOf(p) === GPS_POINT_SOURCE_SYNTHETIC_QR,
    );
    if (!voted) return null;
    const samples = visitSamples(state, zero);
    const frameChanged = frameChangedIn(state);
    const fit =
      visitAlignment === null
        ? null
        : codeDeviceFit({
            samples,
            reference: visitAlignment,
            // Device fixes only, both of them: the extent tracker and the
            // mint gate's accuracy skip the votes.
            quality: endQuality,
            frameChanged,
          });
    if (fit !== null) {
      return {
        fit,
        samples,
        quality: {
          extentM: Math.min(endQuality.extentM ?? 0, fit.walkM),
          accuracyM: endQuality.accuracyM,
        },
      };
    }
    const walkMoreM = frameChanged
      ? null
      : deviceWalkMoreM(samples, endQuality);
    return {
      fit,
      samples,
      quality: endQuality,
      ...(walkMoreM !== null && walkMoreM > 0 ? { walkMoreM } : {}),
    };
  }

  /**
   * The visit's picks for settling its own objects, stations and new codes
   * when votes hold its alignment: with a fit, every object's and
   * measurement's pick goes through the fit (the measurements stamped with
   * the fit's quality); without one, a measurement's pick keeps its
   * alignment but claims no quality. What came after a zip keeps the
   * alignment that zip ended with (`joinsZip`), which stands on the stored
   * code: through the fit it would be off from the zip's items by all that
   * the two disagree. Sightings are left alone: they place objects relative
   * to a code, whatever frame they were seen in.
   */
  function throughDevice(
    picks: VisitAlignmentPicks,
    device: DeviceView,
    info: MintAlignmentInfo,
  ): VisitAlignmentPicks {
    const { fit } = device;
    const extentM = device.quality.extentM ?? undefined;
    const viaFit = (t: TimedAlignment): TimedAlignment =>
      fit === null
        ? t
        : {
            ...t,
            alignment: t.joinsZip === true ? t.alignment : [...fit.alignment],
            alignmentInfo: info,
            gpsExtentM: extentM,
          };
    const minted = (t: TimedAlignment): TimedAlignment =>
      fit !== null
        ? viaFit(t)
        : {
            ...t,
            alignmentInfo:
              t.alignmentInfo === undefined
                ? undefined
                : withoutAccuracy(t.alignmentInfo),
            gpsExtentM: undefined,
          };
    return {
      ...picks,
      objects: new Map([...picks.objects].map(([id, t]) => [id, viaFit(t)])),
      measurement:
        picks.measurement === null ? null : minted(picks.measurement),
      ...(picks.measurements === undefined
        ? {}
        : {
            measurements: new Map(
              [...picks.measurements].map(([id, t]) => [id, minted(t)]),
            ),
          }),
    };
  }

  /** Where the device view reads code `levelId`: its fit, at the pose
   *  `codeFitPose` picks from the visit's kept sightings of it (the
   *  loop's midpoint, or the latest), else at the creator's own sighting.
   *  Null without a device fit or any sighting of the code. */
  function deviceFitFor(
    device: DeviceView | null,
    levelId: string,
    picks: VisitAlignmentPicks,
    hand: CodeSighting | null,
    alignmentInfo = deps.alignmentInfo(),
  ): NonNullable<CodePositionSettleInput["deviceFit"]> | null {
    if (device === null || device.fit === null) return null;
    const kept = codeFitSightings(picks.sightings, levelId);
    const seen =
      kept.length > 0 || hand?.levelId !== levelId
        ? kept
        : [{ atMs: Number.NaN, odomPose: hand.odomPose }];
    const at = codeFitPose(seen, device.fit.fixes);
    return at === null
      ? null
      : {
          alignment: device.fit.alignment,
          codeOdomPose: at.pose,
          alignmentInfo,
          quality: device.quality,
        };
  }

  /** One stored code's spot judgement in the visit; null when the code has
   *  no saved pose or the visit kept no sighting of it. */
  function judgeCodeAtSpots(
    code: { id: string; json: string },
    v: SpotVisit,
  ): CodeSpotResult | null {
    const memory = readCodeSpots(code.json);
    const seen = v.picks.sightings.filter(
      (s) => s.sighting.levelId === code.id,
    );
    if (memory === null || seen.length === 0) return null;
    const known = knownSpotsNue(memory, v.zero);
    // Where a move would mint the code, and how reliable that walk is: the
    // keep-or-replace rule's own candidate (`planCodePosition`) - through
    // the visit's device-only fit when votes hold its alignment, and none
    // when that walk cannot judge the code.
    const inHandSighting =
      code.id === v.inHandId ? deps.codes.sighting() : null;
    const fit = deviceFitFor(v.device, code.id, v.picks, inHandSighting);
    const planned = planCodePosition({
      visit: v.visit,
      mintedLevel: code,
      measurement: null,
      sighting: inHandSighting,
      picks: v.picks,
      alignment: v.visitAlignment,
      zero: v.zero,
      endQuality: v.endQuality,
      sizeM: sizeOfSighting(seen.at(-1)?.sighting ?? null),
      ...(fit === null ? {} : { deviceFit: fit }),
    });
    const first = v.device !== null && fit === null ? null : planned;
    const home = known[0]!.pose.position;
    // The clock runs from the current spot's mint. A re-mint at that spot
    // (an improvement) restamps it and so defers the confirmation by up to
    // a day each time (PR #566 review); bounded, as a reliably stored code
    // is kept, not improved. Whether the day should run from the move
    // itself is an owner question (code book M6 follow-ups, #3).
    const mintedAt = Date.parse(memory.current.mintQuality?.mintedAtIso ?? "");
    const { decision, classes } = judgeCodeSpots({
      spots: known,
      sightings: seen.map((s) => spotSightingOf(s, v.end)),
      samples: v.samples,
      candidate:
        first === null
          ? null
          : [home[0] + first.offsetNorthM, home[2] + first.offsetEastM],
      reliable: first !== null && isReliable(first.candidate),
      frameChanged: v.frameChanged,
      previousExpires:
        memory.previous !== null &&
        Number.isFinite(mintedAt) &&
        Date.now() - mintedAt >= MOVE_CONFIRM_AFTER_MS,
    });
    return spotResult(
      decision,
      classes,
      seen.map((s) => s.sighting),
      memory,
    );
  }

  /** Fold one code's spot result into the visit's. */
  function recordSpots(
    out: VisitSpots,
    levelId: string,
    result: CodeSpotResult,
  ): void {
    for (const s of result.excluded) out.excluded.add(s);
    if (result.skipU3) out.skip.add(levelId);
    if (result.decision.kind === "move") {
      out.moves.set(levelId, result.memoryBefore);
    }
    if (
      result.decision.kind === "none" &&
      result.decision.reason === "not-judged"
    ) {
      out.unjudged.add(levelId);
    }
  }

  /** A code's known spots as NUE poses about `zero`: current first. */
  function knownSpotsNue(
    memory: CodeSpotMemory<StoredSpot>,
    zero: LatLong,
  ): { spot: SpotRef; pose: NuePose }[] {
    const nue = (s: StoredSpot): NuePose => {
      const p = objectPoseNue(s.geo, zero);
      return { position: p.positionNue, rotation: p.rotationNue };
    };
    return [
      { spot: { kind: "current" }, pose: nue(memory.current) },
      ...(memory.previous === null
        ? []
        : [
            { spot: { kind: "previous" } as const, pose: nue(memory.previous) },
          ]),
      ...memory.copies.map((c, index) => ({
        spot: { kind: "copy", index } as const,
        pose: nue(c),
      })),
    ];
  }

  /**
   * Move the earlier objects within reach of an improved code with it
   * (`move-with-code.ts`), as edits by id the Finish writes like any move.
   * Earlier means every object of the tour this visit did not place: the
   * hosted ones, a restored draft's, an earlier visit's.
   *
   * - **A station moves whole** (version 3, tour editor plan D17): every
   *   station whose ANCHOR the code takes along moves rigidly with it
   *   (`station-code-move.ts`), in the page's manifest. Its items keep
   *   their local poses; each becomes an edit at exactly the place its
   *   moved station now gives it, so the Finish writes its pose verbatim.
   *   An item this session already moved goes along rigidly instead.
   * - Every object stands in a station (the tour document's station
   *   rule), so nothing moves on its own; a station this visit started is
   *   claimed before (`claimed`): the visit's settle moved it already.
   */
  function moveEarlierWithCode(
    /** The settle's changes so far, which this one joins. */
    batch: SettleBatch,
    visit: number,
    levelId: string,
    beforeJson: string,
    afterJson: string,
    /** Every code's pose before the settle re-minted any (M5c). */
    poseBefore: readonly { levelId: string; geo: QrGeoPose | null }[],
    /** Objects (by id) and stations (by `station:<id>`) another improved
     *  code already took along: skipped, and this code's are added (one
     *  code per object, M5 design review #7). */
    claimed: Set<string>,
    /** Known spots other than the codes' current ones (M6 v5.1): second
     *  prints and the spots automatic moves left. */
    elsewhere: readonly QrGeoPose[] = [],
  ): { id: string; before: QrGeoPose; after: QrGeoPose }[] {
    const from = storedGeo(beforeJson);
    const to = storedGeo(afterJson);
    if (from === null || to === null) return [];
    // The tour's other codes, as they were before this settle: an object
    // nearer one of them stays with it (M4b, `takesAlong`).
    const others = [
      ...poseBefore.flatMap((r) =>
        r.levelId === levelId || r.geo === null ? [] : [r.geo],
      ),
      ...elsewhere,
    ];
    const moved: { id: string; before: QrGeoPose; after: QrGeoPose }[] = [];
    // The objects as they stand BEFORE any station moves: where the code's
    // move starts from, and what the log names as before.
    const entries = batch.objects();
    const homes = moveStationsAlong(batch, from, to, others, claimed, visit);
    /** Where the moved stations' frames put their objects now. */
    const now = new Map(
      batch.objects().map((o) => [o.object.id, o.object.geo]),
    );
    for (const entry of entries) {
      if (standsInVisit(entry, visit)) continue;
      if (claimed.has(entry.object.id)) continue;
      const home = entry.object.station;
      if (home === undefined || !homes.has(home)) continue;
      // Moved with its station's frame (the document's `stationMoved`):
      // rigidly, its local pose kept - an item this page had moved already
      // too. Only logged here.
      const after = now.get(entry.object.id);
      if (after === undefined) continue;
      claimed.add(entry.object.id);
      moved.push({ id: entry.object.id, before: entry.object.geo, after });
    }
    return moved;
  }

  /**
   * Move the stations an improved code takes along, in the tour document
   * (D17, `stationMoved`: each frame moves, its items rigidly with it):
   * the ids of those moved. This visit's own
   * objects in a moved station stay where they are: their spots came from
   * this visit's settle, through the improved code already. One it only
   * turned goes along and keeps its heading, which came from there too.
   */
  function moveStationsAlong(
    batch: SettleBatch,
    from: QrGeoPose,
    to: QrGeoPose,
    others: readonly QrGeoPose[],
    claimed: Set<string>,
    visit: number,
  ): ReadonlySet<string> {
    // The document as it stands, also before any tour file opened: its
    // objects stand in its stations then too, and move with them.
    const manifest = manifestNow(batch.state());
    const none = new Set<string>();
    if (manifest === null) return none;
    const result = moveStationsWithCode(manifest.stations, {
      from,
      to,
      others,
      claimed: new Set(
        [...claimed].flatMap((key) =>
          key.startsWith(STATION_PREFIX)
            ? [key.slice(STATION_PREFIX.length)]
            : [],
        ),
      ),
    });
    if (result.moved.length === 0) return none;
    const movedIds = new Set(result.moved);
    const own = batch
      .objects()
      .filter(
        (o) =>
          o.placed?.placement?.visit === visit &&
          o.object.station !== undefined &&
          movedIds.has(o.object.station),
      );
    for (const station of result.stations) {
      if (!movedIds.has(station.id)) continue;
      batch.moveStation(station.id, station.geo);
      claimed.add(stationKey(station.id));
    }
    const movedNow = new Map(
      batch.objects().map((o) => [o.object.id, o.object.geo]),
    );
    for (const o of own) {
      if (!standsInVisit(o, visit)) {
        const { lat, lon, alt } = movedNow.get(o.object.id) ?? o.object.geo;
        batch.move({ ...o.object, geo: { ...o.object.geo, lat, lon, alt } });
        continue;
      }
      // Points measured before the visit are the station's and move with
      // it; those made from the item stay with the item.
      if (o.placed?.placement?.pointsStay === true) batch.move(o.object);
      else moveWithPoints(batch, o.object);
    }
    return movedIds;
  }

  /** A change's draft writes, a failure said once (as a placement's). */
  function noteUnlanded(change: DocumentChange | null): void {
    void change?.backedUp.then((ok) => {
      if (!ok) deps.draft.warnNoBackup();
    });
  }

  /** The result screen's line about the codes' positions since the last
   *  Finish: one sentence per code, named by the numbering when the tour
   *  has several (M5c; my wording choice). */
  function positionSentence(): string {
    const numbering = deps.codes.numbering();
    const ids = [...new Set(codePositionOutcomes.map((o) => o.levelId))];
    // One code in the tour: the sentence as before. Several: named, even
    // when only one of them decided (M5c review #2).
    if (numbering.length <= 1) {
      return codePositionSentence(codePositionOutcomes);
    }
    return ids
      .map((id) => {
        const line = codePositionSentence(
          codePositionOutcomes.filter((o) => o.levelId === id),
        );
        const index = numbering.indexOf(id);
        return line === "" || index < 0
          ? line
          : `${codeLabel(index, numbering.length)}: ${line}`;
      })
      .filter((line) => line !== "")
      .join(" ");
  }

  /** The size a sighting's code is solved at; the field's without one. */
  function sizeOfSighting(sighting: CodeSighting | null): number {
    return sighting === null ? ctx.activeSizeM : deps.sizeOf(sighting.text);
  }

  /**
   * Copy the settling visit into the page-side log (M3b) while the store
   * still holds it: its walk, and each code it saw through ITS OWN
   * alignment (`visit-log.ts`). The fused path goes through
   * `pathAlignment` - what the visit's objects settled through - so the
   * pins sit on it. A visit settled again (a failed Finish) replaces its
   * entry. The visit is read now; the returned call writes the entry, with
   * the marks of what the document has by then: the stored pose of each
   * code this visit measured or changed, so the summary can grade it by the
   * visit it came from, and the codes it moved.
   */
  function visitLogger(
    visit: number,
    state: ReturnType<typeof arStore.getState>,
    pathAlignment: readonly number[] | null,
    /** Sightings at a second print (M6 v5.1): never a pose of the code. */
    excluded: ReadonlySet<CodeSighting>,
    /** The visit's device-only view when votes hold its alignment: every
     *  code goes through its fit, at the fit's pose, or is not logged. */
    device: DeviceView | null,
    /** The visit's kept sightings (second prints left out). */
    picks: VisitAlignmentPicks,
  ): () => void {
    const codes: { levelId: string; odomPose: CodeSighting["odomPose"] }[] = [];
    // Every code measured in this visit (M4e), not only the code in hand.
    for (const { measurement } of deps.codes.visitCodes(visit)) {
      if (measurement === null || measurement.visit !== visit) continue;
      codes.push({
        levelId: measurement.levelId,
        odomPose: measurement.odomPose,
      });
    }
    // The tour's other stored codes this visit saw (M3a/M3b review #6),
    // then the code in hand last: the log keeps each code's LAST look.
    // Never a sighting at a second print (M5b review #11; M6: the settle's
    // own judgement, `excluded`).
    for (const seen of deps.codes.storedSightings()) {
      if (seen.visit !== visit || excluded.has(seen.sighting)) continue;
      codes.push({
        levelId: seen.sighting.levelId,
        odomPose: seen.sighting.odomPose,
      });
    }
    const sighting = deps.codes.sighting();
    if (sighting !== null && !excluded.has(sighting)) {
      codes.push({ levelId: sighting.levelId, odomPose: sighting.odomPose });
    }
    // Votes hold the visit's alignment: through it every code would sit
    // where a stored code's votes put it, an agreement the visit never
    // measured. Each code is logged through the visit's own device fit,
    // at the pose that fit is read at, or none is.
    if (device !== null) {
      for (const levelId of new Set(codes.map((c) => c.levelId))) {
        const fit = deviceFitFor(device, levelId, picks, null);
        if (fit !== null) codes.push({ levelId, odomPose: fit.codeOdomPose });
      }
    }
    const seen = {
      visitId: newVisitId(deps.pageId, visit),
      atMs: Date.now(),
      gpsPositions: selectGpsPositions(state),
      odometryPositions: selectOdometryPositions(state),
      alignment:
        device === null
          ? selectAlignmentMatrix(state)
          : (device.fit?.alignment ?? null),
      pathAlignment,
      zero: selectZeroReference(state),
      storeAccuracyM: deps.alignmentInfo().gpsAccuracyM ?? null,
      codes,
    };
    return () => {
      const changed = (levelId: string) => {
        const done = appliedCodes.get(levelId);
        return done?.visit === visit ? done.plan.decision.kind : null;
      };
      const ids = [...new Set(codes.map((c) => c.levelId))];
      const entry = buildVisitLogEntry({
        ...seen,
        saved: ids.flatMap((levelId) => {
          const settled =
            changed(levelId) !== null || deps.codes.measuredIn(levelId, visit);
          const geo = storedGeo(deps.codes.savedText(levelId) ?? "");
          return settled && geo !== null ? [{ levelId, geo }] : [];
        }),
        // The move boundary: the codes this visit moved to a new
        // spot, or the spot rule back to an earlier one. An improved
        // position is none: every visit saw that one poster.
        moved: ids.filter((levelId) => {
          const spot = spotDecisions.get(levelId);
          return (
            changed(levelId) === "move" ||
            (spot?.visit === visit && spot.result.decision.kind === "undo")
          );
        }),
      });
      // A visit with no fix and no code has nothing to show or to combine.
      if (entry.gps.length === 0 && entry.codes.length === 0) return;
      deps.draft.recordVisit(entry);
    };
  }

  /**
   * The summary after Finish (M3b): every visit of this tour in the log,
   * each code's stored pose (the level in hand, then the tour's others),
   * and the objects the zip now carries. A summary that cannot be built
   * hides rather than failing the Finish that already succeeded.
   */
  function showSummary(): void {
    const summary = deps.summary;
    if (summary === undefined) return;
    try {
      summary.show(
        buildSummaryModel({
          visits: deps.visitLog.entries(),
          // One numbering for every label (M5b): the summary's "Code N".
          references: byNumbering(
            deps.codes.references(),
            deps.codes.numbering(),
          ),
          objects: ctx.tourDocument.objects().map((o) => o.object),
        }),
      );
    } catch {
      summary.hide();
    }
  }

  /** `references` in the numbering's order; one it does not list keeps
   *  its place after them. */
  function byNumbering<T extends { levelId: string }>(
    references: readonly T[],
    numbering: readonly string[],
  ): T[] {
    const rank = (id: string): number => {
      const i = numbering.indexOf(id);
      return i < 0 ? numbering.length : i;
    };
    return [...references].sort((a, b) => rank(a.levelId) - rank(b.levelId));
  }

  /** Forget the settle of `visit` if it is still the running visit, so
   *  its session end settles it again (with everything placed since). */
  function unsettleRunningVisit(
    visit: number | null,
    zipWritten = false,
  ): void {
    if (visit !== null && visit === ctx.arSessionGeneration) {
      if (zipWritten && visitSettles.has(visit)) zipView = settledView;
      visitSettles.delete(visit);
      deps.withdrawUndo?.(visit);
    }
  }

  /**
   * Log a settle into the troubleshooting recording: the visit's own, or
   * a late arrival's through its visit's record - so a replay finds every
   * settled geo, whenever it was settled.
   */
  function logSettle(
    visit: number,
    trigger: "visit-end" | "finish" | "late-arrival",
    record: VisitSettleRecord,
    objects: readonly ({ object: TourObject } & SettleChoice)[],
    level: { id: string; json: string } | null,
    levelAlignment: number[] | null,
    levels: readonly { id: string; json: string; alignment: number[] }[],
    /** Every code-position decision of this settle (M5c); the first is
     *  also logged as `codePosition` for older readers. */
    codePositions: readonly NonNullable<
      Parameters<typeof visitSettled>[0]["codePosition"]
    >[] = [],
    waits = false,
  ): void {
    // Every automatic code-spot decision since the last log.
    const codeSpots = spotsToLog;
    spotsToLog = [];
    arStore.dispatch(
      visitSettled({
        ...(waits ? { waits: true as const } : {}),
        ...(codeSpots.length === 0 ? {} : { codeSpots }),
        ...(codePositions.length === 0
          ? {}
          : { codePosition: codePositions[0], codePositions }),
        arVisitIndex: visit,
        atMs: Date.now(),
        trigger,
        basis: record.basis,
        visitAlignment: record.visitAlignment,
        usedAlignment: record.alignment,
        sighting: record.sighting,
        // Each object's own choice (D33): its alignment, and why.
        objects: objects.map(({ object, basis, alignment, refused }) => ({
          id: object.id,
          geo: object.geo,
          ...stationPointsOf(object),
          basis,
          usedAlignment: alignment,
          refusedCorrection: refused,
        })),
        levelAlignment,
        level,
        ...(levels.length === 0 ? {} : { levels }),
        referenceLevel: record.referenceLevel,
        zero: record.zero,
        refusedCorrection: record.refused,
      }),
    );
  }

  return {
    settleVisit,
    record: (visit) => visitSettles.get(visit),
    lateArrival,
    settleLate,
    unsettle: unsettleRunningVisit,
    refusalLead,
    judgeRefusal: () => {
      judgeRefusal();
    },
    judgeOnNewFix: () => {
      const count = selectGpsPositions(arStore.getState()).length;
      const visit = ctx.arSessionGeneration;
      if (judgedAt?.visit === visit && judgedAt.count === count) return;
      judgedAt = { visit, count };
      judgeRefusal();
    },
    placeEarlierObjects,
    sightingForEdits,
    positionSentence,
    afterFinish: () => {
      codePositionOutcomes = [];
      finishes += 1;
    },
    showSummary,
    endVisit: () => {
      liveRefusal = null;
      spotsToLog = [];
    },
    reset: () => {
      codePositionOutcomes = [];
      zipView = null;
      appliedCodes.clear();
      spotDecisions.clear();
      spotsToLog = [];
      finishes = 0;
    },
    finishesWritten: () => finishes,
    settleUndone: (visit) => {
      // The codes the Undo put back: those the settle changed by itself.
      const back = (levelId: string) => {
        const done = appliedCodes.get(levelId);
        return done?.visit === visit && !done.reapplied;
      };
      // The visit's log too: it saw the codes, and moved or saved none of
      // those put back.
      const visitId = newVisitId(deps.pageId, visit);
      const entry = deps.visitLog.entries().find((e) => e.visitId === visitId);
      if (entry !== undefined) {
        deps.draft.recordVisit({
          ...entry,
          codes: entry.codes.map((c) =>
            back(c.levelId) ? { levelId: c.levelId, geo: c.geo } : c,
          ),
        });
      }
      codePositionOutcomes = codePositionOutcomes.filter(
        (o) => o.visit !== visit || !back(o.levelId),
      );
    },
  };
}
