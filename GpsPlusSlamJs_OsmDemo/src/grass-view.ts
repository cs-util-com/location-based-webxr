/**
 * The grass round the camera as the 3D view holds it: the blades of the
 * library (`osm-h3/three`), in the colour the painted ground has under each
 * patch, and the answer to whether any of it moves in this picture.
 *
 * A FILE OF ITS OWN because `BuildingView` builds a `WebGLRenderer` and
 * cannot be constructed in a unit test; this part needs no GPU.
 *
 * @see grass-view.ts.md
 */

import {
  installGroundPaint,
  type GroundPaintUniforms,
} from "gps-plus-slam-app-framework/visualization/ground-paint";
import {
  GRASS_KIND,
  GROUND_CLASS_NAMES,
  GROUND_SHORE_BASE,
  type GrassCover,
  type GroundClass,
  type GroundTint,
} from "osm-h3";
import { GrassField } from "osm-h3/three";
import * as THREE from "three";

import { CITY_LAYER_KEY, GROUND_LAYER } from "./city-shadows.js";
import type { PartShift } from "./held-city.js";

const valueOf = (cls: GroundClass): number =>
  GROUND_CLASS_NAMES.indexOf(cls) + 1;
/** Meadows take tones of their own behind the classes and the field tones. */
const TONES_FROM = GROUND_CLASS_NAMES.length + 11;

/** The paint each kind grows on; the first where the tint says another. */
const PAINT_OF: ReadonlyMap<number, readonly number[]> = new Map([
  [GRASS_KIND.lawn, [valueOf("grass"), valueOf("cemetery")]],
  [GRASS_KIND.park, [valueOf("park")]],
  [GRASS_KIND.meadow, [valueOf("meadow"), valueOf("orchard")]],
  [GRASS_KIND.rough, [valueOf("scrub"), valueOf("meadow")]],
  [GRASS_KIND.open, [0]],
]);

export class GrassView {
  private readonly field: GrassField;
  private tint: GroundTint | undefined;
  private weights: readonly number[] | undefined;
  /** The colours of the palette in the looks of now, linear. */
  private palette: readonly THREE.Color[] = [];
  private neutralRgb = 0;
  private shift: PartShift = { x: 0, y: 0, up: 0 };

  /**
   * `paint`: the noise of the painted ground, so that blades have it too.
   * `isStill`: nothing moves, where the system asks for less motion.
   */
  constructor(
    parent: THREE.Object3D,
    paint: GroundPaintUniforms,
    private readonly isStill: boolean,
  ) {
    this.field = new GrassField((into, x, y, kind) => {
      this.colourAt(into, x + this.shift.x, y + this.shift.y, kind);
    });
    installGroundPaint(this.field.mesh.material, paint);
    // Shadows fall on it as on the ground.
    this.field.mesh.userData[CITY_LAYER_KEY] = GROUND_LAYER;
    parent.add(this.field.mesh);
  }

  get object(): THREE.Object3D {
    return this.field.mesh;
  }

  /** What the last `follow` drew, for the readouts and the tests. */
  get drawn(): { readonly patches: number; readonly triangles: number } {
    return this.field.drawn;
  }

  /**
   * Plants `cover`, moved by `shift` into the frame of now; undefined plants
   * none.
   */
  show(cover: GrassCover | undefined, shift: PartShift | undefined): void {
    this.field.show(cover);
    if (shift === undefined) return;
    this.shift = shift;
    this.field.mesh.position.set(shift.x, shift.up, -shift.y);
  }

  /** The ground's paint, in the frame of now. */
  setTint(tint: GroundTint | undefined): void {
    if (tint === this.tint) return;
    this.tint = tint;
    this.mix();
  }

  /** The time of day's mix of a tint that has looks. */
  setLookWeights(weights: readonly number[] | undefined): void {
    this.weights = weights;
    this.mix();
  }

  private mix(): void {
    const { tint, weights = [1] } = this;
    const looks = tint?.lookPalettes ?? (tint ? [tint.palette] : []);
    const shares = tint?.lookPalettes === undefined ? [1] : weights;
    const one = new THREE.Color();
    this.palette = (looks[0] ?? []).map((_, i) => {
      const sum = new THREE.Color(0);
      looks.forEach((palette, k) => {
        one.setHex(palette[i]!).multiplyScalar(shares[k] ?? 0);
        sum.add(one);
      });
      return sum;
    });
  }

  private colourAt(
    into: THREE.Color,
    x: number,
    y: number,
    kind: number,
  ): void {
    const wanted = PAINT_OF.get(kind) ?? [0];
    const painted = this.paintAt(x, y);
    const isTone = kind === GRASS_KIND.meadow && painted >= TONES_FROM;
    const value =
      isTone || wanted.includes(painted) ? painted : (wanted[0] ?? 0);
    const colour = value === 0 ? undefined : this.palette[value];
    if (colour === undefined) into.setHex(this.neutralRgb);
    else into.copy(colour);
  }

  /** The palette entry the ground has at a place of the scene, 0 for none. */
  private paintAt(x: number, y: number): number {
    const { tint } = this;
    if (tint === undefined) return 0;
    const col = Math.floor((x - tint.originX) / tint.texelM);
    const row = Math.floor((y - tint.originY) / tint.texelM);
    if (col < 0 || row < 0 || col >= tint.width || row >= tint.height) return 0;
    const value = tint.classes[row * tint.width + col] ?? 0;
    return value >= GROUND_SHORE_BASE ? value - GROUND_SHORE_BASE : value;
  }

  /**
   * Once per frame, before it is drawn. `isPainted`: whether the painted
   * ground is there to grow on; `neutralRgb`: its colour without a use.
   */
  follow(
    camera: THREE.Camera,
    isPainted: boolean,
    neutralRgb: number,
    atMs: number,
  ): void {
    this.neutralRgb = neutralRgb;
    this.field.follow(camera, isPainted);
    if (!this.isStill) this.field.advance(atMs);
  }

  /** Whether blades that move are near and in the picture. */
  wantsFrame(): boolean {
    return !this.isStill && this.field.moves;
  }

  dispose(): void {
    this.field.dispose();
  }
}
