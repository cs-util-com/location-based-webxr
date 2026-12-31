/**
 * The fingers on the selected item in AR: a layer over the scene that reads
 * them, shows the item where they take it, draws its controls and writes
 * what they did once they let go. It is there while an item is selected and
 * its sheet is closed; a tap picks through it.
 *
 * It wires what the other modules of this folder do: `ar-gesture.ts` the
 * maths, `ar-gesture-write.ts` the writing, `ar-controls.ts` the drawing.
 *
 * @see ar-gesture-layer.ts.md
 */
import { createLogger } from "gps-plus-slam-app-framework/utils/logger";
import { Group, Matrix4, Vector3, type Camera, type Object3D } from "three";

import type { ArGestureLayer, ArGestureLayerHost } from "../ar-gesture-host.js";
import {
  creatorSelectionActions,
  selectCreatorFingers,
  selectCreatorSelected,
  selectCreatorSheet,
} from "../creator-selection-slice.js";
import type { ScreenPoint, WorldPoint } from "../editor3d/gizmo-maths.js";
import { cutAtGround } from "../ground-cut.js";
import {
  deepestM,
  LEAST_OVER,
  LEAST_OVER_M,
} from "../placement/item-ground.js";
import { STATION_PREFIX } from "../station-key.js";
import { gestureTimed } from "../tour-authoring-actions.js";
import {
  createArControls,
  drawControlPictures,
  type ArControls,
} from "./ar-controls.js";
import { createArEditCommands } from "./ar-edit-commands.js";
import {
  editedPose,
  gestureStep,
  NO_STEP,
  type ArEdit,
  type ArEditKind,
  type ArItemPose,
  type GestureEvent,
  type GestureStep,
} from "./ar-gesture.js";
import { gestureAddress } from "./ar-gesture-address.js";
import layerCss from "./ar-gesture-layer.css?inline";
import { hasEdit, nextHint, valueText } from "./ar-gesture-words.js";
import { createArGestureWriter } from "./ar-gesture-write.js";
import {
  AR_GROUND,
  groundAround,
  groundBelow,
  heightOn,
  searchGround,
  type Ground,
} from "./ar-ground.js";
import {
  createHeldItem,
  shapeOf,
  type DrawnShape,
  type StandsAt,
} from "./ar-held-item.js";
import { itemIn } from "../selection-mark.js";
import { arItemOf, overGround, type ArItem } from "./ar-item.js";
import { listenToFingers } from "./ar-pointers.js";
import type { ArView } from "./ar-view.js";

const log = createLogger("ar-gesture-layer");

/** Between gestures the ground under the item is looked for this often (s):
 *  the mesh grows as the phone looks around. One look is up to 16 raycasts
 *  over the whole mesh, one per frame while the item only rests. */
const GROUND_EVERY_S = 0.5;

/** A look at the ground begins again for an item that moved farther than
 *  this meanwhile (m): what is under it may be another surface. */
const SAME_SPOT_M = 0.05;

/** A place on the level. */
interface Spot {
  readonly x: number;
  readonly z: number;
}

/** Whether `a` and `b` are near enough to have the same ground. */
const sameSpot = (a: Spot, b: Spot): boolean =>
  Math.hypot(a.x - b.x, a.z - b.z) <= SAME_SPOT_M;

/** The gestures' axes (x east, y up, z south) in the odometry's (x north,
 *  y up, z east). */
const AXES = new Matrix4().makeRotationY(-Math.PI / 2);

/** The item at hand. */
interface AtHand {
  readonly id: string;
  item: ArItem;
  ground: Ground;
  /** The grounds that were seen under it, where it stood then, the last one
   *  first: an Undo puts it back over one, maybe out of sight. */
  seen: readonly (Spot & Ground)[];
  shape: DrawnShape;
  /** When its ground is looked for next, on the layer's clock. */
  groundDueS: number;
  /** A look that is on, one question per frame. */
  search: {
    readonly foot: WorldPoint;
    readonly steps: Generator<undefined, Ground>;
  } | null;
  /** It was moved: its next look is done in one frame, so that the finger
   *  that comes down next finds the ground there. */
  moved: boolean;
}

/** What is drawn into one session's scene. */
interface Stage {
  readonly group: Object3D;
  readonly axes: Group;
  readonly controls: ArControls;
}

/** How small an item may get where it stands (`liftM` under 0: in the
 *  ground), as a share of its size: enough of it stays over the ground. It
 *  shrinks towards its pose, and the ground stays. */
