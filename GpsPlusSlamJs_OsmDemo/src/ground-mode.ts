/**
 * How the ground is drawn: which path displaces it, and how it is coloured.
 *
 * WHY IT IS A MODE AND NOT A LAYER. `ALL_LAYERS` means "things the scene can
 * draw", each on its own, and these entries are one surface produced in
 * different ways, so they exclude each other. The map's ground areas are
 * content (the `plates` layer), which is why they are not an entry here: one
 * exclusive picker over both would make "map areas lying on the terrain"
 * impossible to choose.
 *
 * WHY THE LIST ENUMERATES EVERY PAIR. Strategy (CPU, GPU) and appearance
 * (plain, slope, ramp, painted) are independent, and the CPU against GPU
 * comparison must be possible in every appearance. One enumerated list does
 * that with a single control, and it has no invalid pair to grey out: there
 * is no `none-ramp` to choose. The cost is a picker of nine entries.
 *
 * @see ground-mode.ts.md
 */

/**
 * The modes, in the order the picker offers them.
 *
 * Grouped by strategy rather than by appearance, so the four CPU entries stand
 * together, then the four GPU ones, then "no ground".
 */
export const GROUND_MODES = [
  "cpu",
  "cpu-slope",
  "cpu-ramp",
  "cpu-painted",
  "gpu",
  "gpu-slope",
  "gpu-ramp",
  "gpu-painted",
  "none",
] as const;

export type GroundMode = (typeof GROUND_MODES)[number];

/** Which path displaces the plane. Appearance is not a strategy. */
export type GroundStrategy = "cpu" | "gpu" | "none";

/**
 * How the ground is COLOURED, independently of how it is displaced.
 *
 * `plain` is the lit surface on its own; `slope` adds isoclines and aspect
 * tint on top of it; `ramp` swaps in the unlit hypsometric material;
 * `painted` is the lit surface smooth and matte, with the framework's ground
 * paint (mottling) on.
 *
 * Named as its own union so `building-view` can switch on the appearance
 * without re-deriving it from the mode string in two places.
 */
export type GroundAppearance = "plain" | "slope" | "ramp" | "painted";

/**
 * The mode a session starts in.
 *
 * CPU, because only that path's ground can be clicked to send the agent
 * somewhere (`groundIsOrderable`). PAINTED, because the page opens as a
 * picture of the land: the surface goes with the painted colour scheme
 * (`DEFAULT_COLOUR_SCHEME`) and its light. The slope and the ramp answer
 * questions about the terrain (how steep, and did the elevation data load?)
 * and stay one choice away. The ramp is the loudest of them: it out-saturates
 * the affordance grid, which must stay the loudest thing on screen.
 */
export const DEFAULT_GROUND_MODE: GroundMode = "cpu-painted";

/** Human-readable, for the picker. */
export function groundModeLabel(mode: GroundMode): string {
  switch (mode) {
    case "cpu":
      return "plain ground";
    case "cpu-slope":
      return "height analysis (slope)";
    case "cpu-ramp":
      return "height analysis (ramp)";
    case "cpu-painted":
      return "painted ground";
    case "gpu":
      return "GPU plain ground";
    case "gpu-slope":
      return "GPU height analysis (slope)";
    case "gpu-ramp":
      return "GPU height analysis (ramp)";
    case "gpu-painted":
      return "GPU painted ground";
    case "none":
      return "no ground";
  }
}

/**
 * Which displacement path a mode drives.
 *
 * `building-view` cares about this and nothing else: the ramp is a material swap
 * on the same plane, and BOTH materials carry the displacement, so switching
 * appearance must not re-apply the terrain or recompile a shader.
 */
export function groundStrategy(mode: GroundMode): GroundStrategy {
  switch (mode) {
    case "cpu":
    case "cpu-slope":
    case "cpu-ramp":
    case "cpu-painted":
      return "cpu";
    case "gpu":
    case "gpu-slope":
    case "gpu-ramp":
    case "gpu-painted":
      return "gpu";
    case "none":
      return "none";
  }
}

/**
 * Whether a click on the ground yields a destination worth trusting.
 *
 * **ONLY THE CPU PATH DISPLACES THE POSITION BUFFER**, and the raycaster reads
 * nothing else. `BuildingView.setTerrain` skips the CPU displacement entirely
 * when the strategy is not `cpu`, so that the two paths can be measured
 * against each other, so under `gpu`
 * the plane the ray meets is FLAT while the plane the user is looking at is
 * displaced in the vertex shader.
 *
 * The error is HORIZONTAL, which is what makes it worth refusing rather than
 * tolerating: `main.ts` reads `x` and `z` off the hit to name a lat/lng, so an
 * oblique click on a hillside lands roughly `relief / tan(elevation)` away from
 * where the user pointed, and one tile can hold tens of metres of relief.
 *
 * `none` is refused for the plainer reason: there is no ground on screen to
 * click, and ordering an agent onto an invisible surface is a click with no
 * visible cause.
 */
export function groundIsOrderable(strategy: GroundStrategy): boolean {
  return strategy === "cpu";
}

/** How a mode colours the ground. */
export function groundAppearance(mode: GroundMode): GroundAppearance {
  switch (mode) {
    case "cpu-slope":
    case "gpu-slope":
      return "slope";
    case "cpu-ramp":
    case "gpu-ramp":
      return "ramp";
    case "cpu-painted":
    case "gpu-painted":
      return "painted";
    case "cpu":
    case "gpu":
    case "none":
      return "plain";
  }
}

/** Whether the height-ramp material is used. */
export function groundShowsRamp(mode: GroundMode): boolean {
  return groundAppearance(mode) === "ramp";
}

/**
 * Narrows an untrusted string, falling back to the default.
 *
 * UNTRUSTED because the store holds this as a plain `string` (the framework
 * slice may not name a demo type) and because a link can name it. Falling back
 * rather than throwing: an unknown mode should leave the demo usable, and "the
 * ground vanished because of a typo in a query string" is the worst of the
 * available outcomes.
 */
export function parseGroundMode(value: string | undefined): GroundMode {
  return (GROUND_MODES as readonly string[]).includes(value ?? "")
    ? (value as GroundMode)
    : DEFAULT_GROUND_MODE;
}
