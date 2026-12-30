/**
 * What stands up from the ground per look, in metres: the worker builds it, and
 * must not load the page's three.js code to know.
 *
 * @see area-looks.ts.md
 */

/** What of an area rises over the ground. */
export interface AreaShape {
  /** The wall of light along the area's edge; absent for none. */
  readonly wallM?: number;
  /** Each tile as a low plate with sides, in place of flat ground. */
  readonly plateM?: number;
}

const SHAPES: Readonly<Record<number, AreaShape>> = {
  7: { wallM: 1.8 },
  18: { plateM: 0.6 },
};

/** The shape of a look of `areas=`; empty for one flat on the ground. */
export function areaShape(look: number): AreaShape {
  return SHAPES[look] ?? {};
}
