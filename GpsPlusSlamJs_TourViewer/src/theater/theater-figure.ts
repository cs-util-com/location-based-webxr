/**
 * The figure that plays a take back: a character's picture that turns, nods,
 * leans and speaks as the phone moved and the voice sounds, with a shadow
 * where it stands.
 *
 * Sidecar: `theater-figure.ts.md`.
 */

import * as THREE from "three";
import { paintFigure } from "../character-canvas";
import { figureTexture } from "../figure-texture";
import type { PlacedFigure } from "./figure-place";
import {
  mirror,
  outlineOf,
  paintBackOver,
  type OutlineRow,
  type Pixels,
} from "./figure-picture";
import { createFigureGrid } from "./figure-grid";
import { createFigureWarp } from "./figure-warp";
import { headCutOf } from "./head-cut";
import { createHeadBodyMap, type FigureSize } from "./head-body-map";
import { seenHead } from "./led-figure";
import type { FigureSheet } from "./sheet-paint";
import type { Talk } from "./talk-motion";
import type { Mouth } from "./voice-loudness";

/** Fine enough for a face that slides within its outline. */
const COLUMNS = 24;
const ROWS = 40;
/** The picture is seen from the side of its rows. */
const ANISOTROPY = 8;
const SHADOW = {
  /** Part of the figure's height. */
  radius: 0.17,
  opacity: 0.25,
  /** Above the floor, or the two would fight for each pixel. */
  liftM: 0.006,
} as const;

export interface TheaterFigure {
  readonly object: THREE.Group;
  /** Every frame it is seen in: where it is by now, `dt` seconds after the
   *  last one, how its mouth stands, and who looks, in the same space. `talk`
   *  is what the voice does to it when it has no mouths. */
  update(
    placed: PlacedFigure,
    dt: number,
    mouth: Mouth,
    viewer: THREE.Vector3,
    talk?: Talk,
  ): void;
  /** The next `update` is another moment: it stands there at once instead of
   *  turning there. */
  jump(): void;
  /** Seen over everything that stands on the stage, also over who stands in
   *  it or before it. */
  takeFront(isInFront: boolean): void;
  /** Without its picture only the shadow is seen. */
  showPicture(isShown: boolean): void;
  /** The same figure, pale and without a shadow, to stand at another moment.
   *  It uses the pictures of this one. */
  ghost(): FigureGhost;
  /** Lets go of its pictures, and with them of those of its ghosts. */
  dispose(): void;
}

export interface FigureGhost {
  readonly object: THREE.Object3D;
  /** Stands there at once. */
  stand(placed: PlacedFigure, viewer: THREE.Vector3): void;
  dispose(): void;
}

const GHOST_OPACITY = 0.35;
/** Fainter pixels are left out. All others blend, so that hair stays fine,
 *  and still hide what is drawn behind them later. */
const SEEN = 0.02;

/** `picture`, changed by `change`. */
function changed(
  picture: HTMLCanvasElement,
  change: (pixels: Pixels) => void,
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = picture.width;
  canvas.height = picture.height;
  const c = canvas.getContext("2d")!;
  c.drawImage(picture, 0, 0);
  const pixels = c.getImageData(0, 0, canvas.width, canvas.height);
  change(pixels);
  c.putImageData(pixels, 0, 0);
  return canvas;
}

