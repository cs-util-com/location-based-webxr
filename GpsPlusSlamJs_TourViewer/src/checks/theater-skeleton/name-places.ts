/**
 * Where the names of the points stand: in a column on each side of the
 * figure, none over another.
 *
 * Sidecar: `name-places.ts.md`.
 */

import type { Box, Place } from "./canvas-view";

export interface NameToPlace<Name extends string> {
  readonly name: Name;
  /** Its point on the screen. */
  readonly at: Place;
  readonly side: "left" | "right";
  readonly width: number;
}
export interface PlacedName<Name extends string> {
  readonly name: Name;
  readonly left: number;
  readonly top: number;
  /** Where the line to its point begins. */
  readonly from: Place;
}

/** Pixels: between two names, and to the figure and the edge. */
export const NAMES = Object.freeze({ height: 22, air: 16, edge: 6 });

/**
 * The names whose points are within `free`, as near to their points as it
 * goes. `figure` is what they stand beside while there is room.
 */
export function placeNames<Name extends string>(
  names: readonly NameToPlace<Name>[],
  figure: Box,
  free: Box,
): PlacedName<Name>[] {
  const { height, air, edge } = NAMES;
  const seen = names.filter(
    ({ at }) =>
      at.x >= free.left &&
      at.x <= free.right &&
      at.y >= free.top &&
      at.y <= free.bottom,
  );
  return (["left", "right"] as const).flatMap((side) => {
    const own = seen
      .filter((one) => one.side === side)
      .sort((a, b) => a.at.y - b.at.y);
    /** As high as it can stand with those before it, then as low as it must
     *  for those after it. */
    const tops: number[] = [];
    for (const { at } of own) {
      const least = tops.length > 0 ? tops.at(-1)! + height : free.top;
      tops.push(Math.max(least, at.y - height / 2));
    }
    for (let i = own.length - 1, most = free.bottom; i >= 0; i--) {
      most -= height;
      tops[i] = Math.min(tops[i]!, most);
      most = tops[i]!;
    }
    return own.map(({ name, width }, i) => {
      const left =
        side === "left"
          ? Math.max(free.left + edge, figure.left - air - width)
          : Math.min(free.right - edge - width, figure.right + air);
      return {
        name,
        left,
        top: tops[i]!,
        from: {
          x: side === "left" ? left + width : left,
          y: tops[i]! + height / 2,
        },
      };
    });
  });
}
