/**
 * Placing an item of any kind, or a photo, in AR: the gate a placement
 * needs, a short text's form, the photo's capture, and the troubleshooting
 * recording's record of each placement.
 *
 * @see creator-placement.ts.md
 */

import type { QrGeoPose } from "gps-plus-slam-app-framework/ar/qr/qr-gps-vote";
import { FINISH_RUNS_WAIT, refusedByFinish } from "./finish-status.js";
import type { CapturedCameraFrame } from "gps-plus-slam-app-framework/ar/captured-camera-frame";
import {
  MIN_ALIGNMENT_SAMPLES,
  type MintAlignmentInfo,
} from "gps-plus-slam-app-framework/ar/qr/qr-mint-level";
import type {
  TourObject,
  TourPicture,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import { tourBlockAssetIds } from "gps-plus-slam-app-framework/ar/tour-kinds";
import type { LatLong, Matrix4 } from "gps-plus-slam-app-framework/core";
import {
  selectAlignmentMatrix,
  selectZeroReference,
} from "gps-plus-slam-app-framework/state";
import { createLogger } from "gps-plus-slam-app-framework/utils/logger";
import { Vector3 } from "three";
import type { ArAddHost, UnplacedItem } from "./ar-add-host.js";
import { mintPhoto, newObjectId, standingGeo } from "./content-placement.js";
import type { CreatorAlignmentPicks } from "./creator-alignment-picks.js";
import type { DocumentChange } from "./creator-document.js";
import type { CreatorDraft } from "./creator-draft.js";
import type { CreatorPreviews } from "./creator-previews.js";
import type { UndoOffer } from "./creator-undo.js";
import { DRAFT_BEING_READ, DRAFT_EDIT_WAITS_IN_AR } from "./draft-edit-gate.js";
import {
  blockLabel,
  KIND_EDIT,
  kindWithArticle,
  type KindEditRow,
} from "./kinds/edit-kinds.js";
import { NOT_BACKED_UP, type ObjectEditing } from "./object-editing.js";
import { usablePhotoFrame } from "./photo-frame.js";
import { turnsWithPose } from "./placement/placement-rows.js";
import {
  PIN_DESCRIPTION_MAX_CHARS,
  PIN_DESCRIPTION_TOO_LONG,
  PIN_TEXT_TOO_LONG,
  pinDescriptionTooLong,
  pinTextTooLong,
  wirePinTextCounter,
  wireTextCounter,
} from "./pin-text.js";
import type { TourViewerSeams } from "./seams.js";
import { objectPlaced } from "./tour-authoring-actions.js";
import { placeRefusal } from "./tour-document.js";
import { selectDraftUndecided } from "./tour-draft-slice.js";
import type {
  ArController,
  TourViewerSession,
  TourViewerStore,
} from "./tour-viewer-session.js";
import { selectManifestStatus } from "./viewer-session-slice.js";
import {
  intoOdometry,
  odomNueFromWebXr,
  type NuePose,
} from "./visit-anchoring.js";
import {
  NO_TOUR_PLACING_LOCKED,
  TOUR_BROKEN_PLACING_LOCKED,
  TOUR_LOADING_PLACING_LOCKED,
} from "./qr-author-mode.js";
import { writeArPose } from "./ar-pose-write.js";
import type { SettleAlignmentInput, VisitPlacement } from "./visit-settle.js";
import { inputText } from "./input-text.js";

const logger = createLogger("CreatorPlacement");

/** What the creator is told when the document refuses a placement, by
 *  its reason (`placeRefusal`). */
const PLACE_REFUSED: Readonly<
  Record<NonNullable<ReturnType<typeof placeRefusal>>, string>
> = {
  deleted: "That item was deleted from this tour - nothing was placed.",
  exists: "That item is in the tour already - nothing was placed.",
  "too-far": "That spot is too far from its station - nothing was placed.",
};

/** Said when nothing is under the ring as an item is chosen. */
const NO_SURFACE =
  "Point the phone at a surface until the ring appears, then tap Add again.";

/** What stands in a short text's form: its words and its description. */
type TypedText = readonly [text: string, about: string];
const NO_TEXT: TypedText = ["", ""];

/** Said when an item is chosen as the visit ends. */
const NOT_IN_AR =
  "The camera view is closed. Start creating again, then tap Add.";

/** Said when an item is chosen before the phone knows where it is. */
const NOT_LINED_UP =
  "GPS does not place the phone yet. Walk a few metres outdoors, then tap Add again.";

/** What a sentence calls an item: "pin", "edge hint", "video". */
function kindThing(item: {
  readonly kind: TourObject["kind"];
  readonly view: string;
}): string {
  return item.kind === "shortText"
    ? blockLabel(item).toLowerCase()
    : KIND_EDIT[item.kind].thing;
}

/** What a step of placing `object` is called: `the pin "Gate"`, "a video". */
function stepName(object: TourObject): string {
  return object.kind === "shortText"
    ? `the ${kindThing(object)} "${object.caption}"`
    : kindWithArticle(object.kind);
}

/** What the note says was placed: its kind, by the word of the list it was
 *  chosen from, and a short text's words or a file's name. */
function placedName(object: TourObject): string {
  if (object.kind === "shortText") {
    return `${blockLabel(object)} "${object.caption}"`;
  }
  const row: KindEditRow = KIND_EDIT[object.kind];
  const label = row.add?.label ?? row.label;
  const named = row.add?.file !== undefined && "title" in object;
  return named && object.title !== undefined
    ? `${label} "${object.title}"`
    : label;
}

/** The placement controls, inside `#setup-controls`. */
export interface CreatorPlacementDom {
  /** "Add": its list is `creator-ar-add.ts`'s; here it is enabled, hidden
   *  and shown with the other placement controls. */
  addButton: HTMLButtonElement;
  pinLabel: HTMLInputElement;
  /** The pin text's count beside the field ("12 / 40", `pin-text.ts`),
   *  shown and hidden with it. Absent in the node tests that do not need
   *  it. */
  pinLabelCount?: HTMLElement;
  /** The pin's optional description (a short text's, at most 160
   *  characters), shown, hidden and cleared with the pin's text, and its
   *  count ("12 / 160"). Absent in the node tests that do not need them. */
  pinDescription?: HTMLTextAreaElement;
  pinDescriptionCount?: HTMLElement;
  pinSave: HTMLButtonElement;
  pinCancel: HTMLButtonElement;
  photoButton: HTMLButtonElement;
  /** "New station here": arms the next placement to start its own
   *  station, where the distance alone would put it into a standing one.
   *  Absent in the node tests that do not need it. */
  newStationButton?: Pick<
    HTMLButtonElement,
    "hidden" | "disabled" | "setAttribute" | "addEventListener"
  >;
}

export interface CreatorPlacement {
  /** Placement is allowed now (re-checked at every tap). */
  allowed(): boolean;
  /** Enable the Add and photo buttons, hiding the label input when not. */
  renderButtons(): void;
  /** Open the form for a short text standing in `view`. */
  startText: ArAddHost["startText"];
  /** Place `item` at the ring as it is now, with one Undo, and tell
   *  `placedNow` (`ArAddHost.place` says what it returns). */
  placeNew: ArAddHost["place"];
  /** " · N items placed" for the readout, or "" with none. */
  countLine(): string;
  /** Whether a typed text stands in the form, or is on its way back into it,
   *  and nowhere else. */
  holdsText(): boolean;
  /** A tour closed: the texts typed in it go. */
  reset(): void;
}

export function wireCreatorPlacement(deps: {
  /** An object is selected (object mode): the place buttons step aside
   *  (polish round M3). Absent: never. */
  objectSelected?: () => boolean;
  /** The pin's form opened: a sheet still on its way must not come over it.
   *  Absent: none can. */
  pinFormOpened?: () => void;
  ctx: TourViewerSession;
  arStore: Pick<TourViewerStore, "getState" | "dispatch">;
  arController: Pick<ArController, "getState">;
  seams: Pick<
    TourViewerSeams,
    "getArWorldGroup" | "getArPose" | "encodeFrameJpeg"
  >;
  dom: CreatorPlacementDom;
  alignmentPicks: Pick<CreatorAlignmentPicks, "notePlaced" | "noteStation">;
  draft: Pick<CreatorDraft, "warnNoBackup">;
  previews: Pick<CreatorPreviews, "sync">;
  alignmentInfo: () => MintAlignmentInfo;
  /** A code the tour stores voted in this visit: its votes line the
   *  session up where no fix has come. Absent: never. */
  codeVoted?: () => boolean;
  /** The printed size a code text is solved at (M4c-3). */
  sizeOf: (text: string | null) => number;
  /** The settle record of a visit that already settled, if any. */
  settledVisit: (
    visit: number,
  ) => { readonly alignment: number[]; readonly zero: LatLong } | undefined;
  /** A photo minted through a settled visit's record: log it as that
   *  settle's late arrival. */
  lateArrival: (visit: number, photo: TourPicture) => void;
  /** An item that waited for the draft question landed: settle it when its
   *  visit settled meanwhile (`CreatorSettle.settleLate`). */
  settleLate: (visit: number, id: string, placed: QrGeoPose) => void;
  /** Where object `id` went among the stations, for its note ("it starts
   *  Station 3", "in Station 2"; `creator-stations.ts`), or null. Absent:
   *  the note names no station. */
  stationOf?: (id: string) => string | null;
  /** The name of the station object `id` is in ("Station 3"), for a
   *  "New station here" placement's note, or null. */
  stationNameOf?: (id: string) => string | null;
  /** The settle's inputs beside the alignment (the code in hand, its
   *  measurement and sighting, the GPS accuracy): a new pin is drawn
   *  facing north through the alignment the settle would take now.
   *  Absent: no code, the visit's plain alignment. */
  settleInputs?: () => Omit<
    SettleAlignmentInput,
    "visit" | "alignment" | "zero"
  >;
  /** An item was placed in the visit that runs, and nothing else is in the
   *  creator's hands: the page selects it.
   *  Absent: nobody does. */
  placedNow?: (id: string) => void;
  /** The strip's Undo takes this placement back. Absent: none does. */
  offerUndo?: (offer: UndoOffer) => void;
  /** Says how that Undo ended (`ObjectEditing.announceWritten`). */
  sayWritten?: ObjectEditing["announceWritten"];
  render: () => void;
}): CreatorPlacement {
  const { ctx, arStore, arController, seams, dom } = deps;
  const pinCount = dom.pinLabelCount;
  const counter =
    pinCount === undefined ? null : wirePinTextCounter(dom.pinLabel, pinCount);
  const description = dom.pinDescription;
  const descriptionCount = dom.pinDescriptionCount;
  const descriptionCounter =
    description === undefined || descriptionCount === undefined
      ? null
      : wireTextCounter(
          description,
          descriptionCount,
          PIN_DESCRIPTION_MAX_CHARS,
        );

  /** Show or hide the pin's text entry: the field, the description, their
   *  counts and the Save and Cancel buttons. */
  function showLabelInput(shown: boolean): void {
    for (const el of [
      dom.pinLabel,
      pinCount,
      description,
      descriptionCount,
      dom.pinSave,
      dom.pinCancel,
    ]) {
      if (el !== undefined) el.hidden = !shown;
    }
  }

  /** Put `typed` into the pin's text and description, and count them. */
  function fillLabelInput([text, about]: TypedText): void {
    dom.pinLabel.value = text;
    if (description !== undefined) description.value = about;
    counter?.update();
    descriptionCounter?.update();
  }

  function typedText(): TypedText {
    return [dom.pinLabel.value, description?.value ?? ""];
  }

  /** Texts whose item waited and was not made. Here and not in the store: they
   *  are the form's own words on their way back into it, and nobody else reads
   *  them. */
  const unmade: TypedText[] = [];

  /** The first of them into the form, when that is empty. */
  function giveTextBack(): void {
    if (typedText().join("") === "") fillLabelInput(unmade.shift() ?? NO_TEXT);
  }

  /** A photo is being encoded: its button stays disabled until the encode
   *  lands or fails, through every render meanwhile (one photo in flight). */
  let capturing = false;
  /**
   * Placement needs this session's alignment, a live session, and no
   * rebuild in flight. Re-checked at every tap, not only at render. The
   * alignment is lined up by this session's device fixes (solved in - the
   * matrix alone is the identity from the first fix, M4 review #2), or by
   * the votes of a code the tour stores, seen in this visit: indoors no fix
   * may ever come, and the code is where the tour already is. The code in
   * hand is never asked for: a tour builder with no codes places by GPS
   * and tracking alone (field test 2, F5; a print size adopted mid-walk
   * used to grey the buttons for the rest of the loop).
   *
   * And a tour open on this page: only an open tour keeps a draft on this
   * phone, so work placed with none would live in memory alone, and a
   * reload or a crash would lose it. The camera opens the tour from its
   * printed code, which is what the locked panel asks for (`NO_TOUR_PLACING_LOCKED`).
   * The tour is open once its manifest settled, not at the session: only
   * the settle opens the tour document, and work placed before it would
   * land in no tour and be dropped (`TOUR_LOADING_PLACING_LOCKED`). A
   * manifest that cannot be read keeps placing locked for good: that tour
   * keeps no draft and its finish refuses.
   */
  function placementAllowed(): boolean {
    return placingLocked() === null;
  }

  /** Why nothing can be placed now, in words, or null when something can. */
  function placingLocked(): string | null {
    if (ctx.session === null) return NO_TOUR_PLACING_LOCKED;
    const manifest = selectManifestStatus(ctx.store.getState());
    if (manifest === "broken") return TOUR_BROKEN_PLACING_LOCKED;
    if (manifest !== "settled") return TOUR_LOADING_PLACING_LOCKED;
    if (arController.getState().status !== "running") return NOT_IN_AR;
    const finish = refusedByFinish(ctx.tourDocument.state());
    if (finish !== null) return finish;
    const alignment = deps.alignmentInfo();
    const linedUp =
      alignment.hasMatrix &&
      (alignment.sampleCount >= MIN_ALIGNMENT_SAMPLES ||
        deps.codeVoted?.() === true);
    return linedUp ? null : NOT_LINED_UP;
  }

  function renderPlacementButtons(): void {
    const allowed = placementAllowed();
    dom.addButton.disabled = !allowed;
    dom.photoButton.disabled =
      !allowed || ctx.latestFrame === null || capturing;
    // Object mode (polish round M3, B5): placing while an object is
    // selected makes no sense - the object's own actions take the place.
    const objectMode = deps.objectSelected?.() ?? false;
    dom.addButton.hidden = objectMode;
    dom.photoButton.hidden = objectMode;
    const chip = dom.newStationButton;
    if (chip !== undefined) {
      chip.disabled = !allowed;
      chip.hidden = objectMode;
      chip.setAttribute(
        "aria-pressed",
        String(ctx.tourDocument.newStationArmed()),
      );
    }
    if (!allowed || objectMode) hideLabelInput();
  }

  function hideLabelInput(): void {
    showLabelInput(false);
  }

  /** Objects placed on this device that the zip does not carry yet - an
   *  edit or a move of a hosted object is an entry of the document too
   *  (M4), but it was not "placed". */
  function newlyPlaced(): number {
    return ctx.tourDocument.objects().filter((o) => !o.hosted).length;
  }

  /** Put `object` into the tour document and run `placed` once it is in:
   *  at once, or, for one that waits for the draft question, when it lands
   *  (with the arm it took, so the arm stays taken). `placed` gets the
   *  object as the document took it (naming its station, what the recording
   *  logs) and whether it started its own ("New station here" was armed).
   *  One refused (said here) or dropped never runs it, and the arm comes
   *  back to `visit`. `noteMoment` opens its pick when it
   *  lands (a pin's; a photo's opened at the shutter tap); the station it
   *  started takes the same moment. Its draft write is the document's
   *  listener's; one that does not land is said once (`warnNoBackup`).
   *  `dropped` runs for one that waited and is not made.
   *  Null once the document took it, or holds it; else why not. */
  function placeInTour(
    object: TourObject,
    extras: Parameters<TourViewerSession["tourDocument"]["place"]>[1],
    visit: number,
    noteMoment: boolean,
    placed: (
      object: TourObject,
      ownStation: boolean,
      change: DocumentChange,
    ) => void,
    dropped?: () => void,
  ): string | null {
    const armTaken = extras.ownStation === true;
    const noteBefore = ctx.placementNote;
    const what = stepName(object);
    const refusal = placeRefusal(ctx.tourDocument.state(), object);
    const change =
      refusal === null ? ctx.tourDocument.place(object, extras, what) : null;
    if (change === null) {
      giveBackNewStationArm(armTaken, visit);
      return refused(PLACE_REFUSED[refusal ?? "too-far"]);
    }
    // An item made of a file: its file may have found no room long before.
    const ofFile =
      extras.blob === undefined && tourBlockAssetIds(object).length > 0;
    void change.backedUp.then((ok) => {
      if (!ok) deps.draft.warnNoBackup(ofFile);
    });
    /** What follows once the document has it, as `taken`. */
    const follow = (taken: TourObject): void => {
      try {
        notePicks(object.id, visit, noteMoment);
        placed(taken, change.ownStation, change);
      } catch (err) {
        logger.error("What follows a placement threw:", err);
      }
      // Whatever threw: unsettled, the item keeps the tap's place. Nothing in
      // a visit that runs; a photo can land after its visit.
      deps.settleLate(visit, object.id, object.geo);
    };
    // Waiting for the draft question (`draft-edit-gate.ts`): not placed
    // yet, and the question on screen says why - no refusal note.
    if (change.held === true) {
      void change.landed?.then((landed) => {
        if (landed) {
          // The station rule seated it as it landed.
          const seated = ctx.tourDocument
            .objects()
            .find((o) => o.object.id === object.id);
          follow(seated?.object ?? change.object);
          return;
        }
        giveBackNewStationArm(armTaken, visit);
        dropped?.();
        deps.render();
      });
      // The gate asks at the first one that waits only.
      if (ctx.placementNote === noteBefore && placementAllowed()) {
        ctx.placementNote = selectDraftUndecided(ctx.store.getState())
          ? DRAFT_EDIT_WAITS_IN_AR
          : DRAFT_BEING_READ;
      }
      deps.render();
      return null;
    }
    follow(change.object);
    return null;
  }

  /** The moments the settle reads for `id`, placed in AR in `visit`: its
   *  own, now (with `own`), and that of the station it started, if any.
   *  Nothing once the visit ended: its picks are gone. */
  function notePicks(id: string, visit: number, own: boolean): void {
    if (visit !== ctx.arSessionGeneration) return;
    const entry = ctx.tourDocument.entries().find((e) => e.object.id === id);
    if (entry?.placement === undefined) return;
    if (own) deps.alignmentPicks.notePlaced(id);
    const { station } = entry.object;
    if (
      station !== undefined &&
      ctx.tourDocument.stationPlacements().get(station)?.item === id
    ) {
      deps.alignmentPicks.noteStation(station, id);
    }
  }

  /** Take "New station here" for the item being committed now: the
   *  arm goes at once, so one arm starts one station, whatever lands
   *  meanwhile. Whether it was armed. */
  function takeNewStationArm(): boolean {
    const armed = ctx.tourDocument.newStationArmed();
    if (armed) ctx.tourDocument.armNewStation(false);
    return armed;
  }

  /** The item that took the arm was not placed: the arm comes back, so
   *  the creator can try again - only into the visit it was taken in (the
   *  visit's end disarms for good, `creator-setup.ts`). */
  function giveBackNewStationArm(taken: boolean, visit: number): void {
    if (
      taken &&
      visit === ctx.arSessionGeneration &&
      arController.getState().status === "running"
    ) {
      ctx.tourDocument.armNewStation(true);
    }
  }

  function countPlaced(count: number): string {
    return count === 1 ? "1 item placed" : `${String(count)} items placed`;
  }

  function note(text: string): void {
    ctx.placementNote = text;
    deps.render();
  }

  /** `why` nothing was placed, said. */
  function refused(why: string): string {
    note(why);
    return why;
  }

  /** " - it starts Station 3" / " - in Station 2" for a placement's note
   *  (tour editor plan W3, D20, D21), or "". */
  function stationPart(id: string, ownStation: boolean): string {
    if (ownStation) {
      // "New station here": the result in words, the station named.
      const name = deps.stationNameOf?.(id) ?? null;
      return ` - New station started${name === null ? "" : `: ${name}`}`;
    }
    const where = deps.stationOf?.(id) ?? null;
    return where === null ? "" : ` - ${where}`;
  }

  /** The code in view as its last fused evaluation stood - read, never
   *  re-evaluated (an evaluation feeds the motion detector). */
  function codeInView() {
    const text = ctx.lastDetectedText;
    const fused = text === null ? null : (ctx.fusedPose?.last(text) ?? null);
    return text === null || fused === null
      ? null
      : { text, status: fused.status, pose: fused.pose };
  }

  /**
   * The troubleshooting recording's record of a placement: the raw inputs it
   * was computed from, read NOW (at the tap), and the dispatch that records
   * them with the object once the document took it. The two are apart for a
   * placement that waits for the draft question: when it lands, the phone,
   * the alignment and the visit are no longer the tap's. Never dispatched from
   * inside another dispatch, so its recorded position follows what it
   * depends on. Without a recording the store writes nothing, and no slice
   * reads it.
   */
  function placementLog(raw: {
    reticleWorld?: Vector3;
    cameraOdomPose?: CapturedCameraFrame["cameraPose"];
  }): (object: TourObject) => void {
    const group = seams.getArWorldGroup();
    const reticleOdom =
      raw.reticleWorld === undefined || group === null
        ? null
        : group.worldToLocal(raw.reticleWorld.clone());
    const inputs = {
      arVisitIndex: ctx.arSessionGeneration,
      atMs: Date.now(),
      reticleOdomNue:
        reticleOdom === null
          ? null
          : ([reticleOdom.x, reticleOdom.y, reticleOdom.z] as const),
      cameraOdomPose: raw.cameraOdomPose ?? null,
      alignmentMatrix: selectAlignmentMatrix(arStore.getState()),
      arWorldGroupMatrix:
        raw.reticleWorld === undefined || group === null
          ? null
          : group.matrixWorld.toArray(),
      code: codeInView(),
      codeSizeM: deps.sizeOf(ctx.lastDetectedText),
    };
    return (object) => {
      arStore.dispatch(objectPlaced({ object, ...inputs }));
    };
  }

  /** The ring's spot now: in the GPS world, and in the world group's own
   *  frame (odometry-NUE), what the rigid preview and the settle work from;
   *  null with no surface under it. The matrix is read as the placement
   *  record reads it (`toArray`), so the world group's current alignment,
   *  after a refresh like `worldToLocal` does. */
  function ringSpot(): { world: Vector3; local: NuePose | null } | null {
    const reticle = ctx.reticle;
    if (reticle === null || !reticle.isVisible()) return null;
    const world = reticle.getWorldPosition(new Vector3());
    const group = seams.getArWorldGroup();
    group?.updateWorldMatrix(true, false);
    const local =
      group === null
        ? null
        : intoOdometry(
            {
              position: [world.x, world.y, world.z],
              rotation: [0, 0, 0, 1],
            },
            group.matrixWorld.toArray(),
          );
    return { world, local };
  }

  /** The turn (odometry-NUE) with which `item` at `at` faces the creator, or
   *  runs ahead of them (a ground arrow, whose way they show); null for one
   *  that shows no turn, for a pin, whose head turns to the visitor, and
   *  while the phone's place is not known. */
  function towardCreator(
    item: Pick<TourObject, "kind" | "view">,
    at: NuePose,
  ): NuePose["rotation"] | null {
    const isPin = item.kind === "shortText" && item.view === "pin";
    if (isPin || !turnsWithPose(item)) return null;
    const pose = seams.getArPose();
    if (pose === null) return null;
    // Raw WebXR: x east, z south.
    const north = -pose.position.z - at.position[0];
    const east = pose.position.x - at.position[2];
    if (!(Math.hypot(north, east) > 0.01)) return null;
    const ahead = item.kind === "shortText" && item.view === "ground";
    // A drawing's front is its own +z, which without a turn is east.
    const half = Math.atan2(north, east) / 2 + (ahead ? Math.PI / 2 : 0);
    return [0, Math.sin(half), 0, Math.cos(half)];
  }

  /** `object`, standing at `local` in this visit, with its placement: turned
   *  toward the creator with the room, or facing north by the compass. Drawn
   *  through the alignment the settle would take now, whatever it picks. */
  function standing(
    object: TourObject,
    local: NuePose,
  ): { object: TourObject; placement: VisitPlacement } {
    const visit = ctx.arSessionGeneration;
    const rotation = towardCreator(object, local);
    const here: VisitPlacement =
      rotation === null
        ? { visit, local, facing: "geo" }
        : { visit, local: { ...local, rotation }, facing: "room" };
    const written = writeArPose({
      mintedLevel: null,
      measurement: null,
      sighting: null,
      ...deps.settleInputs?.(),
      visit,
      alignment: selectAlignmentMatrix(arStore.getState()),
      zero: selectZeroReference(arStore.getState()),
      object,
      ...(rotation === null ? {} : { placement: here }),
      change: { to: local },
    });
    return {
      object: rotation === null ? object : (written?.object ?? object),
      placement: written?.placement ?? here,
    };
  }

  /** Place `item` at the ring, `liftM` over it; null once the tour took it (or
   *  holds it for the draft question), else why not, said. `noSurface` is said
   *  when nothing is under the ring; `dropped` as for `placeInTour`. */
  function placeAtRing(
    item: UnplacedItem,
    {
      liftM = 0,
      noSurface = NO_SURFACE,
      dropped,
    }: {
      readonly liftM?: number;
      readonly noSurface?: string;
      readonly dropped?: () => void;
    } = {},
  ): string | null {
    const spot = ringSpot();
    if (spot === null) return refused(noSurface);
    const { world, local } = spot;
    const reticleWorld = world.clone();
    world.y += liftM;
    const geo = standingGeo(world, selectZeroReference(arStore.getState()));
    if (geo === null) {
      return refused(
        `No GPS fix yet - the ${kindThing(item)} cannot be placed.`,
      );
    }
    const bare = { ...item, geo } as TourObject;
    const [north, up, east] = local?.position ?? [0, 0, 0];
    const { object, placement } =
      local === null
        ? { object: bare, placement: undefined }
        : standing(bare, { ...local, position: [north, up + liftM, east] });
    const visit = ctx.arSessionGeneration;
    const log = placementLog({ reticleWorld });
    return placeInTour(
      object,
      {
        ownStation: takeNewStationArm(),
        ...(placement === undefined ? {} : { placement }),
      },
      visit,
      true,
      (taken, ownStation, change) => {
        log(taken);
        deps.previews.sync();
        note(
          `${placedName(taken)} placed${stationPart(taken.id, ownStation)} · ${countPlaced(newlyPlaced())}.`,
        );
        if (visit !== ctx.arSessionGeneration) return;
        if (arController.getState().status !== "running") return;
        offerUndo(taken, change);
        if (freeToSelect()) deps.placedNow?.(taken.id);
      },
      dropped,
    );
  }

  /** Whether what was just placed may be selected: nothing else is in the
   *  creator's hands. A file can take seconds to land. By then they may type
   *  into another item's sheet, which would change to this one under them, or
   *  hold an item; and a selection closes the form with the words of a next
   *  short text. */
  function freeToSelect(): boolean {
    const { sheet, fingers } = ctx.store.getState().creatorSelection;
    return dom.pinLabel.hidden !== false && sheet === "closed" && !fingers.held;
  }

  /** The strip's Undo of a placement: the item goes, and with it the station
   *  it started. Not while another step came after it. */
  function offerUndo(object: TourObject, change: DocumentChange): void {
    if (!ctx.tourDocument.isLastStep(change)) return;
    const what = stepName(object);
    deps.offerUndo?.({
      target: `placing ${what}`,
      ofVisit: true,
      run: () => {
        const undone = ctx.tourDocument.undo();
        if (undone.kind !== "undone") {
          if (undone.kind === "refused") note(FINISH_RUNS_WAIT);
          return null;
        }
        ctx.placementNote = null;
        deps.previews.sync();
        deps.render();
        const gone = `Taken back: ${what} is not in the tour any more`;
        return (deps.sayWritten ?? ((writes) => writes))(
          undone.backedUp,
          (ok) => ({
            text: ok ? `${gone}.` : `${gone}, but ${NOT_BACKED_UP}`,
            failed: !ok,
          }),
        );
      },
    });
  }

  /** The view the open form's short text will stand in. */
  let formView = "pin";

  /** Ask for a short text's words: its view is chosen, its place is read at
   *  Save - the creator may still move the phone while typing. An overlay
   *  input, not window.prompt (unavailable in an XR session). */
  function startText(view: string): void {
    ctx.placementNote = null;
    const locked = placingLocked();
    if (locked !== null) {
      note(locked);
      return;
    }
    if (ringSpot() === null) {
      note(NO_SURFACE);
      return;
    }
    formView = view;
    giveTextBack();
    const thing = kindThing({ kind: "shortText", view });
    dom.pinLabel.placeholder = `The ${thing}'s text`;
    dom.pinSave.textContent = `Save the ${thing}`;
    deps.pinFormOpened?.();
    showLabelInput(true);
    dom.pinLabel.focus();
    deps.render();
  }

  dom.pinCancel.addEventListener("click", () => {
    fillLabelInput(NO_TEXT);
    hideLabelInput();
    ctx.placementNote = null;
    deps.render();
  });

  dom.pinSave.addEventListener("click", () => {
    const label = inputText(dom.pinLabel.value).trim();
    const about = inputText(description?.value ?? "").trim();
    const locked = placingLocked();
    if (locked !== null) {
      hideLabelInput();
      note(locked);
      return;
    }
    if (label === "") {
      note("Type the text first.");
      return;
    }
    if (pinTextTooLong(label)) {
      note(PIN_TEXT_TOO_LONG);
      return;
    }
    if (pinDescriptionTooLong(about)) {
      note(PIN_DESCRIPTION_TOO_LONG);
      return;
    }
    const typed = typedText();
    const { generation } = ctx.tourDocument.state();
    // Gone at the tap, so that the same text cannot be saved again while its
    // item waits for the draft question.
    fillLabelInput(NO_TEXT);
    hideLabelInput();
    const why = placeAtRing(
      {
        id: newObjectId(),
        kind: "shortText",
        view: formView,
        createdAtIso: new Date().toISOString(),
        caption: label,
        ...(about === "" ? {} : { description: about }),
      } as UnplacedItem,
      {
        noSurface:
          "No surface under the ring - point the phone at the spot and tap Save again.",
        dropped: () => {
          // Dropped by its tour's close: heard after `reset`.
          if (ctx.tourDocument.state().generation !== generation) return;
          unmade.push(typed);
          giveTextBack();
        },
      },
    );
    if (why === null) return;
    fillLabelInput(typed);
    showLabelInput(true);
    deps.render();
  });

  // "New station here": a toggle, so a second tap disarms it. The arm is
  // the tour document's flag (`newStationArmed`), read by the station line
  // and consumed by the next placement taken.
  dom.newStationButton?.addEventListener("click", () => {
    const armed = !ctx.tourDocument.newStationArmed();
    ctx.tourDocument.armNewStation(armed);
    if (armed) {
      note("The next item starts a new station here.");
      return;
    }
    ctx.placementNote = null;
    deps.render();
  });

  dom.photoButton.addEventListener("click", () => {
    if (capturing) return;
    ctx.placementNote = null;
    const frame = usablePhotoFrame(
      ctx.latestFrame,
      performance.timeOrigin + performance.now(),
    );
    if (!placementAllowed() || frame === null) {
      note("No camera frame yet - try again in a moment.");
      return;
    }
    capturing = true;
    dom.photoButton.disabled = true;
    // "New station here" goes with the photo at its shutter tap: the
    // encode is async, and an arm read when it lands would miss a photo
    // whose visit ended meanwhile, or catch one shot before the arm.
    const ownStation = takeNewStationArm();
    note("Capturing…");
    // The pose of the frame being encoded, not the pose at tap time; the
    // frame is at most PHOTO_FRAME_MAX_AGE_MS old (QR perf plan M4).
    const { cameraPose } = frame;
    // The visit the frame's odometry belongs to, taken at the tap: the
    // encode is async and the session may end meanwhile.
    const visit = ctx.arSessionGeneration;
    const linedUp = () => ({
      alignment: selectAlignmentMatrix(arStore.getState()),
      zero: selectZeroReference(arStore.getState()),
    });
    const atTap = linedUp();
    // Its id now, so its pick opens at the capture (D33), not when the
    // encode lands.
    const photoId = newObjectId();
    deps.alignmentPicks.notePlaced(photoId);
    seams.encodeFrameJpeg(frame.image).then(
      (jpeg) => {
        capturing = false;
        // A visit that settled while this encoded (its session ended, or a
        // Finish ran) has its alignment on record: minted through that, the
        // photo IS settled - and the store's alignment may already belong
        // to no visit at all (the teardown resets it), or to a later one.
        // A visit over without a record (its settle threw): as at the tap.
        const settled = deps.settledVisit(visit);
        const through =
          settled !== undefined
            ? {
                // 16 finite numbers: `visitEndChoice` checked them.
                alignment: settled.alignment as unknown as Matrix4,
                zero: settled.zero,
              }
            : visit === ctx.arSessionGeneration
              ? linedUp()
              : atTap;
        const photo = mintPhoto({
          id: photoId,
          cameraPose,
          alignmentMatrix: through.alignment,
          zero: through.zero,
          imageWidth: jpeg.width,
          imageHeight: jpeg.height,
          nowIso: new Date().toISOString(),
        });
        if (photo === null) {
          giveBackNewStationArm(ownStation, visit);
          note("No usable GPS alignment yet - the photo cannot be placed.");
          return;
        }
        const log = placementLog({ cameraOdomPose: cameraPose });
        placeInTour(
          photo,
          {
            blob: jpeg.blob,
            // The capture pose is RAW WebXR: through the one conversion into
            // the world group's frame, never composed by hand. It faces
            // what the camera saw: the room, not a compass heading.
            placement: {
              visit,
              local: odomNueFromWebXr(cameraPose),
              facing: "room",
            },
            ownStation,
          },
          visit,
          false,
          (object, startedStation) => {
            log(object);
            // Logged as the settle's late arrival, through its record: the
            // photo as the document took it (its own station).
            if (settled !== undefined && object.kind === "picture") {
              deps.lateArrival(visit, object);
            }
            deps.previews.sync();
            // The plane sits at the capture spot, facing back at it: the
            // creator is standing on it and sees it once they step back.
            note(
              `Photo placed${stationPart(photo.id, startedStation)}. Step back a metre to see it · ${countPlaced(newlyPlaced())}.`,
            );
          },
        );
      },
      (err: unknown) => {
        capturing = false;
        giveBackNewStationArm(ownStation, visit);
        note(
          `Capturing failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      },
    );
  });

  return {
    allowed: placementAllowed,
    renderButtons: renderPlacementButtons,
    startText,
    placeNew: (item, liftM = 0) => {
      ctx.placementNote = null;
      const locked = placingLocked();
      return locked === null ? placeAtRing(item, { liftM }) : refused(locked);
    },
    countLine: () =>
      newlyPlaced() > 0 ? ` · ${countPlaced(newlyPlaced())}` : "",
    holdsText: () => unmade.length > 0 || typedText().join("") !== "",
    reset() {
      unmade.length = 0;
      fillLabelInput(NO_TEXT);
    },
  };
}
