/**
 * Loose, pale ground: beaches, dunes, sand pits, pebbles.
 *
 * @see ../kinds.md
 */
import { BARE_GROUND } from "../../../mesh/bare-ground.js";
import { tonesOf, type GroundKind } from "../kind.js";

export const SAND: GroundKind = {
  name: "sand",
  tones: new Map<number, number | null>([
    ...tonesOf({ sand: 0xdbcaa0, playground: 0xc9b78d }),
    [BARE_GROUND.shingle, 0xb5ab99],
  ]),
  raggedM: 1,
  softM: 0.8,
  wear: 0,
  rockFrom: 0.3,
  green: 0,
  glsl: /* glsl */ `
vec3 ground_sand( GroundPlace g ) {
  vec3 c = g.tone;
  bool pebbles = g.value == ${String(BARE_GROUND.shingle)};
  // Trodden and blown: long soft shades, darker where it stays damp.
  c *= 1.0 + 0.16 * ( g.mid.r - 0.5 ) + 0.14 * ( g.small.r - 0.5 );
  c = mix( c, c * vec3( 0.80, 0.79, 0.80 ), 0.5 * smoothstep( 0.66, 0.9, g.mid.g ) );
  // Ripples, carried by the same noise, so that no two run alike.
  float ripple = 0.5 + 0.5 * cos( 16.0 * ( g.p.x * 0.6 + g.p.y * 0.8 ) + 22.0 * g.small.g + 9.0 * g.mid.r );
  c *= 1.0 + ( pebbles ? 0.0 : 0.06 ) * ( ripple - 0.5 ) * ( 1.0 - smoothstep( 0.06, 0.2, g.seen ) ) * smoothstep( 0.45, 0.85, g.mid.b );
  // Stones show one by one, grains only as a fine roughness.
  return c * ( 1.0 + ( pebbles ? 0.75 * ( g.fine.b - 0.5 ) : 0.10 * ( g.fine.a - 0.5 ) ) );
}`,
};
