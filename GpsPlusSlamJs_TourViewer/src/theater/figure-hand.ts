/**
 * The fingers on the picture of the room: the gestures that every AR page
 * shares (`src/ar-edit/`), on the figures of the scene. It finds the figure a
 * finger means, draws the controls of the one at hand, and hands what comes
 * of it to `pin-editor.ts`.
 *
 * Sidecar: `figure-hand.ts.md`.
 */

import type { UnknownAction } from "@reduxjs/toolkit";
import { Group, type Object3D } from "three";
import {
  createArControls,
  type ArControls,
  type ControlledItem,
  type ControlPictures,
} from "../ar-edit/ar-controls";
import {
  gestureStep,
  NO_STEP,
  type ArEditKind,
  type ArItemPose,
  type GestureEvent,
  type GestureScene,
  type GestureStep,
  type TouchTarget,
} from "../ar-edit/ar-gesture";
import { listenToFingers, type GestureInput } from "../ar-edit/ar-pointers";
import type { ArView } from "../ar-edit/ar-view";
import { norm360, type ScreenPoint } from "../editor3d/gizmo-maths";
import type { ArStage } from "./ar-stage";
import { characterOf } from "./characters";
import { figuresAt, halfWidthOf, type StandingFigure } from "./figure-pick";
import { headingOf, isCarried } from "./figure-place";
import { pageActions, type PageRootState } from "./page-slice";
import { SIZE_MOST } from "./pin-edit";
import type { HandChange, PinEditor } from "./pin-editor";
import { nameOf, refusalOf, selectedOf, sheetOf, waitWords } from "./pin-view";
import type { ScenePlayer } from "./scene-player";
import type { TheaterLog } from "./theater-log";

interface HandOptions {
  readonly state: () => PageRootState;
  readonly dispatch: (action: UnknownAction) => void;
  /** `null` before the first start of AR. */
  readonly player: () => Pick<
    ScenePlayer,
    "shown" | "standsAt" | "isPlaying"
  > | null;
  /** `null` outside of AR. */
  readonly stage: () => Pick<
    ArStage,
    "view" | "heightAt" | "isSurfaceSeen" | "surfaceBelow"
  > | null;
  readonly pins: Pick<PinEditor, "tap" | "stop" | "show" | "drop" | "cancel">;
  /** Painted when the first figure is taken. */
  readonly pictures: () => ControlPictures;
  readonly log: Pick<TheaterLog, "add">;
}

/** Words beside the figure at hand. */
interface Tag {
  readonly text: string;
  /** Their middle, px on the overlay. */
  readonly at: ScreenPoint;
}

export interface FigureHand {
  /** The controls, to be put on the stage. */
  readonly object: Object3D;
  /** Hears the fingers on `room`, which covers the overlay, until the
   *  function it gives is called. */
  listen(room: HTMLElement): () => void;
  /** Every frame, before the figures are drawn. */
  frame(): void;
  /** Every frame, after that. */
  draw(): void;
  /** Looks for the ground below the figure at hand. The one question of the
   *  frame to `surfaceBelow`: not while a small figure is counted down. */
  lookBelow(): void;
  /** What a hand still changes is taken back, and the fingers that are down
   *  mean nothing any more. */
  cancel(): void;
  /** The name of the figure at hand, or the value that changes. */
  tag(): Tag | null;
}

/** A tap that comes sooner after a change was meant for what stood there
 *  before, ms. */
export const SETTLE_MS = 350;
/** A figure this near over a surface stands on it, metres: what two hit tests
 *  say of one floor differs by less. */
const STANDS_M = 0.04;
/** The ground is looked for from so far above the feet, metres. */
const OVER_M = 0.05;
/** Words about a figure that is not on the picture: this far from its upper
 *  edge, px. */
const TAG_EDGE_PX = 56;
const RAD = Math.PI / 180;

/** The figure at hand, for the gestures. */
interface AtHand {
  readonly actorId: string;
  readonly pose: ArItemPose;
  readonly feetY: number;
  /** As tall as it is without a pin. */
  readonly sizeM: number;
}

