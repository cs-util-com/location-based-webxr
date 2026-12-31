/**
 * Where the names of the points stand: in a column on each side of the
 * figure, none over another or over what else is on the canvas.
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

/** From a point to its name where that has no room in its column. */
const NEAR = 14;

const isOver = (a: Box, b: Box): boolean =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/**
 * The names that cover nothing of `taken`, and the `chosen` one, which stands
 * at its point where its column is taken. Where most of a side have no room none
 * of that side is there: a few left over would look as if the others were forgotten.
 */
export function placeNames<Name extends string>(
  names: readonly NameToPlace<Name>[],
  figure: Box,
  free: Box,
  taken: readonly Box[] = [],
  chosen: Name | null = null,
): PlacedName<Name>[] {
  const { height } = NAMES;
  const widths = new Map(names.map(({ name, width }) => [name, width]));
  const isClear = ({ name, left, top }: PlacedName<Name>): boolean => {
    const right = left + widths.get(name)!;
    const own = { left, top, right, bottom: top + height };
    return !taken.some((one) => isOver(own, one));
  };
  const all = inColumns(names, figure, free);
  const clear = all.filter(isClear);
  const sides = new Map(names.map(({ name, side }) => [name, side]));
  const shown = (["left", "right"] as const).flatMap((side) => {
    const isOn = ({ name }: PlacedName<Name>) => sides.get(name) === side;
    const own = clear.filter(isOn);
    return 2 * own.length >= all.filter(isOn).length ? own : [];
  });
  const one = all.find(({ name }) => name === chosen);
  if (one === undefined) return shown;
  const others = shown.filter(({ name }) => name !== chosen);
  if (isClear(one)) return [...others, one];
  const near = atPoint(
    names.find(({ name }) => name === chosen)!,
    free,
  );
  // No other one may lie over it.
  return [near.find(isClear) ?? near[0]!];
}

/** Over its point, under it and beside it. */
function atPoint<Name extends string>(
  { name, at: { x, y }, width }: NameToPlace<Name>,
  free: Box,
): PlacedName<Name>[] {
  const { height, edge } = NAMES;
  const places = [
    { left: x - width / 2, top: y - NEAR - height },
    { left: x - width / 2, top: y + NEAR },
    { left: x - NEAR - width, top: y - height / 2 },
    { left: x + NEAR, top: y - height / 2 },
  ];
  return places.map(({ left, top }) => ({
    name,
    left: Math.min(Math.max(left, free.left + edge), free.right - edge - width),
    top: Math.min(Math.max(top, free.top), free.bottom - height),
    from: { x, y },
  }));
}

/** The names whose points are within `free`, as near to their points as it
 *  goes. `figure` is what they stand beside while there is room. */
function inColumns<Name extends string>(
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
