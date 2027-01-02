/**
 * The live page's 3D view: the viewer's stage and free hands round a picture
 * that is renewed while somebody looks at it. It begins with the recording's
 * first photo standing where it was taken, and swaps each newer splat in only
 * once it is drawn, so that nothing blinks and the camera never moves by
 * itself. It draws only while something changes.
 *
 * @see live-view.ts.md
 */

import {
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  Texture,
} from "three";

import type { SplatMeasurement } from "../splat-view/package-measurements.js";
import { splatOf } from "../splat-view/read-splat-package.js";
import type { SplatCameraEntry } from "../splat-trainer/splat-js.js";
import type { CameraPose } from "../splat-trainer/splat-inputs.js";
import {
  attachFreeHands,
  type FreeHandsDeps,
} from "../splat-viewer/free-hands.js";
import { easedView, type Place, placeOf } from "../splat-viewer/free-move.js";
import { viewerActions as V } from "../splat-viewer/viewer-slice.js";
import type {
  StageColours,
  ViewerStage,
} from "../splat-viewer/viewer-stage.js";
import type { PathPose } from "../splat-viewer/walk-path.js";

/** The one opening the viewer's state knows on this page. */
const FILE = "live";
/** How far ahead the first photo stands, m: about where indoor things are. */
const PHOTO_AT_M = 2;
/** Still for this long, the view is at rest and training goes on, ms. */
const REST_MS = 350;
/** The one set of measured lines this page has. */
const LINES = 1;

export interface LiveViewDeps {
  readonly host: HTMLElement;
  readonly glide: HTMLElement;
  readonly win: Window;
  readonly store: FreeHandsDeps["store"];
  readonly makeStage: (hooks: {
    readonly onChange: () => void;
    readonly onLost: () => void;
  }) => ViewerStage;
  readonly colours: () => StageColours;
  readonly calm: () => boolean;
  readonly onLost: () => void;
  readonly onMoving: (moving: boolean) => void;
  /** Time between two pictures while the view moved, ms. */
  readonly onGap: (ms: number) => void;
}

export interface LiveView {
  /** Stands at `pose` with the photo taken there in front; what was in the
   *  picture before goes. */
  begin(photo: ImageBitmap, pose: CameraPose, camera: SplatCameraEntry): void;
  /** Swaps the splat in; resolves once it is in the picture. One that comes
   *  while the view moves waits for it to rest, but for the first. Rejects
   *  where it cannot be drawn. */
  show(ply: Blob): Promise<void>;
  /** The lines measured where it stands, in the place of those before. */
  measure(measurements: readonly SplatMeasurement[]): void;
  /** Goes back to where it began. */
  home(): void;
  repaint(): void;
  dispose(): void;
}

/** The way a camera looks, as the viewer keeps it: level, without a roll. */
function viewOf(camera: SplatCameraEntry, pose: CameraPose): PathPose {
  const [x = 0, y = 0, z = 1] = camera.R_w2c_rowmajor.slice(6, 9);
  return {
    position: pose.position,
    yaw: Math.atan2(-x, -z),
    pitch: Math.asin(Math.min(1, Math.max(-1, y))),
  };
}

/** The photo as large as its camera saw it, standing `PHOTO_AT_M` ahead. */
function photoBoard(
  photo: ImageBitmap,
  pose: CameraPose,
  c: SplatCameraEntry,
): Mesh {
  const texture = new Texture(photo);
  texture.colorSpace = SRGBColorSpace;
  // An ImageBitmap is not turned over on its way to the card.
  texture.flipY = false;
  texture.repeat.set(1, -1);
  texture.offset.set(0, 1);
  texture.needsUpdate = true;
  const width = (c.width / c.fx) * PHOTO_AT_M;
  const height = (c.height / c.fy) * PHOTO_AT_M;
  const board = new Mesh(
    new PlaneGeometry(width, height),
    new MeshBasicMaterial({ map: texture, side: DoubleSide }),
  );
  board.quaternion.set(...pose.rotation);
  board.position.set(
    ((c.width / 2 - c.cx) / c.fx) * PHOTO_AT_M,
    (-(c.height / 2 - c.cy) / c.fy) * PHOTO_AT_M,
    -PHOTO_AT_M,
  );
  board.position.applyQuaternion(board.quaternion);
  const [x, y, z] = pose.position;
  board.position.x += x;
  board.position.y += y;
  board.position.z += z;
  return board;
}