/** What the first finger of a touch came down on. */
interface TouchOn {
  /** Whom it may mean, `figuresAt`. */
  readonly meant: readonly string[];
  readonly part: TouchTarget["part"];
  /** It came right after a change. */
  readonly isSoon: boolean;
}

/** From one heading to another the short way, degrees clockwise. */
const turnedDeg = (from: ArItemPose, to: ArItemPose): number => {
  const by = to.headingDeg - from.headingDeg;
  return by - 360 * Math.round(by / 360);
};

/** What a step after `event` says of the fingers that came down `on` something;
 *  `null` while that is open. */
function meaningOf(
  { state: { now, ids }, tap }: GestureStep,
  event: GestureEvent,
  on: TouchOn,
) {
  if (tap !== null) return { is: "tap", holds: false } as const;
  if (now.phase === "two") return { is: "two fingers", holds: true } as const;
  if (now.phase === "one" && now.moved) {
    return { is: "drag", holds: now.drag !== null } as const;
  }
  if (now.phase === "spent" && ids.length > 1) {
    return { is: "two fingers", holds: false } as const;
  }
  if (ids.length > 0) return null;
  // Too slow for a tap, on somebody: it means the same.
  const isPress =
    event.kind === "up" && on.part === null && on.meant.length > 0;
  return isPress
    ? ({ is: "press", holds: false } as const)
    : ({ is: "rest", holds: true } as const);
}