/** A figure of `size`. Takes a moment: made ahead, never in a take. */
export function createTheaterFigure(
  { pictures, layout }: FigureSheet,
  size: FigureSize,
): TheaterFigure {
  const { sizeM } = size;
  const textureOf = (canvas: HTMLCanvasElement): THREE.Texture =>
    figureTexture(canvas, { anisotropy: ANISOTROPY });
  const pictureOf = (picture: HTMLCanvasElement): THREE.Texture =>
    textureOf(paintFigure(picture).front);
  const { width, height } = pictures.idle;
  // The painter may make a picture smaller, and leaves a margin around it.
  const { front, figureH, pad } = paintFigure(pictures.idle);
  const { "talk-a": ajar, "talk-b": open, back: drawnBack } = pictures;
  // The grid is that of the front, and the warp mirrors it from behind. A back
  // that was drawn as it is seen is laid on it mirrored, and seen as drawn.
  const back = drawnBack
    ? changed(drawnBack, mirror)
    : changed(pictures.idle, paintBackOver);
  const mouths = ajar && open ? [ajar, open] : [];
  const idleMap = textureOf(front);
  const [ajarMap = idleMap, openMap = idleMap] = mouths.map(pictureOf);
  const maps: Readonly<Record<Mouth | "back", THREE.Texture>> = {
    idle: idleMap,
    "talk-a": ajarMap,
    "talk-b": openMap,
    back: pictureOf(back),
  };

  const pixelsOf = (picture: HTMLCanvasElement) =>
    picture.getContext("2d")!.getImageData(0, 0, width, height);
  const idle = pixelsOf(pictures.idle);
  const fronts = [idle, ...mouths.map(pixelsOf)];
  // It goes past what rises beside the head in the back as well, unless that
  // leaves no way: the front is seen more.
  const cut =
    (drawnBack && headCutOf([...fronts, pixelsOf(back)], layout)) ??
    headCutOf(fronts, layout);
  const perPx = sizeM / figureH;
  const perRow = sizeM / height;
  const { plane: flat, shares } = createFigureGrid(
    {
      width: front.width * perPx,
      height: front.height * perPx,
      bottom: -pad * perPx,
      columns: COLUMNS,
      rows: ROWS,
    },
    cut,
    { width, height, metresPerPx: perRow },
  );
  const points = flat.getAttribute("position");
  const metresOf =
    (outline: (y: number) => OutlineRow) =>
    (y: number): OutlineRow => {
      const { mid, half } = outline(height - y / perRow);
      return { mid: mid * perRow, half: half * perRow };
    };
  const outlineAt = metresOf(outlineOf(idle));
  const warping: Parameters<typeof createFigureWarp>[0] = {
    sizeM,
    layout,
    points: Array.from({ length: points.count }, (_, i) => ({
      x: points.getX(i),
      y: points.getY(i),
    })),
    shares,
    outlineAt,
    headOutlineAt: cut === null ? outlineAt : metresOf(cut.outline),
  };

  /** The picture on a plane of its own, bent as the figure moves. */
  function pictureOn(material: THREE.MeshBasicMaterial) {
    const plane = flat.clone();
    const corners = plane.getAttribute("position");
    const warp = createFigureWarp(warping);
    const picture = new THREE.Mesh(plane, material);
    picture.name = "picture";
    // Its corners move, so its bounds do not hold.
    picture.frustumCulled = false;
    let map = createHeadBodyMap(size);
    return {
      picture,
      jump: () => void (map = createHeadBodyMap(size)),
      /** Turns and bends it for a figure that is `placed`. */
      bend(
        placed: PlacedFigure,
        dt: number,
        mouth: Mouth,
        viewer: THREE.Vector3,
        talk?: Talk,
      ): void {
        const { feet } = placed;
        const channels = map(seenHead(placed), dt);
        const toViewer = Math.atan2(viewer.x - feet[0], viewer.z - feet[2]);
        picture.rotation.y = toViewer;
        picture.position.y = channels.lift;
        const { isAway } = warp(
          channels,
          toViewer,
          (i, x, y) => void corners.setXY(i, x, y),
          mouths.length === 0 ? talk : undefined,
        );
        corners.needsUpdate = true;
        material.map = maps[isAway ? "back" : mouth];
      },
      dispose(): void {
        plane.dispose();
        material.dispose();
      },
    };
  }

  const own = pictureOn(
    new THREE.MeshBasicMaterial({
      map: maps.idle,
      // Drawn from the farthest to the nearest, which is what blending needs.
      transparent: true,
      // Else a two-sided picture that blends is drawn twice.
      forceSinglePass: true,
      alphaTest: SEEN,
      side: THREE.DoubleSide,
    }),
  );
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(SHADOW.radius * sizeM, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      color: "black",
      transparent: true,
      opacity: SHADOW.opacity,
      depthWrite: false,
    }),
  );
  shadow.position.y = SHADOW.liftM;
  // Under the soft edge of every figure.
  shadow.renderOrder = -1;
  const object = new THREE.Group();
  object.add(own.picture, shadow);
  const standOn = (on: THREE.Object3D, placed: PlacedFigure): void => {
    on.position.set(...placed.feet);
    on.scale.setScalar(placed.size ?? 1);
  };

  /** How far its feet are above the surface below it, before it is made
   *  larger. */
  const heightOf = ({ feet, led, size: times = 1 }: PlacedFigure): number =>
    led ? Math.max(0, feet[1] - led.groundY) / times : 0;

  return {
    object,
    update(placed, dt, mouth, viewer, talk) {
      standOn(object, placed);
      shadow.position.y = SHADOW.liftM - heightOf(placed);
      own.bend(placed, dt, mouth, viewer, talk);
    },
    jump: own.jump,
    takeFront(isInFront) {
      const { picture } = own;
      // Drawn last, wherever the others are.
      picture.renderOrder = isInFront ? 1 : 0;
      picture.material.depthFunc = isInFront
        ? THREE.AlwaysDepth
        : THREE.LessEqualDepth;
    },
    showPicture(isShown) {
      own.picture.visible = isShown;
    },
    ghost() {
      const pale = pictureOn(
        new THREE.MeshBasicMaterial({
          map: maps.idle,
          transparent: true,
          forceSinglePass: true,
          opacity: GHOST_OPACITY,
          // Judged after the picture was made pale.
          alphaTest: SEEN * GHOST_OPACITY,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      const ghost = new THREE.Group();
      ghost.add(pale.picture);
      return {
        object: ghost,
        stand(placed, viewer) {
          standOn(ghost, placed);
          pale.jump();
          pale.bend(placed, 0, "idle", viewer);
        },
        dispose: () => pale.dispose(),
      };
    },
    dispose() {
      own.dispose();
      flat.dispose();
      shadow.geometry.dispose();
      shadow.material.dispose();
      for (const map of new Set(Object.values(maps))) map.dispose();
    },
  };
}
