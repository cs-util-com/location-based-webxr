/**
 * Worked land: each parcel has its own crop, stubble or bare soil, in rows
 * along the field. Between two parcels runs a strip of rough grass.
 *
 * @see ../kinds.md
 */
import { FIELD_BYTES, glslRgb, tonesOf, type GroundKind } from "../kind.js";

const PARCELS = [
  0xc7ae7c, 0xcdb688, 0x9fa679, 0x86a15f, 0xa08d75, 0xd2bd92, 0x789559,
  0xaaaa6c, 0x93a268, 0xc4b073,
] as const;

export const FIELD: GroundKind = {
  name: "field",
  tones: new Map<number, number | null>([
    ...tonesOf({ farmland: 0xb9ab76 }),
    ...PARCELS.map((rgb, i) => [FIELD_BYTES[i]!, rgb] as const),
  ]),
  raggedM: 0.3,
  softM: 0.35,
  wear: 0,
  rockFrom: 0.32,
  green: 0.45,
  glsl: /* glsl */ `
vec3 ground_field( GroundPlace g ) {
  vec3 c = g.tone;
  // The soil under the crop changes over the field, and the crop with it.
  float soil = ( g.broad.g - 0.5 ) * 0.20 + ( g.mid.r - 0.5 ) * 0.22 + ( g.small.r - 0.5 ) * 0.10;
  c *= 1.0 + soil;
  c = mix( c, c * vec3( 0.88, 0.96, 0.86 ), smoothstep( 0.1, 0.7, g.damp ) );
  // ROWS, near by only: none is straight or whole, or a machine drew it.
  float turn = ( float( g.detail ) - 1.0 ) / 254.0 * 3.14159265;
  float across = dot( g.at, vec2( -sin( turn ), cos( turn ) ) ) + ( g.small.r - 0.5 ) * 0.5 + ( g.mid.g - 0.5 ) * 1.4;
  float rowM = 0.45 + 0.35 * groundHash( float( g.value ), 3.0 );
  float row = 0.5 + 0.5 * cos( 6.2831853 * across / rowM );
  float near = 1.0 - smoothstep( 0.12, 0.45, g.seen / rowM );
  float whole = smoothstep( 0.15, 0.45, g.small.g );
  c = mix( c, mix( ${glslRgb(0x8d7558)}, c * 1.16, smoothstep( 0.15, 0.6, row ) ), 0.55 * near * whole * step( 0.5, float( g.detail ) ) );
  return c * groundTufts( g, 0.7 );
}`,
};
