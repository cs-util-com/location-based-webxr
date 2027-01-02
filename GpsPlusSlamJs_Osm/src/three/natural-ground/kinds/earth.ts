/**
 * Open soil: building sites, mud, flower beds, and the ground that walkers
 * have laid bare beside a path.
 *
 * @see ../kinds.md
 */
import { BARE_GROUND } from "../../../mesh/bare-ground.js";
import { tonesOf, type GroundKind } from "../kind.js";

export const EARTH: GroundKind = {
  name: "earth",
  tones: new Map<number, number | null>([
    ...tonesOf({ construction: 0xb09b7b }),
    [BARE_GROUND.earth, 0x98805c],
  ]),
  raggedM: 0.7,
  softM: 0.5,
  wear: 0,
  rockFrom: 0.3,
  green: 0,
  glsl: /* glsl */ `
vec3 ground_earth( GroundPlace g ) {
  vec3 c = g.tone * ( 1.0 + 0.24 * ( g.mid.g - 0.5 ) + 0.26 * ( g.small.g - 0.5 ) );
  // Stones lie in it, and the damp places are darker.
  c = mix( c, c * 1.35, smoothstep( 0.90, 0.97, 1.0 - g.fine.b ) );
  c *= mix( 1.0, 0.82, smoothstep( 0.55, 0.9, g.small.r * 0.6 + g.mid.r * 0.4 ) );
  return c * ( 0.88 + 0.24 * g.fine.g );
}`,
};
