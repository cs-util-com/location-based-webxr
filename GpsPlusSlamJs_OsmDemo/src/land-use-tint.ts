/**
 * The land-use tint on the demo's lit ground material: which tint is applied,
 * whether it shows, and what colour the material has without one.
 *
 * WHY A MODULE AND NOT THREE FIELDS IN `building-view.ts`. Three inputs
 * decide what the ground shows - the tint of the latest full build, the
 * "land-use colours" layer switch, and the ground appearance (the height ramp
 * swaps in another material, so the tint is off there) - and they arrive at
 * different times: a build reply, a click on the switch, a pick in the ground
 * menu. Spread over the view they would be three places that each have to
 * remember the other two. Here one rule says it: drawn = a tint is applied
 * AND wanted AND not the ramp.
 *
 * THE MATERIAL COLOUR HAS ONE OWNER IN BOTH STATES. With a tint applied the
 * material is white and the patch multiplies by the tint's neutral (the
 * scheme's ground) or a class colour; without one the material carries the
 * scheme's ground itself. `setGroundColour` stores the ground and writes it
 * only while no tint is applied, so switching the tint off never squares the
 * neutral and dropping a tint never restores a stale colour.
 *
 * BEFORE THE FIRST CITY the ground wears the colour that city will bring
 * (`expectGround`), or it would change colour when the city comes. Not with
 * the tint off or under the height ramp: those keep the material's own grey.
 *
 * @see land-use-tint.ts.md
 */

import type * as THREE from "three";
import type { GroundTint } from "osm-h3";
import {
  applyGroundTint,
  type AppliedGroundTint,
  type GroundShoreRange,
  type NaturalGround,
} from "osm-h3/three";

import type { GroundAppearance } from "./ground-mode.js";

export interface LandUseTint {
  /**
   * The tint of the latest full build, or `undefined` when the build carried
   * none. Replaces (and frees) the previous one; the same object again is a
   * no-op.
   */
  setTint(tint: GroundTint | undefined): void;
  /** The "land-use colours" layer switch. */
  setWanted(wanted: boolean): void;
  /** The ground appearance; `ramp` hides the tint. */
  setAppearance(appearance: GroundAppearance): void;
  /**
   * The scheme's ground as a packed sRGB `0xrrggbb`: the material colour while
   * no tint is applied. `RangeError` for anything but an integer in range.
   */
  setGroundColour(rgb: number): void;
  /**
   * The ground the coming city will bring, packed sRGB: shown until
   * `setGroundColour`, while the tint is wanted and the ground is not the
   * ramp. `RangeError` like `setGroundColour`.
   */
  expectGround(rgb: number): void;
  /**
   * The time-of-day blend's normalised look weights, or undefined for none.
   * Applied to a tint built with looks (`GroundTint.lookPalettes`), now and
   * to every later one; a tint without looks ignores them. RangeError (from
   * the tint) for a count other than its looks.
   */
  setLookWeights(weights: readonly number[] | undefined): void;
  /**
   * The ground without any land use, packed sRGB: the applied tint's own
   * neutral, or the ground (the expected one before the first city) where
   * none is applied or it is in looks.
   */
  neutral(): number;
  /**
   * Where the water's shore is drawn as land, because the exact water lies
   * over it; undefined for nowhere. Kept for every later tint.
   */
  setShore(range: GroundShoreRange | undefined): void;
  /** Whether the tint is drawn now. */
  showing(): boolean;
  /** Frees the applied tint and leaves the material with the ground colour. */
  dispose(): void;
}

export interface LandUseTintOptions {
  /** Starts wanted (the layer's default is on). */
  readonly wanted?: boolean;
  readonly appearance?: GroundAppearance;
  /** The renderer's maximum anisotropy, for a grazing view of the texture. */
  readonly anisotropy?: number;
  /** What the `natural` appearance draws the classes with, asked when it does. */
  readonly natural?: () => NaturalGround;
}

/** Controls the land-use tint on `material`, which starts untinted. */
export function landUseTint(
  material: THREE.MeshStandardMaterial,
  options: LandUseTintOptions = {},
): LandUseTint {
  let wanted = options.wanted ?? true;
  let appearance: GroundAppearance = options.appearance ?? "plain";
  let groundRgb = material.color.getHex();
  let expectedRgb: number | undefined;
  let current: GroundTint | undefined;
  let applied: AppliedGroundTint | undefined;
  let lookWeights: readonly number[] | undefined;
  let shore: GroundShoreRange | undefined;

  const wantedNow = (): boolean => wanted && appearance !== "ramp";
  // A tint baked in looks fades to a neutral that moves with the blend, so
  // it takes the ground colour and the weights; a fixed tint keeps its own.
  const natural = (): NaturalGround | undefined =>
    appearance === "natural" ? options.natural?.() : undefined;
  const looked = (): boolean =>
    current?.lookPalettes !== undefined && natural() === undefined;
  const applyLooks = (): void => {
    if (applied === undefined || !looked()) return;
    applied.setNeutral(groundRgb);
    if (lookWeights !== undefined) applied.setLookWeights(lookWeights);
  };
  const untinted = (): number =>
    wantedNow()
      ? (natural()?.neutral() ?? expectedRgb ?? groundRgb)
      : groundRgb;
  const sync = (): void => {
    if (applied === undefined) material.color.setHex(untinted());
    else applied.setEnabled(wantedNow());
  };
  const drop = (): void => {
    applied?.dispose();
    applied = undefined;
    material.color.setHex(untinted());
  };
  const checked = (rgb: number): number => {
    if (!Number.isInteger(rgb) || rgb < 0 || rgb > 0xffffff) {
      throw new RangeError(`ground colour ${String(rgb)} is not 0xrrggbb`);
    }
    return rgb;
  };

  const apply = (): void => {
    drop();
    if (current === undefined) return;
    const ground = natural();
    applied = applyGroundTint(material, current, {
      enabled: wantedNow(),
      anisotropy: options.anisotropy ?? 1,
      ...(ground === undefined ? {} : { natural: ground }),
    });
    applied.setShore(shore);
    applyLooks();
  };

  return {
    setTint(tint) {
      if (tint === current) return;
      current = tint;
      apply();
    },
    setShore(range) {
      if (range === shore) return;
      shore = range;
      applied?.setShore(range);
    },
    setWanted(next) {
      wanted = next;
      sync();
    },
    setAppearance(next) {
      const redrawn = (next === "natural") !== (appearance === "natural");
      appearance = next;
      // The two grounds are two programs over the same raster.
      if (redrawn) apply();
      else sync();
    },
    setGroundColour(rgb) {
      groundRgb = checked(rgb);
      expectedRgb = undefined;
      if (applied === undefined) material.color.setHex(untinted());
      else applyLooks();
    },
    expectGround(rgb) {
      expectedRgb = checked(rgb);
      sync();
    },
    setLookWeights(weights) {
      lookWeights = weights;
      applyLooks();
    },
    neutral() {
      if (applied === undefined) return untinted();
      if (looked()) return groundRgb;
      return natural()?.neutral() ?? current?.palette[0] ?? groundRgb;
    },
    showing: () => applied !== undefined && wantedNow(),
    dispose() {
      drop();
      current = undefined;
    },
  };
}
