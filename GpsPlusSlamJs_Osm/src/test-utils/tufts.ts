/**
 * Reads packed tufts back as plain objects, for the tests.
 *
 * @see tufts.ts.md
 */

import {
  TUFT_BLOCK_FIELDS,
  TUFT_BLOCK_M,
  TUFT_FIELDS,
  TUFT_HEIGHT_UNIT_M,
  type MeadowTufts,
} from "../mesh/meadow-tufts.js";

export function tuftsOf({ tufts, blocks }: MeadowTufts) {
  return Array.from({ length: blocks.length / TUFT_BLOCK_FIELDS }, (_, b) => {
    const [west, low, minusSouth, , first, count] = blocks.subarray(
      b * TUFT_BLOCK_FIELDS,
    );
    return Array.from({ length: count! }, (__, i) => {
      const at = tufts.subarray((first! + i) * TUFT_FIELDS);
      return {
        x: west! + ((at[0]! + 0.5) / 256) * TUFT_BLOCK_M,
        y: -minusSouth! + ((at[1]! + 0.5) / 256) * TUFT_BLOCK_M,
        h: low! + (at[2]! + 256 * at[3]!) * TUFT_HEIGHT_UNIT_M,
        kind: at[4]! % 8,
        bloom: at[4]! >> 3,
        size: at[5]!,
        seed: at[6]!,
        value: at[7]!,
      };
    });
  }).flat();
}
