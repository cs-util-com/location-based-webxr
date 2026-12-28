/**
 * What is drawn in 3D on the canvas: the still figure, its moving copies on
 * the ground around it, and the ring at the feet of the one that was tapped.
 *
 * Sidecar: `skeleton-stage.ts.md`.
 */

import * as THREE from "three";
import { createGizmo, drawGizmoPictures } from "../../editor3d/editor3d-gizmo";
import { gizmoLayout, type GizmoLayout } from "../../editor3d/gizmo-maths";
import { AT_REST } from "../../theater/figure-bend";
import { POSES, type PoseId } from "../../theater/figure-poses";
import {
  createPosedFigure,
  createShadow,
  figureMaterial,
  type FigureLook,
  type PosedFigure,
} from "../../theater/posed-figure";
import { compassOf, TILT, toGround, UNITS, unitsPerPx } from "./canvas-ground";
import { toScreen, type Place, type Size, type View } from "./canvas-view";
import type { CopyPlace } from "./copy-places";
import type { BuiltFigure } from "./figure-builder";

/** The drawing of all copies takes at most so long in a frame. Those that did
 *  not get their turn come first in the next one. */
const BUDGET_MS = 9;
/** Just over the floor. */
const LIFTS = { ringM: 0.01, discM: 0.012, dotM: 0.02, knobM: 0.02 } as const;
const FAR = 400;
/** A phone draws no more than so many pixels for each of the page. */
const MOST_RATIO = 2;

interface StageFrame {
  readonly view: View;
  readonly size: Size;
  readonly places: Readonly<Record<PoseId, CopyPlace>>;
  /** The copy with the ring. */
  readonly chosen: PoseId | null;
  /** Its knob is held. */
  readonly isTurning: boolean;
}

export interface SkeletonStage {
  /** Another figure: the still one at once, the copies once they wear
   *  something. */
  show(look: FigureLook): void;
  wear(built: BuiltFigure): void;
  resize(size: Size): void;
  /** Says how many copies were bent, and how long that took. */
  frame(now: StageFrame): { readonly bent: number; readonly ms: number };
  /** The ring's handles as they were drawn last. */
  readonly ring: () => GizmoLayout | null;
}

/** Whether any of a figure with its feet at `at` can be on the screen. */
export function isInView(
  view: View,
  size: Size,
  at: Place,
  aspect: number,
): boolean {
  const feet = toScreen(view, size, at);
  // An arm reaches out further than the picture is wide.
  const half = (aspect / 2 + 0.35) * view.px;
  return (
    feet.x > -half &&
    feet.x < size.w + half &&
    feet.y > -0.2 * view.px &&
    feet.y < size.h + 1.2 * view.px
  );
}

/** Draws on `canvas`. Throws when the browser draws no 3D. */
export function createSkeletonStage(canvas: HTMLCanvasElement): SkeletonStage {
  const renderer = new THREE.WebGLRenderer({
    ...{ canvas, antialias: true, alpha: true },
  });
  renderer.setPixelRatio(Math.min(MOST_RATIO, devicePixelRatio));
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 2 * FAR);
  camera.rotation.x = -TILT;
  const right = new THREE.Vector3(1, 0, 0);
  const up = new THREE.Vector3(0, Math.cos(TILT), -Math.sin(TILT));
  const back = new THREE.Vector3(0, Math.sin(TILT), Math.cos(TILT));

  /** Upright pictures are taller than they are, so that from above they are
   *  seen as they are. */
  const stand = (object: THREE.Object3D, at: Place): void => {
    const { x, z } = toGround(at);
    object.position.set(x, 0, z);
    object.scale.set(UNITS, UNITS / Math.cos(TILT), UNITS);
  };
  const gizmo = createGizmo(scene, drawGizmoPictures(), LIFTS);
  const still = new THREE.Group();
  scene.add(still);
  stand(still, { x: 0, y: 0 });

  let look: FigureLook | null = null;
  let copies: { readonly id: PoseId; readonly figure: PosedFigure }[] = [];
  let built: BuiltFigure | null = null;
  let below = 0;
  let ring: GizmoLayout | null = null;
  /** Who comes first in the next frame. */
  let next = 0;

  function clear(): void {
    for (const { figure } of copies) figure.dispose();
    copies = [];
    for (const child of still.children as THREE.Mesh[]) {
      child.geometry.dispose();
      (child.material as THREE.Material).dispose();
    }
    still.clear();
    look?.dispose();
    built = null;
  }

  return {
    show(nextLook) {
      clear();
      look = nextLook;
      const { aspect, maps, uvOf } = look;
      // The picture itself and nothing of the mesh: it is what the points are
      // put on.
      const plane = new THREE.PlaneGeometry(aspect, 1).translate(0, 0.5, 0);
      const uv = plane.getAttribute("uv");
      for (let i = 0; i < uv.count; i++) {
        const [u, v] = uvOf((uv.getX(i) - 0.5) * aspect, 1 - uv.getY(i));
        uv.setXY(i, u, v);
      }
      const picture = new THREE.Mesh(plane, figureMaterial(maps.idle));
      still.add(picture, createShadow());
      copies = POSES.map(({ id }) => {
        const figure = createPosedFigure(nextLook);
        scene.add(figure.object);
        return { id, figure };
      });
    },
    wear(now) {
      built = now;
      for (const { figure } of copies) figure.wear(now.geometry);
      below = now.geometry.skin.below;
      const picture = still.children[0];
      if (picture) picture.position.y = -below;
    },
    resize({ w, h }) {
      renderer.setSize(w, h, false);
    },
    frame({ view, size, places, chosen, isTurning }) {
      const perPx = unitsPerPx(view);
      const [halfW, halfH] = [(size.w / 2) * perPx, (size.h / 2) * perPx];
      Object.assign(camera, { left: -halfW, right: halfW });
      Object.assign(camera, { top: halfH, bottom: -halfH });
      camera.updateProjectionMatrix();
      camera.position
        .set(0, 0, 0)
        .addScaledVector(right, view.x * UNITS)
        .addScaledVector(up, view.y * UNITS)
        .addScaledVector(back, FAR);

      const begin = performance.now();
      const seconds = begin / 1000;
      let bent = 0;
      let isSpent = false;
      const first = next;
      for (let n = 0; n < copies.length; n++) {
        const i = (first + n) % copies.length;
        const { id, figure } = copies[i]!;
        const place = places[id];
        stand(figure.object, place);
        const isSeen =
          look !== null && isInView(view, size, place, look.aspect);
        figure.object.visible = isSeen;
        if (!isSeen || isSpent || built === null) continue;
        const now = built.player?.(
          id,
          seconds,
          THREE.MathUtils.degToRad(place.turnDeg),
        );
        figure.update(now?.moment ?? AT_REST, now?.loud ?? 0);
        bent++;
        next = (i + 1) % copies.length;
        isSpent = performance.now() - begin > BUDGET_MS;
      }
      const ms = performance.now() - begin;

      const place = chosen === null || look === null ? null : places[chosen];
      ring =
        place &&
        gizmoLayout(
          {
            centre: { ...toGround(place), y: 0 },
            headingDeg: compassOf(place.turnDeg),
            ...{ turns: true, extent: null, locked: false },
          },
          perPx,
        );
      gizmo.update(
        ring && {
          layout: ring,
          spritePerPx: perPx,
          groundY: () => 0,
          hovered: isTurning ? "turn" : null,
        },
      );
      renderer.render(scene, camera);
      return { bent, ms };
    },
    ring: () => ring,
  };
}
