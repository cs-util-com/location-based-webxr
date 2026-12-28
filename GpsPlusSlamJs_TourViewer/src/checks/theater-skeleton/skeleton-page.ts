/**
 * The page `theater-skeleton.html`: a figure with its skeleton on an endless
 * canvas, and its moving copies around it.
 *
 * Sidecar: `skeleton-page.ts.md`.
 */

import { configureStore } from "@reduxjs/toolkit";
import { copyWithFeedback } from "gps-plus-slam-app-framework/utils/copy-with-feedback";
import { MathUtils } from "three";
import {
  compassDeg,
  handleAt,
  turnedHeadingDeg,
} from "../../editor3d/gizmo-maths";
import { pageStorage } from "../../page-storage";
import { groundOf, toLine, type Ground } from "../../theater/figure-ground";
import type { Moment } from "../../theater/figure-bend";
import { isMovable, type FigurePlayer } from "../../theater/figure-player";
import { POSES, type PoseId } from "../../theater/figure-poses";
import {
  keepSkeleton,
  keptSkeleton,
  skeletonText,
} from "../../theater/kept-skeleton";
import { pixelsOf } from "../../theater/library-sheet";
import {
  elementIn,
  setLine,
  setText,
  whenChanged,
} from "../../theater/page-elements";
import { createFigureLook } from "../../theater/posed-figure";
import {
  LIMB_POINTS,
  LIMBS,
  type LimbName,
  type PointName,
  type Spot,
} from "../../theater/skeleton";
import { guessSkeleton } from "../../theater/skeleton-guess";
import { createCanvasFingers } from "./canvas-fingers";
import { compassOf, toGround, unitsPerPx } from "./canvas-ground";
import {
  centred,
  panned,
  pinched,
  toCanvas,
  toScreen,
  zoomedAt,
  type Box,
  type Place,
  type View,
} from "./canvas-view";
import {
  aroundAll,
  copyPlaces,
  keepPage,
  keptPage,
  type CopyPlace,
} from "./copy-places";
import { createFigureAsking } from "./figure-asking";
import { createFigureBuilder, type FigureBuilder } from "./figure-builder";
import {
  BUILT_IN,
  DRAWN,
  pictureFigure,
  savedFigures,
  type FigureChoice,
  type FoundFigure,
} from "./figure-source";
import { NAMES } from "./name-places";
import {
  pageActions,
  pageReducer,
  pageStart,
  type Effects,
  type Selected,
  type SkeletonPageState,
} from "./skeleton-slice";
import { createSkeletonOverlay } from "./skeleton-overlay";
import { createSkeletonStage } from "./skeleton-stage";
import { panelOf, type Panel } from "./skeleton-words";

/** How near a finger or a mouse has to land, pixels. Wide enough for a thumb,
 *  and narrow enough that most of a figure is still ground to pan on. */
const REACH = {
  point: { touch: 28, mouse: 14 },
  limb: { touch: 16, mouse: 8 },
  knob: 44,
} as const;
/** The copies are looked for on so many rows of the picture, this far around
 *  what is solid. */
const BODY = { rows: 60, around: 3 } as const;
/** The still figure at the start. The names need the first of these; where all
 *  of the copies would make it smaller, it is the second. */
const LEAST_PX = 230;
const START_PX = 300;
/** One notch of a wheel of 100 pixels is a fifth. */
const WHEEL = 0.0018;
const NOT_KEPT =
  "This browser does not keep the skeleton. You can copy it in the menu.";
/** Between two frames the limits are measured for so long. */
const WORK_MS = 8;

type Hit =
  | { readonly is: "name" | "point"; readonly name: PointName }
  | { readonly is: "limb"; readonly name: LimbName }
  | { readonly is: "copy" | "knob"; readonly id: PoseId };

function selectedBy(hit: Hit): Selected {
  switch (hit.is) {
    case "name":
    case "point":
      return { is: "point", name: hit.name };
    case "limb":
      return hit;
    default:
      return { is: "copy", id: hit.id };
  }
}

