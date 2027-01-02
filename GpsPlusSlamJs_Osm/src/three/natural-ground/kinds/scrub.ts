/**
 * Rough land: scrub, heath, wetland and the strips between fields. Dark
 * clumps of bushes stand in paler grass.
 *
 * @see ../kinds.md
 */
import { FIELD_MARGIN_BYTE, tonesOf, type GroundKind } from "../kind.js";

export const SCRUB: GroundKind = {
  name: "scrub",
  tones: new Map<number, number | null>([
    ...tonesOf({ scrub: 0x868f5b, wetland: 0x7f9262 }),
    [FIELD_MARGIN_BYTE, 0x8b9a5c],
  ]),
  raggedM: 1.2,
  softM: 1,
  wear: 1,
  rockFrom: 0.3,
  green: 0.8,
  glsl: /* glsl */ `
vec3 ground_scrub( GroundPlace g ) {
  vec3 c = groundLife( g.tone, g.damp );
  // Clumps of 1 to 4 m, closer together where it is damp.
  float clump = 1.0 - smoothstep( 0.30, 0.52, g.small.b * 0.75 + g.mid.r * 0.25 - 0.10 * g.damp );
  float far = smoothstep( 0.4, 2.0, g.seen );
  c *= mix( mix( 1.14, 0.66, clump ), 0.98, far );
  c = mix( c, c * vec3( 1.12, 1.0, 0.86 ), smoothstep( 0.55, 0.85, g.mid.g ) );
  return c * groundTufts( g, 1.1 );
}`,
};
