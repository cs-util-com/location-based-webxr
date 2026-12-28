/**
 * The canvas as a floor that is seen a little from above: a place higher on
 * the canvas is further back on it. Here places of the one become places of
 * the other, so that a ring lies on the ground and the handles of the tour
 * editor work on it.
 *
 * Sidecar: `canvas-ground.ts.md`.
 */

import { norm360, type GroundSpot } from "../../editor3d/gizmo-maths";
import type { Place, View } from "./canvas-view";

/** How far from above, radians. More makes a ring rounder, and a figure that
 *  is behind another one stand less far behind it. */
export const TILT = (20 * Math.PI) / 180;
/** So many units of the 3D scene are one height of the figure: the ring of
 *  the editor is made for things of a few metres. */
export const UNITS = 4;

export const toGround = ({ x, y }: Place): GroundSpot => ({
  x: x * UNITS,
  z: (-y / Math.sin(TILT)) * UNITS,
});

/** Units of the scene for one pixel. */
export const unitsPerPx = ({ px }: View): number => UNITS / px;

/** The turn of a copy as the editor's compass has it, where the viewer is in
 *  the south, and back. Each undoes the other. */
export const compassOf = (turnDeg: number): number => norm360(180 - turnDeg);
