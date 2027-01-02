/**
 * What one kind of natural ground is: its colours, how it meets its
 * neighbours, and the GLSL that draws its surface. Each kind is a file in
 * `kinds/`; `blend.ts` decides where which one lies.
 *
 * @see kind.ts.md
 */
import { BARE_GROUND } from "../../mesh/bare-ground.js";
import {
  GROUND_CLASS_NAMES,
  type GroundClass,
} from "../../mesh/ground-tint.js";

/** A kind of ground. Its file changes nothing but its own surface. */
export interface GroundKind {
  /** Letters only: the GLSL function is `ground_<name>`. */
  readonly name: string;
  /**
   * The colour of each byte of the class raster it draws, sRGB, in a green
   * season of a mild climate; null keeps the colour of the city's scheme.
   */
  readonly tones: ReadonlyMap<number, number | null>;
  /** How far its border wanders from the mapped line, metres. */
  readonly raggedM: number;
  /** How wide it goes over into a neighbour, metres. */
  readonly softM: number;
  /** How much of the wear beside a path it takes, 0 to 1. */
  readonly wear: number;
  /** The steepness (1 - the normal's up) from which it is rock; 2 is never. */
  readonly rockFrom: number;
  /** How much of its colour is living grass or leaves: it fades when dry. */
  readonly green: number;
  /**
   * `vec3 ground_<name>( GroundPlace g )`: the linear colour there, which is
   * `g.tone` on average, so that the ground does not change with distance.
   * It samples no texture by itself: it may run inside a branch.
   */
  readonly glsl: string;
}

/** The raster's byte of a class. */
export const byteOf = (cls: GroundClass): number =>
  GROUND_CLASS_NAMES.indexOf(cls) + 1;

/** The raster's bytes of field parcels, meadow tones and their outlines. */
export const FIELD_BYTES = Array.from({ length: 10 }, (_, i) => 28 + i);
export const MEADOW_BYTES = Array.from({ length: 4 }, (_, i) => 38 + i);
export const FIELD_MARGIN_BYTE = 42;
export const MEADOW_MARGIN_BYTE = 43;

/** One more than the largest byte of the raster without a shore mark. */
export const GROUND_BYTES = BARE_GROUND.earth + 1;

/** `classes` mapped to one colour each. */
export const tonesOf = (
  tones: Partial<Record<GroundClass, number | null>>,
): [number, number | null][] =>
  Object.entries(tones).map(([cls, rgb]) => [byteOf(cls as GroundClass), rgb]);

/** An sRGB colour as a linear GLSL `vec3`. */
export function glslRgb(rgb: number): string {
  const linear = (byte: number) => {
    const c = byte / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const parts = [rgb >> 16, (rgb >> 8) & 255, rgb & 255].map((b) =>
    linear(b).toFixed(4),
  );
  return `vec3( ${parts.join(", ")} )`;
}
