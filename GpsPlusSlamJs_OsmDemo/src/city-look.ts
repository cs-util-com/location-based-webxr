/**
 * The city's look on the page: which colours the drawn city wears and how
 * bright its neutral surfaces are. One owner for the scheme of the mesh
 * being drawn, the time-of-day look weights, the shared look mix, the
 * plates' colour, the scheme's brightness trim and the noon gain, so a
 * rebuilt city, a new set of weights and a scheme switch all read the same
 * held values. Three.js objects only; the state the app is about (the
 * scheme chosen, the sun) lives in the store, and this holds what was last
 * drawn from it.
 *
 * @see city-look.ts.md
 */

import type * as THREE from "three";
import {
  createLookMix,
  setTreeLookWeights,
  setTrimWeights,
  type LookMix,
} from "osm-h3/three";

import {
  AR_COLOUR_SCHEME,
  colourSchemeOf,
  MAX_BRIGHTNESS_TRIM,
  MIN_BRIGHTNESS_TRIM,
} from "./colour-schemes.js";
import type { GroundSlopeColours } from "./ground-slope-colours.js";
import { TIME_OF_DAY } from "./look-choice.js";
import { CityParts } from "./city-parts.js";
import type { PlacedCity } from "./held-city.js";
import {
  applySurfaceGain,
  LANDUSE_PLATE_TAG,
  NEUTRAL_CONTEXT,
  type BuildingStats,
  type MeshLayerContext,
  type MeshLayers,
} from "./mesh-layers.js";
import { mixedPageLook, waterOf } from "./mixed-page-look.js";

/** What the city look writes to beyond its own objects (`CityLook`). */
export interface CityLookTargets {
  /** The city's root: buildings, roads, plates and trees are drawn under it. */
  readonly root: THREE.Object3D;
  /**
   * The ground's material colour (sRGB `0xrrggbb`), its slope colours and
   * the scheme's water (sRGB).
   */
  readonly setGroundColours: (
    ground: number,
    slope: GroundSlopeColours,
    water: number,
  ) => void;
  /** The ground and the water until the first `setGroundColours` (sRGB). */
  readonly expectGround: (ground: number, water: number) => void;
  /** The land-use tint's look weights; undefined for a fixed scheme. */
  readonly setLandUseLookWeights: (
    lookWeights: readonly number[] | undefined,
  ) => void;
}

/** The caller's part of a draw context: the look decides the plates and the mix. */
export type CityDrawContext = Omit<
  MeshLayerContext,
  "drawnHostLayers" | "looks" | "plateColour"
>;

/**
 * The smallest weight move that re-mixes the drawn trees: one 8-bit step.
 * Their mix is a CPU pass over every tree instance, the one cost of a sun
 * step that grows with the city; the looks' colours are 8-bit, so a move
 * below one step per weight shifts a tree by about one display step at
 * most, which a moving sun hides. A move onto a plateau (a weight of
 * exactly 1) always re-mixes, so a plateau shows its look exactly.
 *
 * WHEN IT SAVES ANYTHING. The timelapse plays 18 degrees of sun (12 to -6)
 * in T seconds; across a blend of width w degrees a frame at 60 fps moves
 * a weight by about 18 / (60 T w). That is under one step only for
 * T > 76.5 / w seconds: above about 26 s in the 3 degree day to golden
 * blend, 38 s in the 2 degree golden to dusk blend, 51 s in the 1.5 degree
 * dusk to blue blend (twice that at 30 fps). A shorter timelapse re-mixes
 * the trees on every frame of a blend; the real clock re-mixes on each of
 * its 10 s steps inside a blend, which costs one mix per 10 s.
 */
export const TREE_MIX_STEP = 1 / 255;

/**
 * Whether trees mixed at `mixed` must be re-mixed for `next`: never mixed,
 * a weight moved by `TREE_MIX_STEP`, or `next` reaches a plateau (an exact
 * 1) that `mixed` had not.
 */
