/**
 * Long grass: meadows, and open land the map says nothing about. Lush in the
 * hollows, pale on the crests, in patches of other herbs.
 *
 * @see ../kinds.md
 */
import {
  glslRgb,
  MEADOW_BYTES,
  MEADOW_MARGIN_BYTE,
  tonesOf,
  type GroundKind,
} from "../kind.js";

const MEADOWS = [0x94a765, 0x9ba866, 0x8aa260, 0xa5aa6b] as const;

export const MEADOW: GroundKind = {
  name: "meadow",
  tones: new Map<number, number | null>([
    [0, 0x99a768],
    ...tonesOf({ meadow: 0x94a765 }),
    ...MEADOWS.map((rgb, i) => [MEADOW_BYTES[i]!, rgb] as const),
    [MEADOW_MARGIN_BYTE, 0x8fa262],
  ]),
  raggedM: 1,
  softM: 0.9,
  wear: 1,
  rockFrom: 0.2,
  green: 1,
  glsl: /* glsl */ `
vec3 ground_meadow( GroundPlace g ) {
  vec3 c = groundLife( g.tone, g.damp );
  // Patches of other grasses and herbs, a few metres each.
  float herb = smoothstep( 0.42, 0.92, g.mid.g * 0.55 + g.small.r * 0.45 );
  float pale = smoothstep( 0.42, 0.94, g.mid.r * 0.45 + g.small.g * 0.55 );
  c = mix( c, c * vec3( 0.80, 0.90, 0.80 ), herb );
  c = mix( c, c * vec3( 1.17, 1.07, 0.98 ), pale );
  // Seed heads catch the light on the tips.
  c = mix( c, ${glslRgb(0xc4b683)}, 0.30 * smoothstep( 0.80, 1.0, g.fine.a ) * pale );
  return c * groundTufts( g, 1.0 );
}`,
};
