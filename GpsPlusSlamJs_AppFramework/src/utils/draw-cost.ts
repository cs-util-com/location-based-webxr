/**
 * Formats the last frame's GPU draw cost (draw calls and triangles).
 *
 * `renderer.info` cannot be read without a `WebGLRenderer`, so the caller
 * supplies the counters and the sentence is built here, where the format can
 * be pinned in Node without a GPU.
 *
 * @see draw-cost.ts.md
 */

/** What `THREE.WebGLRenderer.info.render` reports, narrowed to what is shown. */
export interface DrawCost {
  /** Draw calls issued for the last frame. */
  readonly calls: number;
  /** Triangles submitted for the last frame. */
  readonly triangles: number;
}

/**
 * The status-line fragment, or `""` when nothing has been drawn yet.
 *
 * Returns empty rather than `"0 draws"` because before the first frame those
 * are different claims: "the renderer has drawn nothing" and "the renderer
 * drew a frame containing nothing" look identical as a zero, and only the
 * second is a defect.
 *
 * Triangles are formatted with thousands separators because comparisons are
 * between six-figure numbers, which are unreadable at a glance without them.
 */
export function describeDrawCost(cost: DrawCost | undefined): string {
  if (cost === undefined) return '';
  // A frame that issued no calls at all has not happened yet: three resets the
  // counters per render, so zero means "no render since the last reset".
  if (cost.calls === 0) return '';
  return `${cost.calls} draws / ${cost.triangles.toLocaleString('en-US')} tri`;
}
