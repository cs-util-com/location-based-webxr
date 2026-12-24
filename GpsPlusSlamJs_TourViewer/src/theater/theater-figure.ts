/**
 * The figure that plays a take back: a character's picture that turns, nods,
 * leans and speaks as the phone moved and the voice sounds, with a shadow
 * where it stands.
 *
 * Sidecar: `theater-figure.ts.md`.
 */

import * as THREE from "three";
import { paintFigure } from "../character-canvas";
import { canvasTexture } from "../world-part";
import type { placeFigure } from "./figure-place";
import { outlineOf, paintBackOver } from "./figure-picture";
import { createFigureWarp } from "./figure-warp";
import { createHeadBodyMap, type FigureSize } from "./head-body-map";
import type { FigureSheet } from "./sheet-paint";
import type { Mouth } from "./voice-loudness";

/** Fine enough for a face that slides within its outline. */
const COLUMNS = 24;
const ROWS = 40;
/** The picture is seen from the side of its rows. */
const ANISOTROPY = 8;
const SHADOW = {
  /** Part of the figure's height. */
  radius: 0.17,
  colour: "#1e1814",
  opacity: 0.25,
  /** Above the floor, or the two would fight for each pixel. */
  liftM: 0.006,
} as const;

/** Where it stands and where its head is. */
type Placed = ReturnType<ReturnType<typeof placeFigure>>;

export interface TheaterFigure {
  readonly object: THREE.Group;
  /** Every frame it is seen in: where it is by now, `dt` seconds after the
   *  last one, how its mouth stands, and who looks, in the same space. */
  update(placed: Placed, dt: number, mouth: Mouth, viewer: THREE.Vector3): void;
  /** The next `update` is another moment: it stands there at once instead of
   *  turning there. */
  jump(): void;
  /** Without its picture only the shadow is seen. */
  showPicture(isShown: boolean): void;
}

/** The same picture from behind. */
function backOf(front: HTMLCanvasElement): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = front.width;
  canvas.height = front.height;
  const c = canvas.getContext("2d")!;
  c.drawImage(front, 0, 0);
  const pixels = c.getImageData(0, 0, canvas.width, canvas.height);
  paintBackOver(pixels);
  c.putImageData(pixels, 0, 0);
  return canvas;
}

/** A figure of `size`. Takes a moment: made ahead, never in a take. */
export function createTheaterFigure(
  { pictures, layout }: FigureSheet,
  size: FigureSize,
): TheaterFigure {
  const { sizeM } = size;
  const textureOf = (cut: HTMLCanvasElement): THREE.Texture =>
    canvasTexture(cut, { anisotropy: ANISOTROPY });
  const cut = (picture: HTMLCanvasElement): THREE.Texture =>
    textureOf(paintFigure(picture).front);
  const { width, height } = pictures.idle;
  // The painter may make a picture smaller, and puts a rim around it.
  const { front, figureH, pad } = paintFigure(pictures.idle);
  const maps: Readonly<Record<Mouth | "back", THREE.Texture>> = {
    idle: textureOf(front),
    "talk-a": cut(pictures["talk-a"]),
    "talk-b": cut(pictures["talk-b"]),
    back: cut(backOf(pictures.idle)),
  };

  const perPx = sizeM / figureH;
  const plane = new THREE.PlaneGeometry(
    front.width * perPx,
    front.height * perPx,
    COLUMNS,
    ROWS,
  );
  plane.translate(0, (front.height / 2 - pad) * perPx, 0);
  const corners = plane.getAttribute("position");

  const outline = outlineOf(
    pictures.idle.getContext("2d")!.getImageData(0, 0, width, height),
  );
  const perRow = sizeM / height;
  const warp = createFigureWarp({
    sizeM,
    layout,
    points: Array.from({ length: corners.count }, (_, i) => ({
      x: corners.getX(i),
      y: corners.getY(i),
    })),
    outlineAt(y) {
      const { mid, half } = outline(height - y / perRow);
      return { mid: mid * perRow, half: half * perRow };
    },
  });

  const material = new THREE.MeshBasicMaterial({
    map: maps.idle,
    // Cut out rather than faded: figures that overlap need no order.
    alphaTest: 0.5,
    side: THREE.DoubleSide,
  });
  const picture = new THREE.Mesh(plane, material);
  picture.name = "picture";
  // Its corners move, so its bounds do not hold.
  picture.frustumCulled = false;
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(SHADOW.radius * sizeM, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      color: SHADOW.colour,
      transparent: true,
      opacity: SHADOW.opacity,
      depthWrite: false,
    }),
  );
  shadow.position.y = SHADOW.liftM;
  const object = new THREE.Group();
  object.add(picture, shadow);

  let map = createHeadBodyMap(size);
  return {
    object,
    update({ feet, head }, dt, mouth, viewer) {
      object.position.set(...feet);
      const channels = map(head, dt);
      const toViewer = Math.atan2(viewer.x - feet[0], viewer.z - feet[2]);
      picture.rotation.y = toViewer;
      picture.position.y = channels.lift;
      const { isAway } = warp(channels, toViewer, (i, x, y) =>
        corners.setXY(i, x, y),
      );
      corners.needsUpdate = true;
      material.map = maps[isAway ? "back" : mouth];
    },
    jump() {
      map = createHeadBodyMap(size);
    },
    showPicture(isShown) {
      picture.visible = isShown;
    },
  };
}
