/** The library's own start splats: round clouds, some for each point. */
export function initGaussians(
  points: readonly {
    readonly X: readonly number[];
    readonly rgb: readonly number[];
  }[],
  clones: number,
  maxGaussians?: number,
): { data: Float32Array; n: number; radius: number };
