/**
 * The floor of a wood: old leaves and needles, moss in the damp places.
 *
 * @see ../kinds.md
 */
import { glslRgb, tonesOf, type GroundKind } from "../kind.js";

export const WOOD: GroundKind = {
  name: "wood",
  tones: new Map(tonesOf({ wood: 0x5b6442 })),
  raggedM: 1.3,
  softM: 1.6,
  wear: 0.7,
  rockFrom: 0.4,
  green: 0.35,
  glsl: /* glsl */ `
vec3 ground_wood( GroundPlace g ) {
  float moss = smoothstep( 0.42, 0.66, g.small.g * 0.5 + g.mid.r * 0.5 + 0.15 * g.damp );
  vec3 litter = mix( ${glslRgb(0x635b48)}, ${glslRgb(0x7a6f58)}, g.small.r );
  vec3 c = mix( litter, ${glslRgb(0x566640)}, moss );
  // Single leaves, as light and dark flecks.
  c *= 1.0 + 0.55 * ( g.fine.b - 0.5 ) * ( 1.0 - 0.6 * moss );
  c = mix( c, g.tone, mix( 0.35, 1.0, smoothstep( 0.1, 0.8, g.seen ) ) );
  return c * groundTufts( g, 0.6 );
}`,
};
