/**
 * Draws the height handle: a vertical double arrow beside the item that
 * always faces the viewer, and a thin line from the ring up to an item in the
 * air. Drawn over everything else, like the ring.
 *
 * @see ar-height-handle.ts.md
 */
import * as THREE from "three";

import type { WorldPoint } from "../editor3d/gizmo-maths.js";
import { AR_PARTS } from "./ar-parts.js";

/** A held handle is drawn this much larger, as the ring's parts are. */
const HELD_SCALE = 1.15;
/** Lower than this an item stands on the ground for the eye. */
const LEAST_LINE_M = 0.02;
/** The line is a rod: a GL line is one device pixel wide, a third of a CSS
 *  pixel on a phone. */
const LINE_PX = 3;
const AMBER = "#e9a23b";

/** The double arrow on its dark pill, in the look of the ring's knob. */
export function drawHandlePicture(): THREE.Texture {
  const canvas = document.createElement("canvas");
  canvas.width = AR_PARTS.handleWidthPx * 4;
  canvas.height = AR_PARTS.handleHeightPx * 4;
  const g = canvas.getContext("2d");
  if (g === null) throw new Error("no 2D canvas for the height handle");
  const { width: w, height: h } = canvas;
  g.beginPath();
  g.roundRect(w * 0.1, h * 0.06, w * 0.8, h * 0.88, w * 0.4);
  g.fillStyle = "#1f2023";
  g.fill();
  g.lineWidth = w * 0.06;
  g.strokeStyle = AMBER;
  g.stroke();
  g.strokeStyle = "#fff";
  g.fillStyle = "#fff";
  g.lineWidth = w * 0.09;
  g.beginPath();
  g.moveTo(w / 2, h * 0.32);
  g.lineTo(w / 2, h * 0.68);
  g.stroke();
  for (const [tip, foot] of [
    [0.17, 0.35],
    [0.83, 0.65],
  ] as const) {
    g.beginPath();
    g.moveTo(w / 2, h * tip);
    g.lineTo(w * 0.27, h * foot);
    g.lineTo(w * 0.73, h * foot);
    g.closePath();
    g.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export interface HeightHandleFrame {
  /** Where the arrow is; null: not shown. */
  readonly at: WorldPoint | null;
  /** The spot on the ground, and the item's base over it. */
  readonly ground: WorldPoint;
  readonly baseY: number;
  /** Metres per screen pixel at the item. */
  readonly metresPerPx: number;
  /** A sprite's scale per screen pixel. */
  readonly spritePerPx: number;
  readonly held: boolean;
}

export function createHeightHandle(
  parent: THREE.Object3D,
  picture: THREE.Texture,
) {
  const arrow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: picture,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      sizeAttenuation: false,
    }),
  );
  arrow.renderOrder = 26;
  const lineMaterial = new THREE.MeshBasicMaterial({
    color: AMBER,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const line = new THREE.Mesh(
    new THREE.CylinderGeometry(0.5, 0.5, 1, 8).translate(0, 0.5, 0),
    lineMaterial,
  );
  line.renderOrder = 22;
  arrow.visible = false;
  line.visible = false;
  parent.add(arrow, line);
  return {
    parts: { arrow, line },
    update(frame: HeightHandleFrame | null): void {
      arrow.visible = frame !== null && frame.at !== null;
      line.visible = false;
      if (frame === null) return;
      if (frame.at !== null) {
        const px = frame.spritePerPx * (frame.held ? HELD_SCALE : 1);
        arrow.position.set(frame.at.x, frame.at.y, frame.at.z);
        arrow.scale.set(
          AR_PARTS.handleWidthPx * px,
          AR_PARTS.handleHeightPx * px,
          1,
        );
      }
      const height = frame.baseY - frame.ground.y;
      if (height < LEAST_LINE_M) return;
      line.visible = true;
      line.position.set(frame.ground.x, frame.ground.y, frame.ground.z);
      const width = LINE_PX * frame.metresPerPx;
      line.scale.set(width, height, width);
    },
    dispose(): void {
      arrow.removeFromParent();
      line.removeFromParent();
      arrow.material.dispose();
      line.geometry.dispose();
      lineMaterial.dispose();
      picture.dispose();
    },
  };
}