function leastShare({ heightM, edgeM }: DrawnShape, liftM: number): number {
  if (liftM >= 0) return 0;
  const groundM = edgeM - liftM;
  const topM = edgeM + heightM;
  const share = Math.max(
    groundM / (topM - LEAST_OVER * heightM),
    (groundM + LEAST_OVER_M) / topM,
  );
  return Math.min(1, share);
}

function addStyles(doc: Document): void {
  if (doc.head.querySelector("style[data-ar-gestures]") !== null) return;
  const style = doc.createElement("style");
  style.dataset["arGestures"] = "";
  style.textContent = layerCss;
  doc.head.append(style);
}

/** The value `share` of the way through `sorted`. */
const quantile = (sorted: readonly number[], share: number): number =>
  sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))] ?? 0;

const rounded = (ms: number): number => Math.round(ms * 10) / 10;

export function createArGestureLayer(host: ArGestureLayerHost): ArGestureLayer {
  const { ctx } = host;
  const { store } = ctx;
  const { params, ignored } = gestureAddress(host.search);
  if (ignored.length > 0) log.warn("Not known in the address:", ignored);

  const commands = createArEditCommands({
    ctx,
    log: host.log,
    report: ({ text }) => {
      host.say(text);
    },
    written: host.sayWritten,
    changed: host.changed,
    pictureKept: host.pictureKept,
    offerUndo: host.offerUndo,
  });
  const write = createArGestureWriter({ host, commands });

  // --- on the page ----------------------------------------------------------

  const doc = host.root.ownerDocument;
  addStyles(doc);
  const el = doc.createElement("div");
  el.className = "ar-gestures";
  el.dataset["testid"] = "ar-gestures";
  el.hidden = true;
  const line = (name: string): HTMLElement => {
    const p = doc.createElement("p");
    p.className = `ar-gestures-${name}`;
    p.dataset["testid"] = `ar-gestures-${name}`;
    el.append(p);
    return p;
  };
  const hint = line("hint");
  const value = line("value");
  host.root.append(el);
  // The layer picks by itself; the session's own tap would pick once more.
  el.addEventListener("beforexrselect", (event) => {
    event.preventDefault();
  });
  const setText = (node: HTMLElement, text: string): void => {
    if (node.textContent !== text) node.textContent = text;
  };

  // --- what it works on -----------------------------------------------------

  let hand: AtHand | null = null;
  let stage: Stage | null = null;
  let view: ArView | null = null;
  let step: GestureStep = NO_STEP;
  let clockS = 0;
  const held = createHeldItem();
  /** The frames of the gesture that is on (ms each). */
  let timing: { readonly kind: ArEditKind; readonly ms: number[] } | null =
    null;

  /** The item the fingers may take now, or null. */
  function wanted(): { readonly id: string; readonly item: ArItem } | null {
    const state = store.getState();
    const id = selectCreatorSelected(state);
    if (
      id === null ||
      id.startsWith(STATION_PREFIX) ||
      selectCreatorSheet(state) !== "closed"
    ) {
      return null;
    }
    const drawn = host.drawn(id);
    const item = drawn === null ? null : arItemOf(drawn);
    return item === null ? null : { id, item };
  }

  const groundOf = ({ ground, shape }: AtHand) => ({
    groundY: ground.y,
    edgeM: shape.edgeM,
  });
  /** Whether it can be pushed into the ground here: a guessed one would cut
   *  it in the air. */
  const sinks = ({ item, ground }: AtHand): boolean =>
    item.sinks && !ground.guessed;
  const storedPose = (now: AtHand): ArItemPose =>
    overGround(now.item, groundOf(now));

  /** What a finger changes now, of what the item has; null: it is shown
   *  where it stands. */
  function tried(
    now: AtHand,
  ): { readonly kind: ArEditKind; readonly pose: ArItemPose } | null {
    const { changing: kind, pose } = step;
    if (kind === null || pose === null || !hasEdit(now.item, kind)) return null;
    return { kind, pose };
  }

  function tellHeld(isHeld: boolean): void {
    if (selectCreatorFingers(store.getState()).held === isHeld) return;
    store.dispatch(creatorSelectionActions.itemHeld({ held: isHeld }));
  }

  function endTiming(): void {
    if (timing === null) return;
    const { kind, ms } = timing;
    timing = null;
    const sorted = [...ms].sort((a, b) => a - b);
    host.log(
      gestureTimed({
        kind,
        frames: ms.length,
        medianMs: rounded(quantile(sorted, 0.5)),
        p95Ms: rounded(quantile(sorted, 0.95)),
        longestMs: rounded(sorted.at(-1) ?? 0),
        arVisitIndex: ctx.arSessionGeneration,
        atMs: Date.now(),
      }),
    );
  }

  /** The gesture that is on ends here, unwritten: the item is back where the
   *  tour has it, and the fingers still down do nothing more. */
  function dropGesture(): void {
    step = NO_STEP;
    putBack();
    endTiming();
    tellHeld(false);
  }

  function letGo(): void {
    if (hand === null) return;
    dropGesture();
    hand = null;
    el.hidden = true;
    if (stage !== null) stage.axes.visible = false;
    if (selectCreatorFingers(store.getState()).ready) {
      store.dispatch(creatorSelectionActions.fingersReady({ ready: false }));
    }
  }

  // --- the fingers ----------------------------------------------------------

  function standsAt(now: AtHand, pose: ArItemPose): StandsAt {
    const { x, z, liftM, headingDeg, sizeM } = pose;
    const y = now.ground.y + liftM - now.shape.edgeM;
    return { foot: { x, y, z }, headingDeg, sizeM };
  }

  /** The drawing that is cut where a finger pushes it, not where the tour
   *  has it. */
  let pushed: Object3D | null = null;

  /** The item is shown where the tour has it, and cut there. */
  function putBack(): void {
    held.release();
    cutAsStored();
  }

  function cutAsStored(): void {
    if (pushed !== null) {
      cutAtGround(pushed, hand?.item.groundM ?? null, "faint");
    }
    pushed = null;
  }

  /** The item was written where it is shown: that drawing stays until the
   *  page has the new one. */
  function leave(): void {
    held.leave();
    pushed = null;
  }

  /** Shows the item at `pose`, `higherM` higher for a ground that is, or where
   *  it stands with null. */
  function showAt(now: AtHand, pose: ArItemPose | null, higherM = 0): void {
    const root = pose === null ? null : host.rootOf(now.id);
    if (pose === null || root === null || stage === null) {
      putBack();
      return;
    }
    const stored = storedPose(now);
    const to = { ...pose, liftM: pose.liftM + higherM };
    held.show(root, stage.group, standsAt(now, stored), standsAt(now, to));
    if (pose.liftM === stored.liftM) {
      cutAsStored();
      return;
    }
    const { edgeM, scale } = now.shape;
    pushed = itemIn(root);
    cutAtGround(
      pushed,
      pose.liftM < 0 ? (edgeM - pose.liftM) / scale : null,
      "faint",
    );
  }

  /** How much higher the ground is where a move put an item that stands in
   *  it; 0 for any other, and where nothing shows it. */
  function risesM(now: AtHand, edit: ArEdit): number {
    if (edit.kind !== "move" || now.item.groundM === null || view === null) {
      return 0;
    }
    const { y } = now.ground;
    const there = groundAround({
      ...{ view, spot: { x: edit.x, y, z: edit.z } },
      ...{ surfaceAt: host.surfaceAt, maxLiftM: params.maxLiftM },
    });
    return there === null ? 0 : there - y;
  }

  function writeEdit(now: AtHand, edit: ArEdit): void {
    if (!hasEdit(now.item, edit.kind)) return;
    // Shown there first: the page may draw the item anew in the call.
    const higherM = risesM(now, edit);
    showAt(now, editedPose(storedPose(now), edit), higherM);
    const { scale } = now.shape;
    const ground = { ...groundOf(now), scale, risesM: higherM };
    const outcome = write(now.id, edit, ground);
    if (outcome === "written") {
      leave();
      now.moved = true;
      now.item = wanted()?.item ?? now.item;
      // A second finger may go on from here before the next look.
      doubtGround(now);
      store.dispatch(creatorSelectionActions.gestureUsed({ kind: edit.kind }));
      return;
    }
    if (outcome === "unchanged") {
      putBack();
      return;
    }
    // The page draws it anew where it asks about it, and again with the
    // answer.
    if (outcome === "asking") leave();
    dropGesture();
  }

  function send(event: GestureEvent): void {
    const now = hand;
    if (now === null || view === null) return;
    const { item, ground, shape } = now;
    const pose = storedPose(now);
    const { min, max } = item.sizeBounds;
    const selected = {
      pose,
      sizeBounds: {
        min: Math.max(min, item.sizeM * leastShare(shape, pose.liftM)),
        max,
      },
      ...(sinks(now) && { minLiftM: -deepestM(shape.heightM) }),
    };
    const next = gestureStep(
      step.state,
      event,
      { view, groundY: ground.y, selected },
      params,
    );
    step = next;
    if (next.changing !== timing?.kind) endTiming();
    if (next.edit !== null) writeEdit(now, next.edit);
    if (next.tap !== null) host.select(next.tap.itemId);
    // The tap may have taken another item, or none.
    if (hand === now) layOut(now);
  }

  const itemAt = (at: ScreenPoint): string | null =>
    view === null
      ? null
      : host.pick({
          x: (at.x / view.widthPx) * 2 - 1,
          y: 1 - (at.y / view.heightPx) * 2,
        });

  const fingers = listenToFingers({
    root: el,
    send,
    targetAt: (at) =>
      view === null || stage === null
        ? { part: null, itemId: null }
        : stage.controls.targetAt(view, at, itemAt),
  });

  // --- each frame -----------------------------------------------------------

  function stageIn(group: Object3D): Stage {
    if (stage?.group === group) return stage;
    dropStage();
    const axes = new Group();
    axes.name = "ar-gestures";
    axes.applyMatrix4(AXES);
    group.add(axes);
    const controls = createArControls(axes, drawControlPictures());
    stage = { group, axes, controls };
    return stage;
  }

  function dropStage(): void {
    stage?.controls.dispose();
    stage?.group.remove(stage.axes);
    stage = null;
  }

  function readView(camera: Camera, group: Object3D): ArView {
    group.updateWorldMatrix(true, false);
    const local = new Matrix4()
      .fromArray(group.matrixWorld.toArray())
      .multiply(AXES);
    const eye = new Vector3()
      .setFromMatrixPosition(camera.matrixWorld)
      .applyMatrix4(local.clone().invert());
    return {
      viewProjection: new Matrix4()
        .copy(camera.projectionMatrix)
        .multiply(new Matrix4().copy(camera.matrixWorld).invert())
        .multiply(local)
        .toArray(),
      eye: { x: eye.x, y: eye.y, z: eye.z },
      widthPx: el.clientWidth,
      heightPx: el.clientHeight,
    };
  }

  /** The ground under the item, and how far it reaches; never while a finger
   *  is down, so that nothing jumps under it. */
  function lookAround(now: AtHand, from: ArView, last: Ground | null): void {
    const { foot, sizeM } = now.item;
    now.shape = shapeOf(host.rootOf(now.id), sizeM);
    const { edgeM } = now.shape;
    found(
      now,
      groundInTour(now) ??
        groundBelow({
          ...{ view: from, foot, edgeM, last },
          ...{ surfaceAt: host.surfaceAt, maxLiftM: params.maxLiftM },
        }),
    );
  }

  /** The ground of an item that stands in it: the tour says where, whatever
   *  the mesh shows now, so that its depth stays what it was. */
  function groundInTour({ item, shape }: AtHand): Ground | null {
    const { foot, groundM } = item;
    if (groundM === null) return null;
    return { y: foot.y + groundM * shape.scale, guessed: false };
  }

  /** The ground that was seen where the item stands. */
  const seenHere = ({ seen, item }: AtHand) =>
    seen.find((s) => sameSpot(s, item.foot));

  function found(now: AtHand, ground: Ground): void {
    now.ground = ground;
    const before = seenHere(now);
    // Many small moves must not carry it along.
    const { x, z } = before ?? now.item.foot;
    now.seen = [
      // The mesh's height seen here stays where the record tells the ground.
      ...(ground.guessed
        ? []
        : [{ x, z, ...ground, meshY: ground.meshY ?? before?.meshY }]),
      ...now.seen.filter((s) => s !== before),
    ];
    now.shape = shapeOf(host.rootOf(now.id), now.item.sizeM);
    now.groundDueS = clockS + GROUND_EVERY_S;
    now.search = null;
    now.moved = false;
  }

  /** Whoever moved the item: what was seen where it stood says nothing about
   *  where it stands, unless it stood there before. */
  function doubtGround(now: AtHand): void {
    const known = seenHere(now);
    // Looked for at once: the next "Move to the ring" may come soon.
    if (known === undefined && !now.ground.guessed) now.groundDueS = clockS;
    now.ground = known ?? { ...now.ground, guessed: true };
  }

  /** The look at the ground of an item no finger is on. */
  function keepLooking(now: AtHand, from: ArView): void {
    doubtGround(now);
    if (now.moved) {
      lookAround(now, from, now.ground);
      return;
    }
    const known = groundInTour(now);
    if (known !== null) {
      now.search = null;
      // Drawn at each settling alignment, and measured with the rest.
      if (clockS < now.groundDueS) now.ground = known;
      else found(now, known);
      return;
    }
    if (now.search === null && clockS < now.groundDueS) return;
    const { foot } = now.item;
    const begun = now.search?.foot ?? foot;
    if (!sameSpot(foot, begun)) {
      now.search = null;
    }
    now.search ??= {
      foot,
      steps: searchGround({
        view: () => view ?? from,
        foot: () => now.item.foot,
        surfaceAt: host.surfaceAt,
        last: now.ground,
        edgeM: now.shape.edgeM,
        maxLiftM: params.maxLiftM,
      }),
    };
    const next = now.search.steps.next();
    if (next.done === true) found(now, next.value);
  }

  function take(
    { id, item }: { readonly id: string; readonly item: ArItem },
    from: ArView,
  ): AtHand {
    const taken: AtHand = {
      ...{ id, item, groundDueS: 0 },
      ground: { y: item.foot.y, guessed: false },
      seen: [],
      shape: shapeOf(null, item.sizeM),
      ...{ search: null, moved: false },
    };
    lookAround(taken, from, null);
    store.dispatch(creatorSelectionActions.fingersReady({ ready: true }));
    return taken;
  }

  function layOut(now: AtHand): void {
    if (stage === null || view === null) return;
    const { item, ground, shape } = now;
    const trying = tried(now);
    const stored = storedPose(now);
    const shown = trying?.pose ?? stored;
    const by = shown.sizeM / stored.sizeM;
    stage.controls.layOut(view, {
      ...{ stored, shown, changing: trying?.kind ?? null },
      groundY: ground.y,
      shape: {
        halfWidthM: shape.halfWidthM * by,
        heightM: shape.heightM * by,
      },
      ...{ turns: item.turns, sizes: item.sizes, lifts: item.lifts },
    });
  }

  function drawWords(now: AtHand, from: ArView, controls: ArControls): void {
    const trying = tried(now);
    const start = controls.from();
    const at = controls.labelAt(from);
    const shown = trying !== null && start !== null && at !== null;
    setText(
      value,
      shown ? valueText(trying.kind, from, start, trying.pose) : "",
    );
    if (shown) {
      value.style.left = `${at.x}px`;
      value.style.top = `${at.y}px`;
    }
    const { used } = selectCreatorFingers(store.getState());
    const able = { ...now.item, sinks: sinks(now) };
    setText(hint, trying === null ? nextHint(able, used) : "");
  }

  function frame(dtS: number): void {
    clockS += dtS;
    const camera = host.camera();
    const group = host.worldGroup();
    const next = camera === null || group === null ? null : wanted();
    if (next === null || camera === null || group === null) {
      letGo();
      return;
    }
    if (hand !== null && hand.id !== next.id) letGo();
    // The layer has no size while it is hidden.
    el.hidden = false;
    const { axes, controls } = stageIn(group);
    view = readView(camera, group);
    hand ??= take(next, view);
    hand.item = next.item;
    if (step.state.ids.length === 0) keepLooking(hand, view);
    else hand.search = null;
    fingers.flush();
    // The frame's fingers may have let it go.
    if (hand === null) return;
    axes.visible = true;
    const trying = tried(hand);
    tellHeld(trying !== null);
    if (timing !== null && timing.kind !== trying?.kind) endTiming();
    if (trying !== null) {
      timing ??= { kind: trying.kind, ms: [] };
      timing.ms.push(dtS * 1000);
    }
    showAt(hand, trying?.pose ?? null);
    layOut(hand);
    controls.draw(view);
    drawWords(hand, view, controls);
  }

  return {
    follow() {
      if (hand === null) return;
      const next = wanted();
      if (next?.id !== hand.id) letGo();
      else hand.item = next.item;
    },
    frame,
    heightAtRing(id, ringY, ringUp) {
      if (hand?.id !== id || hand.item.groundM !== null) return null;
      // A wall's spot is the item's own.
      if (ringUp < AR_GROUND.leastUp) return null;
      return heightOn(ringY, hand.item, hand.shape.edgeM, hand.ground);
    },
    end() {
      letGo();
      dropStage();
      view = null;
    },
  };
}
