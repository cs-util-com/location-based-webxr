/**
 * Short, kept grass: parks, lawns, pitches, graveyards, orchards.
 *
 * @see ../kinds.md
 */
import { tonesOf, type GroundKind } from "../kind.js";

export const LAWN: GroundKind = {
  name: "lawn",
  tones: new Map(
    tonesOf({
      grass: 0x8ea763,
      park: 0x8ba661,
      cemetery: 0x8ba262,
      sport: 0x8daa62,
      pitch: 0x86aa5e,
      orchard: 0x8da161,
      allotments: 0x8c9c60,
    }),
  ),
  raggedM: 0.35,
  softM: 0.25,
  wear: 1,
  rockFrom: 0.24,
  // Watered, so it stays green longer than a meadow.
  green: 0.6,
  glsl: /* glsl */ `
vec3 ground_lawn( GroundPlace g ) {
  // Watered and cut, so the land's damp shows half as much as in a meadow.
  vec3 c = groundLife( g.tone, g.damp * 0.6 );
  float clover = smoothstep( 0.48, 0.92, g.small.r * 0.7 + g.mid.g * 0.3 );
  float thin = smoothstep( 0.50, 0.95, g.small.g * 0.6 + g.mid.r * 0.4 );
  c = mix( c, c * vec3( 0.84, 0.94, 0.86 ), clover );
  c = mix( c, c * vec3( 1.16, 1.05, 0.96 ), thin );
  return c * groundTufts( g, 0.55 );
}`,
};
