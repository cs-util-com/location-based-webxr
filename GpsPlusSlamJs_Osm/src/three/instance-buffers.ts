/**
 * Writing part of an instanced mesh's buffers: what every module here that
 * draws a chosen subset of its instances does (`trunk-trees.ts`,
 * `instance-sight.ts`).
 *
 * @see instance-buffers.ts.md
 */

import type * as THREE from "three";

/** Copies `n` floats of item `from` into item `to` (no view, no garbage). */
export function copyItem(
  source: ArrayLike<number>,
  from: number,
  target: THREE.TypedArray,
  to: number,
  n: number,
): void {
  for (let k = 0; k < n; k++) target[to * n + k] = source[from * n + k] ?? 0;
}

/** Marks the first `count` items of `attribute` for upload, or none. */
export function uploadPrefix(
  attribute: THREE.BufferAttribute | null,
  count: number,
): void {
  if (attribute === null || count === 0) return;
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(0, count * attribute.itemSize);
  attribute.needsUpdate = true;
}
