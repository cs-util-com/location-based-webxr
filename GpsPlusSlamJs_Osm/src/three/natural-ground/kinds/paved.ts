/**
 * Laid ground: towns, yards, car parks, squares, courts and water's own
 * paint. It keeps the colours of the city's scheme, with the stains of use.
 *
 * @see ../kinds.md
 */
import { tonesOf, type GroundKind } from "../kind.js";

export const PAVED: GroundKind = {
  name: "paved",
  tones: new Map(
    tonesOf({
      commercial: null,
      industrial: null,
      railway: null,
      court: null,
      parking: null,
      square: null,
      town: null,
      clay: null,
    }),
  ),
  raggedM: 0,
  softM: 0.1,
  wear: 0,
  rockFrom: 2,
  green: 0,
  glsl: /* glsl */ `
vec3 ground_paved( GroundPlace g ) {
  float stain = ( g.mid.r - 0.5 ) * 0.10 + ( g.small.r - 0.5 ) * 0.07 + ( g.broad.g - 0.5 ) * 0.06;
  return g.tone * ( 1.0 + stain ) * ( 1.0 + 0.07 * ( g.fine.b - 0.5 ) );
}`,
};