function treesNeedMix(
  next: readonly number[],
  mixed: readonly number[] | undefined,
): boolean {
  if (mixed === undefined) return true;
  return next.some((w, k) => {
    const before = mixed[k] ?? 0;
    return Math.abs(w - before) >= TREE_MIX_STEP || (w === 1 && before !== 1);
  });
}

/**
 * The page's city look (see the file header). Every setter is a uniform,
 * colour or material write, never a rebuild.
 */
export class CityLook {
  /** The shared mix every look material of a time-of-day build reads. */
  readonly mix: LookMix = createLookMix();
  private surfaceGain = 1;
  private brightnessTrim = 1;
  private weights: readonly number[] | undefined;
  private scheme: string | undefined;
  private plateColour = colourSchemeOf(undefined).ground.plates;
  /** The weights the drawn trees were last mixed at. */
  private treeWeights: readonly number[] | undefined;
  /**
   * The last weights there were, kept under a fixed scheme: right after a
   * switch the parts of the time-of-day build are still drawn until each is
   * replaced, on the mix as it stood.
   */
  private mixWeights: readonly number[] | undefined;
  private readonly parts: CityParts;

  constructor(private readonly targets: CityLookTargets) {
    this.parts = new CityParts(targets.root);
  }

  /** The look weights last set, or undefined while a fixed scheme is drawn. */
  get lookWeights(): readonly number[] | undefined {
    return this.weights;
  }

  /** The scheme last followed, AR's for a build that names none. */
  get drawnScheme(): string | undefined {
    return this.scheme;
  }

  /** The surface gain times the trim, as the neutral surfaces wear it. */
  get neutralSurfaceFactor(): number {
    return this.surfaceGain * this.brightnessTrim;
  }

  /**
   * Follows the scheme a drawn mesh was BUILT in (`mesh.colourScheme`),
   * never the viewer's choice, so the ground never changes before the
   * buildings it belongs with: a time-of-day build takes `lookWeights`,
   * a fixed scheme its own ground, slope, plates and brightness trim.
   */
  followScheme(
    scheme: string | undefined,
    lookWeights: readonly number[],
  ): void {
    if (scheme === TIME_OF_DAY) {
      this.setLookWeights(lookWeights);
      this.scheme = scheme;
      return;
    }
    const look = colourSchemeOf(scheme);
    this.setLookWeights(undefined);
    this.targets.setGroundColours(
      look.city.ground,
      look.ground.slope,
      waterOf(look),
    );
    this.setPlateColour(look.ground.plates);
    this.setBrightnessTrim(look.brightnessTrim);
    this.scheme = scheme ?? AR_COLOUR_SCHEME;
  }

  /**
   * Announces the scheme of the city still to come, so the empty ground is
   * already in its colour. Nothing counts as drawn by it, and once a city is
   * drawn it does nothing.
   */
  expectScheme(scheme: string, lookWeights: readonly number[]): void {
    if (this.scheme !== undefined) return;
    if (scheme === TIME_OF_DAY) {
      const { ground, water } = mixedPageLook(lookWeights);
      this.targets.expectGround(ground, water);
      return;
    }
    const look = colourSchemeOf(scheme);
    this.targets.expectGround(look.city.ground, waterOf(look));
  }

