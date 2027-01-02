/**
 * Between houses: every house has a lawn, beds, gravel or paving of its own.
 * A district without a house near is rough lawn with trodden places.
 *
 * @see ../kinds.md
 */
import { glslRgb, tonesOf, type GroundKind } from "../kind.js";

export const GARDEN: GroundKind = {
  name: "garden",
  tones: new Map(
    tonesOf({
      residential: 0x9c9f6e,
      farmyard: 0xa69672,
      institutional: 0x99a070,
    }),
  ),
  raggedM: 0.12,
  softM: 0.15,
  wear: 0,
  rockFrom: 0.36,
  green: 0.6,
  glsl: /* glsl */ `
vec3 ground_garden( GroundPlace g ) {
  float id = float( g.detail );
  bool own = g.detail > 0 && g.detail < 255;
  float pick = own ? groundHash( id, 1.0 ) : 0.3;
  vec3 green = groundLife( mix( g.tone, mix( ${glslRgb(0x87a35c)}, ${glslRgb(0x9ca867)}, own ? groundHash( id, 2.0 ) : 0.5 ), 0.75 ), 0.5 * g.damp );
  green *= 0.93 + 0.14 * g.small.g;
  vec3 gravel = ${glslRgb(0xb9ad96)} * ( 0.88 + 0.24 * g.fine.b ) * ( 0.94 + 0.12 * g.mid.g );
  vec3 soil = ${glslRgb(0x7d7160)} * ( 0.84 + 0.32 * g.fine.g );
  vec3 leaves = ${glslRgb(0x667d45)} * ( 0.8 + 0.4 * g.fine.a );
  if ( g.detail == 255 ) {
    // The terrace at the walls, worn and stained.
    return ${glslRgb(0xb5a994)} * ( 0.90 + 0.12 * g.small.g + 0.08 * g.fine.g );
  }
  // Three in four are lawn, the others mostly gravel. Away from the houses it
  // is grass that nobody tends.
  float lawn = own ? step( pick, 0.76 ) : 1.0;
  if ( ! own ) green = mix( green, g.tone, 0.5 ) * mix( vec3( 1.0 ), vec3( 1.10, 1.02, 0.95 ), smoothstep( 0.55, 0.85, g.mid.r * 0.5 + g.small.g * 0.5 ) );
  // Beds wind through it in a few places, leaves and soil in turns.
  float bed = own ? smoothstep( 0.80, 0.84, g.small.r * 0.66 + g.mid.g * 0.24 + g.fine.g * 0.10 ) : 0.0;
  vec3 c = mix( gravel, green * groundTufts( g, 0.5 ), lawn );
  return mix( c, mix( soil, leaves, smoothstep( 0.22, 0.4, g.small.b * 0.6 + g.fine.r * 0.4 ) ), bed * 0.9 );
}`,
};
