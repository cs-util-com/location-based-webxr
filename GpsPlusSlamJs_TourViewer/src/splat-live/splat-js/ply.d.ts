export function bakeOpacityCompensation(
  data: Float32Array,
  n: number,
  f: number,
  camPositions: Float32Array,
  dilate: number,
): Float32Array;
export function unbakeOpacityCompensation(
  data: Float32Array,
  n: number,
  f: number,
  camPositions: Float32Array,
  dilate: number,
): Float32Array;
export function gaussiansToPly(
  data: Float32Array,
  n: number,
  sh: Float32Array | null,
  shK: number,
): Blob;