/** What a browser test sees of the canvas. */
export interface SkeletonProbe {
  readonly state: () => SkeletonPageState;
  /** Where a point is on the page. */
  readonly pointAt: (name: PointName) => Place;
  /** The middle of a copy's body, and the knob of the ring. */
  readonly copyAt: (id: PoseId) => Place;
  readonly knobAt: () => Place | null;
  /** The copies of the last frame, and how long they took. */
  readonly cost: () => { readonly bent: number; readonly ms: number };
  /** Where the limbs of a copy are at a second of its movement. */
  readonly momentOf: (id: PoseId, second: number) => Moment | null;
  /** How long the last mesh took. */
  readonly buildMs: () => number;
  /** All that a figure bears is known, and nothing is left to be made. */
  readonly isReady: () => boolean;
}

/** Runs the page in `root`. Throws when it has no element that is needed. */
export function startSkeletonPage(root: Document): void {
  const storage = pageStorage();
  const store = configureStore({
    reducer: pageReducer,
    preloadedState: pageStart(keptPage(storage)),
  });
  const { dispatch } = store;
  const getState = (): SkeletonPageState => store.getState();
  const host = elementIn(root, "#canvas");
  const freeArea = elementIn(root, "#free");
  const slider = elementIn<HTMLInputElement>(root, "#strength");
  const button = (id: string): HTMLButtonElement =>
    elementIn<HTMLButtonElement>(root, id);
  const who = elementIn<HTMLDialogElement>(root, "#who");
  const menu = elementIn<HTMLDialogElement>(root, "#menu");

  const stage = createSkeletonStage(
    elementIn<HTMLCanvasElement>(host, "#scene"),
  );
  const overlay = createSkeletonOverlay(host, (name) =>
    dispatch(pageActions.selected({ is: "point", name })),
  );
  let builder: FigureBuilder | null = null;
  let look: ReturnType<typeof createFigureLook> | null = null;
  /** What of a figure can be taken hold of. */
  let body: Ground | null = null;
  let below = 0;
  let player: FigurePlayer | null = null;
  let isMeasured = false;
  let cost = { bent: 0, ms: 0 };
  let buildMs = 0;

  const placesOf = ({ moved, size, figure }: SkeletonPageState) =>
    copyPlaces(moved, size, figure?.aspect ?? 0.5);

  // ---- what is on the screen ----
  /** Read only when the page has another size: asked for in each frame it
   *  would lay out the page anew each time. */
  let free: Box = { left: 0, top: 0, right: 1, bottom: 1 };
  function readFree(): void {
    const outer = host.getBoundingClientRect();
    const { left, top, right, bottom } = freeArea.getBoundingClientRect();
    free = {
      ...{ left: left - outer.left, right: right - outer.left },
      ...{ top: top - outer.top, bottom: bottom - outer.top },
    };
  }
  const fitIn = (what: Box): number =>
    Math.min(
      (free.right - free.left) / (what.right - what.left),
      (free.bottom - free.top) / (what.top - what.bottom),
    );
  function viewOfAll(state: SkeletonPageState): View {
    const all = aroundAll(placesOf(state), state.figure?.aspect ?? 0.5);
    const middle = {
      x: (all.left + all.right) / 2,
      y: (all.top + all.bottom) / 2,
    };
    return centred(state.size, free, middle, fitIn(all));
  }
  /** The still figure with all of its names beside it. */
  function viewOfFigure(state: SkeletonPageState): View {
    const { left, right } = overlay.widest();
    const aspect = state.figure?.aspect ?? 0.5;
    const aside = left + right + 2 * (NAMES.air + NAMES.edge);
    const widest = (free.right - free.left - aside) / aspect;
    const tallest = (free.bottom - free.top) * 0.94;
    const all = viewOfAll(state);
    // All at once, where the names have their room then.
    if (all.px >= LEAST_PX && all.px <= widest) return all;
    const px = Math.min(widest, tallest, START_PX);
    const middle = { x: (right - left) / 2 / px, y: 0.5 };
    return centred(state.size, free, middle, px);
  }
  /** The view as it was set by the page itself; a person's own stays when the
   *  screen is turned. */
  let ownView: View | null = null;
  const seeFigure = (): void => {
    ownView = viewOfFigure(getState());
    dispatch(pageActions.viewed(ownView));
  };
  function fit(): void {
    const { clientWidth: w, clientHeight: h } = host;
    if (w === 0 || h === 0) return;
    const isOwn = ownView !== null && getState().view === ownView;
    dispatch(pageActions.sized({ w, h }));
    stage.resize({ w, h });
    readFree();
    if (isOwn) seeFigure();
  }
  new ResizeObserver(fit).observe(host);

  // ---- who is shown ----
  const figures = createFigureAsking<FoundFigure>({
    async asked() {
      dispatch(pageActions.figureAsked());
      // The words are painted before something slow begins.
      await new Promise((done) =>
        requestAnimationFrame(() => setTimeout(done)),
      );
    },
    show({ key, name, sheet, sure }) {
      // What a finger did so far belongs to the figure before.
      fingers.letGo();
      const pixels = pixelsOf(sheet.pictures.idle);
      const guess = guessSkeleton(pixels, sheet.layout, sure);
      look = createFigureLook(sheet);
      stage.show(look);
      body = groundOf(pixels, BODY.rows);
      isMeasured = false;
      builder = createFigureBuilder(pixels, look, (limits) => {
        isMeasured = true;
        const effects = Object.fromEntries(
          LIMBS.map((limb) => [
            limb,
            { swings: isMovable(limits, limb), front: limits.overlaps[limb] },
          ]),
        ) as Effects;
        dispatch(pageActions.effectsFound(effects));
      });
      const figure = { key, name, aspect: look.aspect };
      const kept = keptSkeleton(key);
      dispatch(pageActions.figureShown({ figure, guess, kept }));
      seeFigure();
    },
    failed: (words) => dispatch(pageActions.figureFailed(words)),
  });

  // ---- the fingers ----
  const near = (a: Place, b: Place): number => Math.hypot(a.x - b.x, a.y - b.y);
  const kind = (isTouch: boolean) => (isTouch ? "touch" : "mouse");

  function knobAt(id: PoseId): Place | null {
    const { view, size } = getState();
    const knob = stage.ring()?.knob;
    if (!knob) return null;
    const place = placesOf(getState())[id];
    const perPx = unitsPerPx(view);
    const feet = toScreen(view, size, place);
    const centre = toGround(place);
    const flat = toGround({ x: 0, y: 1 }).z / toGround({ x: 1, y: 0 }).x;
    return {
      x: feet.x + (knob.x - centre.x) / perPx,
      y: feet.y - (knob.z - centre.z) / perPx / flat,
    };
  }
  function isOnBody(id: PoseId, at: Place): boolean {
    const { view, size, figure } = getState();
    if (body === null || figure === null) return false;
    const { x, y } = toCanvas(view, size, at);
    const place = placesOf(getState())[id];
    const { w, h, solid } = body;
    const column = Math.floor((x - place.x) * h + w / 2);
    const row = Math.floor((1 - (y - place.y) - below) * h);
    for (let dy = -BODY.around; dy <= BODY.around; dy++) {
      for (let dx = -BODY.around; dx <= BODY.around; dx++) {
        const [c, r] = [column + dx, row + dy];
        if (c < 0 || r < 0 || c >= w || r >= h) continue;
        if (solid[r * w + c] === 1) return true;
      }
    }
    return false;
  }
  function hitAt(at: Place, isTouch: boolean): Hit | null {
    const { selected } = getState();
    const chosen = selected?.is === "copy" ? selected.id : null;
    if (chosen !== null) {
      const handle = handleAt({
        ...{ pointer: at, knob: knobAt(chosen), dots: [], onDisc: false },
        ...{ underPointer: null, leastGripPx: REACH.knob },
      });
      if (handle === "turn") return { is: "knob", id: chosen };
    }
    const named = overlay.nameAt(at);
    if (named !== null) return { is: "name", name: named };
    const points = overlay.points();
    // There is no figure yet.
    if (points.size === 0) return null;
    const [name, far] = [...points]
      .map(([one, place]) => [one, near(place, at)] as const)
      .reduce((a, b) => (b[1] < a[1] ? b : a), ["neck", Infinity]);
    if (far <= REACH.point[kind(isTouch)]) return { is: "point", name };
    const spotOf = (one: PointName): Spot => {
      const { x, y } = points.get(one)!;
      return [x, y];
    };
    const onLimb = LIMBS.find((limb) => {
      const [a, b, c] = LIMB_POINTS[limb].map(spotOf) as [Spot, Spot, Spot];
      const finger: Spot = [at.x, at.y];
      const aside = Math.min(toLine(finger, a, b), toLine(finger, b, c));
      return aside <= REACH.limb[kind(isTouch)];
    });
    if (onLimb) return { is: "limb", name: onLimb };
    // Who stands lower on the canvas stands before the others.
    const places = placesOf(getState());
    const onCopy = POSES.map(({ id }) => id)
      .sort((a, b) => places[a].y - places[b].y)
      .find((id) => isOnBody(id, at));
    return onCopy === undefined ? null : { is: "copy", id: onCopy };
  }

  /** Where what a finger drags was when it took hold. */
  let start: { readonly spot?: Spot; readonly place?: CopyPlace } | null = null;
  let held: Hit | null = null;
  const fingers = createCanvasFingers<Hit>({
    hitAt,
    canDrag: ({ is }) => is === "point" || is === "copy" || is === "knob",
    drag(hit, by, at) {
      const state = getState();
      const { view, size, skeleton } = state;
      if (skeleton === null) return;
      held = hit;
      if (hit.is === "point") {
        start ??= { spot: skeleton.points[hit.name] };
        const [x, y] = start.spot!;
        const to: Spot = [x + by.x / view.px, y + by.y / view.px];
        dispatch(pageActions.pointDragged({ name: hit.name, to }));
        return;
      }
      if (hit.is !== "copy" && hit.is !== "knob") return;
      const { id } = hit;
      if (start === null) {
        start = { place: placesOf(state)[id] };
        dispatch(pageActions.selected({ is: "copy", id }));
      }
      const from = start.place!;
      if (hit.is === "copy") {
        const place = {
          ...from,
          x: from.x + by.x / view.px,
          y: from.y - by.y / view.px,
        };
        dispatch(pageActions.copyPlaced({ id, place }));
        return;
      }
      const centre = toGround(from);
      const bearing = (on: Place): number =>
        compassDeg(centre, toGround(toCanvas(view, size, on)));
      const landed = { x: at.x - by.x, y: at.y - by.y };
      const heading = turnedHeadingDeg(
        ...([compassOf(from.turnDeg), bearing(landed)] as const),
        ...([bearing(at), false] as const),
      );
      const turnDeg = compassOf(heading);
      dispatch(pageActions.copyPlaced({ id, place: { ...from, turnDeg } }));
    },
    dragEnd(hit) {
      start = held = null;
      if (hit.is === "point") dispatch(pageActions.pointLeft());
    },
    pan: (by) => dispatch(pageActions.viewed(panned(getState().view, by))),
    pinch(from, to) {
      const { view, size } = getState();
      dispatch(pageActions.viewed(pinched(view, size, from, to)));
    },
    tap(hit) {
      dispatch(pageActions.selected(hit === null ? null : selectedBy(hit)));
    },
  });
  const placeOf = ({ clientX, clientY }: MouseEvent): Place => {
    const { left, top } = host.getBoundingClientRect();
    return { x: clientX - left, y: clientY - top };
  };
  host.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    host.setPointerCapture(event.pointerId);
    fingers.down(
      event.pointerId,
      placeOf(event),
      event.pointerType !== "mouse",
    );
  });
  host.addEventListener("pointermove", (event) =>
    fingers.move(event.pointerId, placeOf(event)),
  );
  // What a finger moved stays, also when the browser takes the finger away.
  for (const over of ["pointerup", "pointercancel"] as const) {
    host.addEventListener(over, ({ pointerId }) => fingers.up(pointerId));
  }
  host.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      if (fingers.count() > 0) return;
      const { view, size } = getState();
      // Some mice count lines.
      const px = event.deltaMode === 1 ? 33 * event.deltaY : event.deltaY;
      const times = Math.exp(-MathUtils.clamp(px, -400, 400) * WHEEL);
      dispatch(pageActions.viewed(zoomedAt(view, size, placeOf(event), times)));
    },
    { passive: false },
  );

  // ---- the panel and the buttons ----
  const settings = elementIn(root, "#settings");
  const drawPanel = whenChanged((panel: Panel | null) => {
    elementIn(root, "#panel").hidden = panel === null;
    elementIn(root, "#how-far").hidden = panel !== null;
    if (panel === null) return;
    setText(elementIn(root, "#panel h2"), panel.title);
    setLine(elementIn(root, "#panel p"), panel.text);
    settings.replaceChildren(
      ...panel.choices.map(({ setting, asks, options }) => {
        const group = root.createElement("fieldset");
        const legend = root.createElement("legend");
        legend.textContent = asks;
        group.append(
          legend,
          ...options.map(({ label, value, isChosen }) => {
            const one = root.createElement("button");
            one.type = "button";
            one.className = "btn btn--prose";
            one.textContent = label;
            one.setAttribute("aria-pressed", String(isChosen));
            one.addEventListener("click", () => {
              if (isChosen || panel.limb === null) return;
              const change = { [setting]: value };
              dispatch(pageActions.limbSet({ limb: panel.limb, change }));
            });
            return one;
          }),
        );
        return group;
      }),
    );
  });
  const isAllSeen = (state: SkeletonPageState): boolean => {
    const all = aroundAll(placesOf(state), state.figure?.aspect ?? 0.5);
    const { view, size } = state;
    const upper = toScreen(view, size, { x: all.left, y: all.top });
    const lower = toScreen(view, size, { x: all.right, y: all.bottom });
    return (
      upper.x >= free.left - 1 &&
      upper.y >= free.top - 1 &&
      lower.x <= free.right + 1 &&
      lower.y <= free.bottom + 1
    );
  };
  function drawPage(state: SkeletonPageState): void {
    const { figure, isBusy, trouble, isKept, skeleton, guess, selected } =
      state;
    root.body.toggleAttribute("data-busy", isBusy);
    setText(button("#figure"), figure?.name ?? "Choose a figure");
    const bad = trouble || (isKept || isBusy ? "" : NOT_KEPT);
    setLine(
      elementIn(root, "#status"),
      bad || (isBusy ? "Getting the figure ready…" : ""),
    );
    elementIn(root, "#status").classList.toggle("bad", bad !== "");
    button("#undo").disabled = state.past.length === 0;
    button("#redo").disabled = state.future.length === 0;
    button("#to-guess").disabled = skeleton === guess;
    button("#arrange").disabled = Object.keys(state.moved).length === 0;
    button("#see").setAttribute(
      "aria-label",
      isAllSeen(state) ? "Show the figure" : "Show everything",
    );
    slider.value = String(state.strength);
    drawPanel(panelOf(selected, skeleton, state.effects));
  }

  /** A finger that still drags lets go first: its next move would drag the
   *  point again. */
  function goBack(isRedo: boolean): void {
    fingers.letGo();
    dispatch(isRedo ? pageActions.redone() : pageActions.undone());
  }
  button("#undo").addEventListener("click", () => goBack(false));
  button("#redo").addEventListener("click", () => goBack(true));
  root.addEventListener("keydown", (event) => {
    if (!(event.ctrlKey || event.metaKey) || who.open || menu.open) return;
    const key = event.key.toLowerCase();
    const isRedo = key === "y" || (key === "z" && event.shiftKey);
    if (!isRedo && key !== "z") return;
    event.preventDefault();
    goBack(isRedo);
  });
  button("#see").addEventListener("click", () => {
    const state = getState();
    if (isAllSeen(state)) seeFigure();
    else dispatch(pageActions.viewed(viewOfAll(state)));
  });
  button("#done").addEventListener("click", () =>
    dispatch(pageActions.selected(null)),
  );
  slider.addEventListener("input", () =>
    dispatch(pageActions.strengthSet(Number(slider.value))),
  );

  // ---- the sheets ----
  for (const sheet of [who, menu]) {
    elementIn(sheet, ".close").addEventListener("click", () => sheet.close());
    sheet.addEventListener("click", ({ target }) => {
      if (target === sheet) sheet.close();
    });
  }
  const copyButton = button("#copy");
  const copied = elementIn<HTMLTextAreaElement>(menu, "textarea");
  button("#more").addEventListener("click", () => {
    copyButton.textContent = "Copy the skeleton as JSON";
    copied.hidden = true;
    menu.showModal();
  });
  button("#to-guess").addEventListener("click", () => {
    dispatch(pageActions.guessTaken());
    menu.close();
  });
  button("#arrange").addEventListener("click", () => {
    dispatch(pageActions.arrangedAgain());
    menu.close();
  });
  copyButton.addEventListener("click", () => {
    const { skeleton } = getState();
    if (skeleton === null) return;
    const text = skeletonText(skeleton);
    const { clipboard } = navigator as Partial<Navigator>;
    void copyWithFeedback(
      copyButton,
      text,
      clipboard && ((t) => clipboard.writeText(t)),
      {
        busy: "Copying…",
        done: "Copied",
        failed: "This browser did not copy it. Take it from here:",
        onFailed() {
          copied.value = text;
          copied.hidden = false;
          copied.select();
        },
      },
    );
  });

  const picked = elementIn<HTMLInputElement>(root, "#file");
  function rowOf(choice: FigureChoice): HTMLElement {
    const row = root.createElement("button");
    row.type = "button";
    row.className = "deed";
    row.textContent = choice.name;
    row.addEventListener("click", () => {
      who.close();
      void figures.ask(choice);
    });
    return row;
  }
  elementIn(who, "#built-in").append(...BUILT_IN.map(rowOf));
  elementIn(who, "#drawn").append(...DRAWN.map(rowOf));
  const saved = elementIn(who, "#saved");
  const note = (text: string): HTMLElement => {
    const line = root.createElement("p");
    line.className = "dim";
    line.textContent = text;
    return line;
  };
  async function listSaved(): Promise<void> {
    try {
      const all = await savedFigures();
      saved.replaceChildren(
        ...(all.length > 0
          ? all.map(rowOf)
          : [note("No characters are saved on this device yet.")]),
      );
    } catch {
      saved.replaceChildren(note("This browser keeps no characters."));
    }
  }
  button("#figure").addEventListener("click", () => {
    saved.replaceChildren(note("Looking for your characters…"));
    who.showModal();
    void listSaved();
  });
  button("#open-file").addEventListener("click", () => picked.click());
  picked.addEventListener("change", () => {
    const file = picked.files?.[0];
    picked.value = "";
    if (file === undefined) return;
    who.close();
    void figures.ask(pictureFigure(file));
  });

  // ---- what follows from a change ----
  let last: SkeletonPageState | null = null;
  let isDrawn = false;
  function follow(): void {
    const state = getState();
    if (state === last) return;
    const { figure, skeleton, before, strength, moved } = state;
    let isKept = state.isKept;
    if (figure !== null && skeleton !== null && before === null) {
      const isNew = skeleton !== last?.skeleton || last.before !== null;
      if (isNew && figure === last?.figure) {
        const own = skeleton === state.guess ? null : skeleton;
        // The guess is made again, so nothing is lost with it.
        isKept = keepSkeleton(figure.key, own) || own === null;
      }
    }
    if (last && (moved !== last.moved || strength !== last.strength)) {
      keepPage(storage, { moved, strength });
    }
    last = state;
    isDrawn = false;
    if (isKept !== state.isKept) dispatch(pageActions.keepingTried(isKept));
  }
  store.subscribe(follow);

  function frame(): void {
    requestAnimationFrame(frame);
    const { skeleton, strength, before } = getState();
    if (builder !== null && skeleton !== null) {
      builder.want(skeleton, strength, before !== null);
      const began = performance.now();
      const built = builder.work(WORK_MS);
      if (built !== null) {
        stage.wear(built);
        ({ player } = built);
        ({ below } = built.geometry.skin);
        buildMs = performance.now() - began;
        isDrawn = false;
      }
    }
    const state = getState();
    const places = placesOf(state);
    const { view, size, selected } = state;
    if (!isDrawn) {
      isDrawn = true;
      drawPage(state);
      const isHeld = held?.is === "point";
      overlay.draw({ state, free, places, below, isHeld });
    }
    cost = stage.frame({
      ...{ view, size, places },
      chosen: selected?.is === "copy" ? selected.id : null,
      isTurning: held?.is === "knob",
    });
  }

  const onPage = ({ x, y }: Place): Place => {
    const { left, top } = host.getBoundingClientRect();
    return { x: x + left, y: y + top };
  };
  const probe: SkeletonProbe = {
    state: getState,
    pointAt: (name) => onPage(overlay.points().get(name)!),
    copyAt(id) {
      const { view, size } = getState();
      const { x, y } = placesOf(getState())[id];
      return onPage(toScreen(view, size, { x, y: y + 0.5 }));
    },
    knobAt() {
      const { selected } = getState();
      const at = selected?.is === "copy" ? knobAt(selected.id) : null;
      return at && onPage(at);
    },
    cost: () => cost,
    momentOf: (id, second) => player?.(id, second, 0).moment ?? null,
    buildMs: () => buildMs,
    isReady: () => isMeasured && !getState().isBusy,
  };
  Object.assign(root.defaultView!, { __skeleton: probe });

  fit();
  frame();
  /** The newest character of this device, or else a built-in one. */
  void figures.begin(savedFigures(), BUILT_IN[0]!);
}