export function createFigureHand({
  state,
  dispatch,
  player,
  stage,
  pins,
  pictures,
  log,
}: HandOptions): FigureHand {
  const { noted } = pageActions;
  const object = new Group();
  object.name = "figure controls";
  let controls: ArControls | null = null;
  let fingers: GestureInput | null = null;
  let step: GestureStep = NO_STEP;
  /** Whether the ground under the finger was looked for: nobody asks for it
   *  while the figure is not in the picture. */
  let isLookedFor = false;
  /** The figure as it was when its value began to change. */
  let from: ArItemPose | null = null;
  let aimed: Pick<TouchOn, "meant" | "part"> = { meant: [], part: null };
  /** The touch of which it is not known yet what it is. */
  let touch: TouchOn | null = null;
  /** How high the ground under this figure is. */
  let ground: { readonly actorId: string; readonly y: number } | null = null;
  let flow = { state: "", sinceMs: -Infinity };

  /** Another state of the flow is another question to answer. */
  function noteFlow(isOwn = false): void {
    const { state: now } = state().theater.session;
    if (now === flow.state) return;
    // What the hand itself led to was not in its way.
    const sinceMs = isOwn ? flow.sinceMs : performance.now();
    flow = { state: now, sinceMs };
  }

  const libraryOf = (actorId: string): string =>
    state().theater.document.scene.actors.find((one) => one.actorId === actorId)
      ?.libraryId ?? "";

  /** The figure that fingers would change now; `null` for none. */
  function atHand(): AtHand | null {
    const s = state();
    const actorId = sheetOf(s) === null ? selectedOf(s) : null;
    const placed = actorId && player()?.standsAt(actorId);
    if (!actorId || !placed) return null;
    const { sizeM } = characterOf(libraryOf(actorId)).size;
    const [x, feetY, z] = placed.feet;
    const groundY = ground?.actorId === actorId ? ground.y : feetY;
    const pose = {
      ...{ x, z, liftM: feetY - groundY },
      headingDeg: norm360(-headingOf(placed.head) / RAD),
      sizeM: sizeM * (placed.size ?? 1),
    };
    return { actorId, pose, feetY, sizeM };
  }

  // ---- what a finger meets ----

  const standing = (): StandingFigure[] =>
    (player()?.shown() ?? []).map(
      ({ actorId, libraryId, placed: { feet, size = 1 } }) => {
        const { sizeM } = characterOf(libraryId).size;
        return {
          ...{ actorId, feet, tallM: sizeM * size },
          isStout: isCarried(sizeM),
        };
      },
    );

  function targetAt(at: ScreenPoint): TouchTarget {
    const view = stage()?.view();
    const meant = view ? figuresAt(view, standing(), at) : [];
    const itemAt = () => meant[0] ?? null;
    const target: TouchTarget =
      view && controls !== null
        ? controls.targetAt(view, at, itemAt)
        : { part: null, itemId: itemAt() };
    aimed = { meant, part: target.part };
    return target;
  }

  /** Writes down what a touch was, once. */
  function tell(is: string, refused: string | null): void {
    if (touch === null) return;
    const { meant, part } = touch;
    touch = null;
    log.add("room touch", {
      state: state().theater.session.state,
      is,
      met: meant[0] ?? null,
      others: Math.max(0, meant.length - 1),
      part,
      refused,
    });
  }

  /** Why fingers that hold nothing are not taken for a tap on `first`. */
  function whyNot(isTap: boolean, first: string | null): string | null {
    const s = state();
    const refused = refusalOf(s);
    if (refused !== null) return refused;
    if (isTap) return touch!.isSoon ? "too soon" : null;
    if (sheetOf(s) !== null) return "sheet";
    return first === null ? "nobody at hand" : null;
  }

  /** What is said to them; `null` where there is nothing to do about it. */
  function answerTo(refused: string, first: string | null): string | null {
    const s = state();
    if (first !== null) return waitWords(s, first);
    const isAsked = refused === "nobody at hand" && selectedOf(s) === null;
    return isAsked && standing().length > 0
      ? "Tap a figure first, then drag or pinch."
      : null;
  }

  /** Fingers that hold nothing: they take whom they met, or it is said why
   *  nobody was taken. */
  function take(is: "tap" | "press" | "drag" | "two fingers"): void {
    const { meant } = touch!;
    const [first = null] = meant;
    const refused = whyNot(is === "tap" || is === "press", first);
    tell(is, refused);
    if (refused === null) {
      pins.tap(meant);
      noteFlow(true);
      return;
    }
    const words = answerTo(refused, first);
    if (words !== null) dispatch(noted(words));
  }

  // ---- what the fingers change ----

  const sceneOf = (view: ArView): GestureScene => {
    const one = atHand();
    return {
      ...{ view, groundY: one ? one.feetY - one.pose.liftM : 0 },
      selected: one && {
        pose: one.pose,
        sizeBounds: { min: one.sizeM / SIZE_MOST, max: one.sizeM * SIZE_MOST },
      },
      groundAt(at) {
        isLookedFor = true;
        return stage()?.heightAt(at) ?? null;
      },
      pushesUnseen: true,
    };
  };

  const groundY = (): number => step.groundY ?? ground?.y ?? 0;

  function changeOf(is: ArEditKind, pose: ArItemPose): HandChange {
    if (is === "size") return { is, times: pose.sizeM / from!.sizeM };
    if (is === "turn") return { is, left: -turnedDeg(from!, pose) * RAD };
    return { is, feet: [pose.x, groundY() + pose.liftM, pose.z] };
  }

  /** The hand has let go of what it changed: it is made, or taken back. */
  function finish(changes: ArEditKind): void {
    const actorId = selectedOf(state());
    const { edit, isOut } = step;
    if (edit === null) pins.cancel(isOut);
    else {
      // Where it stands now, until it has been looked for.
      if (actorId !== null) ground = { actorId, y: groundY() };
      const isUnseen = isLookedFor && stage()?.isSurfaceSeen() === false;
      pins.drop(isOut ? "far" : isUnseen ? "unseen" : null);
    }
    stage()?.heightAt(null);
    isLookedFor = false;
    from = null;
    // Two fingers that landed one after the other are not done yet.
    if (step.state.now.phase === "two" && edit === null) return;
    log.add("room gesture", { actorId, changes, isMade: edit !== null });
  }

  /** Shows what changes, or makes it when the hand has let go. */
  function follow({ changing: before }: GestureStep): void {
    const { pose, changing } = step;
    if (before !== null && changing !== before) finish(before);
    if (pose === null || changing === null) return;
    from ??= pose;
    pins.show(changeOf(changing, pose));
  }

  function send(event: GestureEvent): void {
    noteFlow();
    const view = stage()?.view();
    if (!view) return;
    const before = step;
    const { state: was } = before;
    step = gestureStep(was, event, sceneOf(view));
    // A figure that moves is stopped first: it is changed where it stands.
    if (step.pose !== null && pins.stop()) {
      step = gestureStep(was, event, sceneOf(view));
    }
    if (event.kind === "down" && was.ids.length === 0) {
      const isSoon = performance.now() - flow.sinceMs < SETTLE_MS;
      touch = { ...aimed, isSoon };
    }
    follow(before);
    const meaning = touch && meaningOf(step, event, touch);
    if (!meaning) return;
    if (meaning.holds) tell(meaning.is, null);
    else take(meaning.is);
  }

  function cancel(): void {
    const { changing } = step;
    step = NO_STEP;
    from = touch = null;
    if (changing !== null) stage()?.heightAt(null);
    isLookedFor = false;
    pins.cancel();
  }

  // ---- what is seen ----

  /** Nothing is drawn around a figure that moves, or while something else is
   *  asked about it. */
  const isDrawn = (): boolean =>
    player()?.isPlaying() === false && state().page.pinAsk === null;

  /** What the controls stand around. */
  function controlled(one: AtHand): ControlledItem {
    const { changing } = step;
    const shown = step.pose ?? one.pose;
    const tallM = shown.sizeM;
    const isStout = isCarried(one.sizeM);
    return {
      ...{ stored: from ?? one.pose, shown, changing },
      shape: { halfWidthM: halfWidthOf({ tallM, isStout }), heightM: tallM },
      groundY: step.groundY ?? one.feetY - one.pose.liftM,
    };
  }

  function draw(): void {
    const view = stage()?.view();
    if (!view) return;
    const one = isDrawn() ? atHand() : null;
    if (one !== null) controls ??= createArControls(object, pictures());
    controls?.layOut(view, one && controlled(one));
    controls?.draw(view);
  }

  // ---- the ground below ----

  /** How high the ground below the figure is, as far as that is known. */
  function groundBelow({ actorId, feetY, pose: { x, z } }: AtHand): number {
    const known = ground?.actorId === actorId ? ground : null;
    // What was seen below another one says nothing.
    if (known === null) stage()?.surfaceBelow(null);
    const seenY = stage()?.surfaceBelow([x, feetY + OVER_M, z]) ?? null;
    return seenY ?? known?.y ?? feetY;
  }

  function lookBelow(): void {
    const isStill = step.changing === null && isDrawn();
    const one = isStill ? atHand() : null;
    if (one === null) {
      stage()?.surfaceBelow(null);
      return;
    }
    const y = groundBelow(one);
    const isOnIt = one.feetY - y < STANDS_M;
    ground = { actorId: one.actorId, y: isOnIt ? one.feetY : y };
  }

  // ---- the words beside it ----

  function valueText(pose: ArItemPose, sizeM: number): string | null {
    const { changing } = step;
    if (changing === "size")
      return `${Math.round((100 * pose.sizeM) / sizeM)} %`;
    if (changing === "lift") return `${pose.liftM.toFixed(2)} m`;
    if (changing !== "turn" || from === null) return null;
    return `${Math.abs(Math.round(turnedDeg(from, pose)))}°`;
  }

  function tagOf(view: ArView, one: AtHand): Tag {
    const at = controls?.labelAt(view) ?? null;
    const value = valueText(step.pose ?? one.pose, one.sizeM);
    const name = nameOf(state().theater.document.scene, one.actorId);
    if (at !== null) return { text: value ?? name, at };
    const text = value ?? `The ${name} is not in the picture`;
    return { text, at: { x: view.widthPx / 2, y: TAG_EDGE_PX } };
  }

  function tag(): Tag | null {
    const view = stage()?.view() ?? null;
    const one = isDrawn() ? atHand() : null;
    return view && one && tagOf(view, one);
  }

  return {
    object,
    listen(room) {
      const heard = listenToFingers({ root: room, targetAt, send });
      fingers = heard;
      return () => {
        heard.dispose();
        fingers = null;
      };
    },
    frame() {
      noteFlow();
      fingers?.flush();
      // What is under a finger is known some frames late: one that rests is
      // asked about again.
      const { now } = step.state;
      if (step.changing === "move" && now.phase === "one") {
        send({ kind: "move", touches: [now.finger] });
      }
    },
    draw,
    lookBelow,
    cancel,
    tag,
  };
}
