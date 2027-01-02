/**
 * The link key `grass=c` in the 3D view: joins the tufts of `osm-h3/three` to
 * the page's ground, its clock and its frames.
 *
 * @see grass-tufts.ts.md
 */

import type * as THREE from "three";
import type { MeadowTufts } from "osm-h3";
import { MeadowTuftView, patchMeadowGround } from "osm-h3/three";
import { chainShaderPatch } from "gps-plus-slam-app-framework/utils/chain-shader-patch";

import type { PartShift } from "./held-city.js";

/** A frame after a pause moves the wind no further than this, seconds. */
const LONGEST_STEP_S = 0.1;

/** What the view says of its ground, every frame. */
export interface GrassGround {
  /** Whether the ground wears its land use: a tuft takes its colour from it. */
  readonly isPainted: boolean;
  /** Whether the map's ground is there at all: not in AR. */
  readonly isWanted: boolean;
  /** Writes the linear colour of a value of the land-use paint. */
  readonly colour: (value: number, to: THREE.Color) => void;
}

export interface GrassTufts {
  /** Once, after the ground's other patches and before its first draw. */
  paintGround(
    material: THREE.Material,
    offset: { readonly value: THREE.Vector2 },
  ): void;
  show(built: MeadowTufts | undefined, shift: PartShift | undefined): void;
  /** Once per frame, before it is drawn. */
  follow(
    camera: THREE.PerspectiveCamera,
    atMs: number,
    ground: GrassGround,
  ): void;
  /** Whether grass that moves is close enough in the picture to be seen. */
  wantsFrame(): boolean;
  dispose(): void;
}

export function createGrassTufts(
  parent: THREE.Object3D,
  { isStill }: { readonly isStill: boolean },
): GrassTufts {
  const view = new MeadowTuftView(parent);
  let seconds = 0;
  let lastMs: number | undefined;
  return {
    paintGround(material, offset) {
      chainShaderPatch(
        material,
        (shader) => {
          patchMeadowGround(shader, offset);
        },
        "meadow-ground",
      );
    },
    show(built, shift) {
      view.show(built, shift);
    },
    follow(camera, atMs, { isPainted, isWanted, colour }) {
      const step = (atMs - (lastMs ?? atMs)) / 1000;
      lastMs = atMs;
      if (!isStill && step > 0) seconds += Math.min(step, LONGEST_STEP_S);
      view.follow(camera, isWanted && isPainted, colour, seconds);
    },
    // THE FULL FORM IS WHAT IS CLOSE: farther off the wind is under a pixel.
    wantsFrame: () => !isStill && view.drawn.near > 0,
    dispose() {
      view.dispose();
    },
  };
}
