/**
 * Small models that stand in many places near the camera (cars, tables,
 * signs...), packed so that a page draws all of them in a few calls: every
 * model once, and for each copy its place, size and tint.
 *
 * A KIND is what shares a reach and a limit: one or more models of the same
 * thing. Beyond its limit a kind is seen less far, never cut in the middle of
 * the view.
 *
 * @see near-models.ts.md
 */

import type { EnuPoint } from "./enu.js";
import type { Rgb } from "./feature-colours.js";
import { NearDetailBuilder, type Point3 } from "./near-details.js";

/** How one kind of model is drawn. */
export interface NearModelKindOptions {
  /** How far it is seen, metres. It shrinks away over the last quarter. */
  readonly reachM: number;
  /** The most copies drawn at once: with more in reach, the reach is less. */
  readonly most: number;
  /** Whether it casts a shadow where the page draws shadows. Default false. */
  readonly castsShadow?: boolean;
  /** It stands on a road or path, and goes when those are not drawn. */
  readonly isOnRoad?: boolean;
}

export interface NearModelKind extends NearModelKindOptions {
  readonly name: string;
}

/** One model: its corners are a run of `NearModels.corners`. */
export interface NearModel {
  /** Its index in `NearModels.kinds`. */
  readonly kind: number;
  readonly first: number;
  /** Three for each triangle. */
  readonly count: number;
}

/** Plain buffers: this crosses a worker boundary. */
export interface NearModels {
  readonly kinds: readonly NearModelKind[];
  readonly models: readonly NearModel[];
  /**
   * {@link NEAR_CORNER_FIELDS} numbers for each corner of each triangle: east,
   * up and minus north of the model's foot, metres, and the colour as one
   * number, `0xrrggbb`. {@link COPY_TINT} stands for the copy's own.
   */
  readonly corners: Float32Array;
  /**
   * {@link NEAR_COPY_FIELDS} numbers per copy: east, up, minus north, the turn
   * about the vertical, and the size across, up and along.
   */
  readonly places: Float32Array;
  /** Per copy: its index in `models`. */
  readonly modelOf: Uint16Array;
  /** Per copy: sRGB red, green and blue. */
  readonly tints: Uint8Array;
}

export const NEAR_CORNER_FIELDS = 4;
export const NEAR_COPY_FIELDS = 7;

/** A face painted in it takes the tint of each copy. */
export const COPY_TINT: Rgb = 0xffffff;

/** What a copy has of its own. */
export interface NearCopy {
  /** Where the model's north looks; any length. Default north. */
  readonly facing?: EnuPoint;
  /** Factors across, along the facing, and up. Default 1 each. */
  readonly size?: readonly [across: number, along: number, up: number];
  /** The colour of what is {@link COPY_TINT} in the model. Default white. */
  readonly tint?: Rgb;
}

/** A model as `NearModelBuilder.model` gave it out. */
export type NearModelId = number & { readonly of: "near model" };

/** Collects the models of a city and where they stand. */
export class NearModelBuilder {
  private readonly kinds: NearModelKind[] = [];
  private readonly models: NearModel[] = [];
  private readonly corners: number[] = [];
  private readonly places: number[] = [];
  private readonly modelOf: number[] = [];
  private readonly tints: number[] = [];

  /**
   * A new kind; what it gives back adds its models. `draw` paints one with its
   * foot at 0, 0, 0 and its front to the north, in metres.
   *
   * RangeError for a reach that is not positive or a limit below 1.
   */
  kind(
    name: string,
    options: NearModelKindOptions,
  ): (draw: (model: NearDetailBuilder) => void) => NearModelId {
    const { reachM, most } = options;
    if (!(reachM > 0 && reachM < Infinity && most >= 1)) {
      throw new RangeError(
        `${name}: no reach of ${reachM} m with at most ${most} copies`,
      );
    }
    const kind = this.kinds.push({ name, ...options }) - 1;
    return (draw) => {
      const out = new NearDetailBuilder().at({ x: 0, y: 0 }, reachM);
      draw(out);
      const { positions, paint, indices } = out.build();
      const first = this.corners.length / NEAR_CORNER_FIELDS;
      for (const i of indices) {
        const [r, g, b] = paint.subarray(i * 4, i * 4 + 3);
        this.corners.push(
          ...positions.subarray(i * 3, i * 3 + 3),
          r! * 0x10000 + g! * 0x100 + b!,
        );
      }
      const id = this.models.push({ kind, first, count: indices.length }) - 1;
      return id as NearModelId;
    };
  }

  /**
   * Stands a copy with its foot at `p`. One with a number that is not finite,
   * or a size that is not positive, is left out.
   */
  put(
    model: NearModelId,
    p: Point3,
    {
      facing = { x: 0, y: 1 },
      size = [1, 1, 1],
      tint = COPY_TINT,
    }: NearCopy = {},
  ): void {
    const turn = -Math.atan2(facing.x, facing.y);
    const [across, along, up] = size;
    if (!Number.isFinite(p.x + p.y + p.h + turn + across + along + up)) return;
    if (!(across > 0 && along > 0 && up > 0)) return;
    this.places.push(p.x, p.h, -p.y, turn, across, up, along);
    this.modelOf.push(model);
    this.tints.push((tint >> 16) & 0xff, (tint >> 8) & 0xff, tint & 0xff);
  }

  /** All of it; undefined when nothing stands anywhere. */
  build(): NearModels | undefined {
    if (this.modelOf.length === 0) return undefined;
    return {
      kinds: this.kinds,
      models: this.models,
      corners: Float32Array.from(this.corners),
      places: Float32Array.from(this.places),
      modelOf: Uint16Array.from(this.modelOf),
      tints: Uint8Array.from(this.tints),
    };
  }
}