  /**
   * The time-of-day blend's normalised look weights (one per
   * `TIME_OF_DAY_LOOKS` entry), or undefined for a fixed scheme. With
   * weights everything the looks colour follows them at once: the ground
   * and slope, the plates, the land-use tint, the drawn trees (a CPU mix,
   * redone only once a weight has moved by `TREE_MIX_STEP` since the last)
   * and the buildings and roads (the trim weights carry each look's
   * brightness trim, so the material trim goes to 1). RangeError for
   * weights `mixedPageLook` refuses; nothing changes then.
   */
  setLookWeights(lookWeights: readonly number[] | undefined): void {
    if (lookWeights === undefined) {
      this.weights = undefined;
      this.treeWeights = undefined;
      this.targets.setLandUseLookWeights(undefined);
      return;
    }
    const mixed = mixedPageLook(lookWeights);
    this.weights = lookWeights;
    this.mixWeights = lookWeights;
    setTrimWeights(this.mix, mixed.trimWeights);
    this.setBrightnessTrim(1);
    this.targets.setLandUseLookWeights(lookWeights);
    if (treesNeedMix(lookWeights, this.treeWeights)) {
      setTreeLookWeights(this.targets.root.children, lookWeights);
      this.treeWeights = lookWeights;
    }
    this.setPlateColour(mixed.plates);
    this.targets.setGroundColours(mixed.ground, mixed.slope, mixed.water);
  }

  /**
   * A fixed scheme's brightness trim, multiplied into the noon gain on the
   * neutral surfaces (buildings and roads) and nothing else. RangeError
   * outside the schemes' trim range. Returns whether it changed.
   */
  setBrightnessTrim(trim: number): boolean {
    if (
      !Number.isFinite(trim) ||
      trim < MIN_BRIGHTNESS_TRIM ||
      trim > MAX_BRIGHTNESS_TRIM
    ) {
      throw new RangeError(
        `brightness trim ${String(trim)} is outside ${MIN_BRIGHTNESS_TRIM}-${MAX_BRIGHTNESS_TRIM}`,
      );
    }
    if (trim === this.brightnessTrim) return false;
    this.brightnessTrim = trim;
    applySurfaceGain(this.targets.root, this.neutralSurfaceFactor);
    return true;
  }

  /** The noon gain (`surfaceGainAt`); RangeError unless positive and finite. */
  setSurfaceGain(gain: number): void {
    applySurfaceGain(this.targets.root, gain * this.brightnessTrim);
    this.surfaceGain = gain;
  }

  /**
   * Brings the root to `city` in the held look: parts already drawn stay as
   * they are, new ones are added and replaced ones removed
   * (`city-parts.ts`). A part built for the time of day draws on the shared
   * mix, its trees mixed; the plates wear the held colour and the neutral
   * surfaces the held gain and trim (new meshes arrive at 1). Returns the
   * counters of what is drawn.
   */
  draw(
    city: PlacedCity,
    layers: MeshLayers | undefined,
    context: CityDrawContext | undefined,
  ): BuildingStats {
    const weights = this.mixWeights;
    const drawsLooks = (scheme: string | undefined) =>
      scheme === TIME_OF_DAY && weights !== undefined;
    const { added, stats } = this.parts.draw(city, {
      layers,
      context: {
        ...(context ?? NEUTRAL_CONTEXT),
        plateColour: this.plateColour,
      },
      looksOf: (part) => (drawsLooks(part.colourScheme) ? this.mix : undefined),
    });
    // NEW TREES ARE ALWAYS MIXED, at the weights held now. When those are not
    // the weights the standing trees wear, every tree is: the next move is
    // measured from one set of weights for all of them.
    if (
      weights !== undefined &&
      city.parts.some(({ part }) => drawsLooks(part.colourScheme))
    ) {
      setTreeLookWeights(
        weights === this.treeWeights ? added : this.targets.root.children,
        weights,
      );
      this.treeWeights = weights;
    }
    applySurfaceGain(this.targets.root, this.neutralSurfaceFactor);
    return stats;
  }

  /** Removes and disposes everything drawn. */
  clear(): void {
    this.parts.clear();
  }

  /** Recolours the drawn plates and holds the colour for the next draw. */
  private setPlateColour(hex: number): void {
    this.plateColour = hex;
    this.targets.root.traverse((object) => {
      if (object.userData[LANDUSE_PLATE_TAG] !== true) return;
      const material = (object as THREE.Mesh).material as
        THREE.MeshStandardMaterial | undefined;
      material?.color.setHex(hex);
    });
  }
}
