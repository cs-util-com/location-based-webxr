/**
 * Bare rock: where the map names it, and on every slope too steep for soil.
 * Beds along the height, broken up, with darker runs where water comes down.
 *
 * @see ../kinds.md
 */
import { BARE_GROUND } from "../../../mesh/bare-ground.js";
import { glslRgb, type GroundKind } from "../kind.js";

export const ROCK: GroundKind = {
  name: "rock",
  tones: new Map([[BARE_GROUND.rock, 0x9f988b]]),
  raggedM: 1.2,
  softM: 0.7,
  wear: 0,
  rockFrom: 2,
  green: 0,
  glsl: /* glsl */ `
vec3 ground_rock( GroundPlace g ) {
  float face = g.rock.x * 0.34 + g.rock.y * 0.36 + g.small.g * 0.18 + g.mid.r * 0.12;
  vec3 stone = mix( ${glslRgb(0x6f6a62)}, ${glslRgb(0xbdb5a6)}, smoothstep( 0.18, 0.82, face ) );
  // Warm stone in a dry land, grey in a wet one.
  stone = mix( stone, stone * vec3( 1.14, 0.98, 0.82 ), 0.25 + 0.75 * groundClimate.x );
  // Cracks, and lichen on the gentler faces.
  stone *= 1.0 - 0.35 * smoothstep( 0.80, 0.97, g.small.b );
  stone = mix( stone, stone * vec3( 0.90, 1.0, 0.76 ), ( 1.0 - groundClimate.x ) * smoothstep( 0.5, 0.8, g.mid.g ) * ( 1.0 - smoothstep( 0.25, 0.5, g.steep ) ) );
  return stone * ( 0.86 + 0.28 * g.fine.g );
}`,
};
