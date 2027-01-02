/**
 * The grass of the city as the 3D view holds it: which map of it is drawn, on
 * which ground, in whose colours, and when the wind in it asks for a frame.
 *
 * A FILE OF ITS OWN because `BuildingView` builds a `WebGLRenderer` and cannot
 * be constructed in a unit test; this part needs no GPU.
 *
 * @see grass-view.ts.md
 */

import type * as THREE from "three";
import {
  metresPerDegreeAt,
  type GrassCover,
  type GroundTint,
  type HeightfieldData,
  type LatLng,
} from "osm-h3";
import { GrassField } from "osm-h3/three";

import type { PartShift } from "./held-city.js";

/** The longest step of the clock: a pause does not make the blades jump. */
const LONGEST_STEP_S = 0.1;

/**
 * A degree of longitude is taken at a whole tenth of a degree of latitude: the
 * same tuft at every visit, whichever place nearby a link names.
 */
const LATITUDES_PER_DEGREE = 10;

const wantsLessMotion = (): boolean =>
  typeof matchMedia === "function" &&
  matchMedia("(prefers-reduced-motion: reduce)").matches;

export class GrassView {
  readonly field: GrassField;
  private tint: GroundTint | undefined;
  private weights: readonly number[] | undefined;
  private lastMs: number | undefined;
  private seconds = 0;

  /** `isStill`: for a visitor who asked their device for less motion. */
  constructor(
    parent: THREE.Object3D,
    private readonly isStill = wantsLessMotion(),
  ) {
    this.field = new GrassField(parent);
  }

  /** Where the scene's origin lies: it settles which tuft stands where. */
  setOrigin({ lat, lng }: LatLng): void {
    const near = Math.round(lat * LATITUDES_PER_DEGREE) / LATITUDES_PER_DEGREE;
    const { east, north } = metresPerDegreeAt(near);
    this.field.setOffset(lng * east, lat * north);
  }

  /** The ground as drawn; undefined is flat. */
  setTerrain(ground: HeightfieldData | undefined): void {
    this.field.setHeights(ground);
  }

  /** The paint of the ground; none, no grass. */
  setTint(tint: GroundTint | undefined): void {
    if (tint === this.tint) return;
    this.tint = tint;
    this.recolour();
  }

  setLookWeights(weights: readonly number[] | undefined): void {
    this.weights = weights;
    this.recolour();
  }

  private recolour(): void {
    if (this.tint !== undefined) this.field.setColours(this.tint, this.weights);
  }

  /** The grass of a build, moved by `shift` into the frame of now. */
  show(cover: GrassCover | undefined, shift: PartShift | undefined): void {
    this.field.setCover(cover, shift);
  }

  /** Once a frame, before it is drawn. `isPainted`: the tint is on screen. */
  follow(camera: THREE.Camera, isPainted: boolean, atMs: number): void {
    const step = this.isStill ? 0 : (atMs - (this.lastMs ?? atMs)) / 1000;
    this.seconds += Math.min(LONGEST_STEP_S, Math.max(0, step));
    this.lastMs = atMs;
    this.field.advance(this.seconds);
    this.field.follow(camera, isPainted && this.tint !== undefined);
  }

  /** Whether blades near enough to be seen moving are in this picture. */
  get moves(): boolean {
    return !this.isStill && this.field.moves;
  }

  dispose(): void {
    this.field.dispose();
  }
}