/** Throws where the picture cannot be made. */
export function createLiveView(deps: LiveViewDeps): LiveView {
  const { win, store } = deps;
  let disposed = false;
  let asked: number | null = null;
  let lastAt: number | null = null;
  let lastMoved = -Infinity;
  let moving = false;
  let drawn: PathPose | null = null;
  let place: Place | null = null;
  let board: Mesh | null = null;
  /** The splat asked for last, and the one that is in the picture. */
  let number = 0;
  let inPicture: number | null = null;
  /** Raised at each beginning: a splat from before must not come after. */
  let begun = 0;
  let rested: (() => void)[] = [];
  /** One splat after the other. */
  let queue: Promise<void> = Promise.resolve();

  let start: PathPose | null = null;
  function home(): void {
    if (start === null || disposed) return;
    store.dispatch(V.wayChosen({ way: "glide", pivotM: PHOTO_AT_M }));
    store.dispatch(V.movedFreely({ view: start }));
  }

  function wake(): void {
    if (disposed || asked !== null) return;
    asked = win.requestAnimationFrame(frame);
  }
  const stage = deps.makeStage({ onChange: wake, onLost: deps.onLost });
  const { layer, marks } = stage;
  const hands = attachFreeHands({
    ...{ view: deps.host, glide: deps.glide, win },
    store: {
      getState: () => store.getState(),
      subscribe: (heard) => store.subscribe(heard),
      dispatch: (action) =>
        // There is no walked line to go back to, only the first place.
        V.wentBack.match(action) ? home() : store.dispatch(action),
    },
    shown: () =>
      drawn === null || place === null
        ? null
        : { view: drawn, half: stage.halfView(), place },
    onChange: wake,
  });

  function setMoving(next: boolean): void {
    if (moving === next) return;
    moving = next;
    deps.onMoving(next);
    if (next) return;
    const go = rested;
    rested = [];
    for (const f of go) f();
  }

  function frame(now: number): void {
    asked = null;
    const { free } = store.getState();
    if (disposed || free === null || drawn === null) return;
    const gap = lastAt === null ? null : now - lastAt;
    lastAt = now;
    const dt = Math.min(0.25, Math.max(0.001, (gap ?? 16) / 1000));
    hands.tick(dt);
    const wanted = store.getState().free?.view ?? free.view;
    const next = deps.calm() ? wanted : easedView(drawn, wanted, dt);
    if (next !== drawn || hands.busy()) {
      if (moving && gap !== null) deps.onGap(gap);
      lastMoved = now;
    }
    drawn = next;
    setMoving(now - lastMoved < REST_MS);
    marks.show(store.getState().linesHidden ? [] : [LINES]);
    stage.draw(drawn);
    if (moving) wake();
    else lastAt = null;
  }

  const dropBoard = (): void => {
    if (board === null) return;
    const material = board.material as MeshBasicMaterial;
    board.removeFromParent();
    board.geometry.dispose();
    (material.map?.image as ImageBitmap | undefined)?.close();
    material.map?.dispose();
    material.dispose();
    board = null;
  };

  async function swapIn(ply: Blob, from: number): Promise<void> {
    if (begun !== from) return;
    const bytes = await ply.arrayBuffer();
    if (moving && inPicture !== null) {
      await new Promise<void>((resolve) => rested.push(resolve));
    }
    const isPast = (): boolean => disposed || begun !== from;
    if (isPast()) return;
    const splat = splatOf(bytes);
    const mine = ++number;
    const loaded = await layer.add(mine, splat);
    if (loaded.kind === "failed") throw new Error(loaded.reason);
    if (loaded.kind === "removed" || disposed) return;
    // The older one stays until a picture held the newer.
    if (!isPast()) await layer.drawn(mine);
    if (disposed) return;
    if (isPast()) return layer.remove(mine);
    if (inPicture !== null) layer.remove(inPicture);
    inPicture = mine;
    place = placeOf(splat.solid, [splat.bounds]);
    dropBoard();
    wake();
  }

  // The store also hears of every batch of steps, which moves nothing here.
  let seen = store.getState();
  const unsubscribe = store.subscribe(() => {
    if (store.getState() === seen) return;
    seen = store.getState();
    wake();
  });

  const repaint = (): void => {
    if (disposed) return;
    stage.resize();
    stage.paint(deps.colours());
    wake();
  };

  return {
    begin(photo, pose, camera) {
      begun++;
      if (inPicture !== null) layer.remove(inPicture);
      inPicture = null;
      dropBoard();
      marks.set(LINES, []);
      board = photoBoard(photo, pose, camera);
      layer.group.add(board);
      drawn = start = viewOf(camera, pose);
      const { position } = board;
      place = {
        solid: [],
        middle: [position.x, position.y, position.z],
        farM: PHOTO_AT_M,
      };
      store.dispatch(V.opening({ file: FILE }));
      store.dispatch(
        V.opened({
          ...{ file: FILE, stretches: [], pieces: null },
          lineDamaged: false,
        }),
      );
      store.dispatch(V.seen());
      store.dispatch(V.freed({ view: drawn, pivotM: PHOTO_AT_M }));
      repaint();
    },
    show(ply) {
      const from = begun;
      const shown = queue.then(() => swapIn(ply, from));
      queue = shown.catch(() => {});
      return shown;
    },
    measure(measurements) {
      if (disposed) return;
      marks.set(LINES, measurements);
      store.dispatch(V.linesFound(measurements.length > 0));
      wake();
    },
    home,
    repaint,
    dispose() {
      if (disposed) return;
      disposed = true;
      // Whoever waits for the view to rest must not wait for ever.
      setMoving(false);
      if (asked !== null) win.cancelAnimationFrame(asked);
      unsubscribe();
      hands.dispose();
      dropBoard();
      stage.dispose();
    },
  };
}
