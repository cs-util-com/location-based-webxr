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
import { groundBelow, searchGround } from "./ar-ground.js";
import { createHeldItem, shapeOf, type StandsAt } from "./ar-held-item.js";
import { arItemOf, overGround, type ArItem } from "./ar-item.js";
import type { ItemShape } from "./ar-parts.js";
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

/** The gestures' axes (x east, y up, z south) in the odometry's (x north,
 *  y up, z east). */
const AXES = new Matrix4().makeRotationY(-Math.PI / 2);

/** The item at hand. */
interface AtHand {
  readonly id: string;
  item: ArItem;
  groundY: number;
  shape: ItemShape;
  /** When its ground is looked for next, on the layer's clock. */
  groundDueS: number;
  /** A look that is on, one question per frame. */
  search: {
    readonly foot: WorldPoint;
    readonly steps: Generator<undefined, number>;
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

  const storedPose = ({ item, groundY }: AtHand): ArItemPose =>
    overGround(item, groundY);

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
    held.release();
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
    return { foot: { x, y: now.groundY + liftM, z }, headingDeg, sizeM };
  }

  /** Shows the item at `pose`, or where it stands with null. */
  function showAt(now: AtHand, pose: ArItemPose | null): void {
    const root = pose === null ? null : host.rootOf(now.id);
    if (pose === null || root === null || stage === null) {
      held.release();
      return;
    }
    const from = standsAt(now, storedPose(now));
    held.show(root, stage.group, from, standsAt(now, pose));
  }

  function writeEdit(now: AtHand, edit: ArEdit): void {
    if (!hasEdit(now.item, edit.kind)) return;
    // Shown there first: the page may draw the item anew in the call.
    showAt(now, editedPose(storedPose(now), edit));
    const outcome = write(now.id, edit, now.groundY);
    if (outcome === "written") {
      held.leave();
      now.moved = true;
      now.item = wanted()?.item ?? now.item;
      store.dispatch(creatorSelectionActions.gestureUsed({ kind: edit.kind }));
      return;
    }
    if (outcome === "unchanged") {
      held.release();
      return;
    }
    // The page draws it anew where it asks about it, and again with the
    // answer.
    if (outcome === "asking") held.leave();
    dropGesture();
  }

  function send(event: GestureEvent): void {
    const now = hand;
    if (now === null || view === null) return;
    const { item, groundY } = now;
    const selected = { pose: storedPose(now), sizeBounds: item.sizeBounds };
    const next = gestureStep(
      step.state,
      event,
      { view, groundY, selected },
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
  function lookAround(now: AtHand, from: ArView, last: number | null): void {
    const { surfaceAt } = host;
    const { maxLiftM } = params;
    const { foot } = now.item;
    found(now, groundBelow({ view: from, foot, surfaceAt, last, maxLiftM }));
  }

  function found(now: AtHand, groundY: number): void {
    now.groundY = groundY;
    now.shape = shapeOf(host.rootOf(now.id), now.item.sizeM);
    now.groundDueS = clockS + GROUND_EVERY_S;
    now.search = null;
    now.moved = false;
  }

  /** The look at the ground of an item no finger is on. */
  function keepLooking(now: AtHand, from: ArView): void {
    if (now.moved) {
      lookAround(now, from, now.groundY);
      return;
    }
    if (now.search === null && clockS < now.groundDueS) return;
    const { foot } = now.item;
    const begun = now.search?.foot ?? foot;
    if (Math.hypot(foot.x - begun.x, foot.z - begun.z) > SAME_SPOT_M) {
      now.search = null;
    }
    now.search ??= {
      foot,
      steps: searchGround({
        view: () => view ?? from,
        foot: () => now.item.foot,
        surfaceAt: host.surfaceAt,
        last: now.groundY,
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
      ...{ id, item, groundY: item.foot.y, groundDueS: 0 },
      shape: shapeOf(null, item.sizeM),
      ...{ search: null, moved: false },
    };
    lookAround(taken, from, null);
    store.dispatch(creatorSelectionActions.fingersReady({ ready: true }));
    return taken;
  }

  function layOut(now: AtHand): void {
    if (stage === null || view === null) return;
    const { item, groundY, shape } = now;
    const trying = tried(now);
    const stored = storedPose(now);
    const shown = trying?.pose ?? stored;
    const by = shown.sizeM / stored.sizeM;
    stage.controls.layOut(view, {
      ...{ stored, shown, groundY, changing: trying?.kind ?? null },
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
    setText(hint, trying === null ? nextHint(now.item, used) : "");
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
    end() {
      letGo();
      dropStage();
      view = null;
    },
  };
}
