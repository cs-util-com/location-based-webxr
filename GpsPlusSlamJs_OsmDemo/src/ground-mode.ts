/**
 * How the ground is drawn: whether it is, and how it is coloured.
 *
 * WHY IT IS A MODE AND NOT A LAYER. `ALL_LAYERS` means "things the scene can
 * draw", each on its own, and these entries are one surface coloured in
 * different ways, so they exclude each other. The map's ground areas are
 * content (the `plates` layer), which is why they are not an entry here: one
 * exclusive picker over both would make "map areas lying on the terrain"
 * impossible to choose.
 *
 * WHY THE NAMES START WITH `cpu`. The ground could once also be displaced in
 * the vertex shader, as four `gpu` modes. Links and perf logs carry the
 * names, so the remaining ones keep theirs and the retired ones still open
 * (see {@link groundModeNamed}).
 *
 * @see ground-mode.ts.md
 */

/** The modes, in the order the picker offers them. */
export const GROUND_MODES = [
  "cpu",
  "cpu-slope",
  "cpu-ramp",
  "cpu-painted",
  "cpu-natural",
  "none",
] as const;

export type GroundMode = (typeof GROUND_MODES)[number];

/** Whether the ground is drawn: its heights written on the CPU, or no ground. */
export type GroundStrategy = "cpu" | "none";

/**
 * How the ground is COLOURED, independently of whether it is drawn.
 *
 * `plain` is the lit surface on its own; `slope` adds isoclines and aspect
 * tint on top of it; `ramp` swaps in the unlit hypsometric material;
 * `painted` is the lit surface smooth and matte, with the framework's ground
 * paint (mottling) on; `natural` is that surface drawn as meadow, field, wood
 * and rock (`osm-h3`'s natural ground), without the mottling.
 *
 * Named as its own union so `building-view` can switch on the appearance
 * without re-deriving it from the mode string in two places.
 */
export type GroundAppearance =
  "plain" | "slope" | "ramp" | "painted" | "natural";

/**
 * The mode a session starts in.
 *
 * PAINTED, because the page opens as a picture of the land: the surface goes with the painted colour scheme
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
    case "cpu-natural":
      return "natural ground";
    case "none":
      return "no ground";
  }
}

/** Whether a mode draws the ground. */
export function groundStrategy(mode: GroundMode): GroundStrategy {
  return mode === "none" ? "none" : "cpu";
}

/** How a mode colours the ground. */
export function groundAppearance(mode: GroundMode): GroundAppearance {
  switch (mode) {
    case "cpu-slope":
      return "slope";
    case "cpu-ramp":
      return "ramp";
    case "cpu-painted":
      return "painted";
    case "cpu-natural":
      return "natural";
    case "cpu":
    case "none":
      return "plain";
  }
}

/** Whether the height-ramp material is used. */
export function groundShowsRamp(mode: GroundMode): boolean {
  return groundAppearance(mode) === "ramp";
}

/** The short name in links, and the modes that displaced the ground on the GPU. */
const OTHER_NAMES: ReadonlyMap<string, GroundMode> = new Map([
  ["natural", "cpu-natural"],
  ["gpu", "cpu"],
  ["gpu-slope", "cpu-slope"],
  ["gpu-ramp", "cpu-ramp"],
  ["gpu-painted", "cpu-painted"],
]);

/**
 * The mode an untrusted string names, or `undefined` when it names none.
 *
 * A retired `gpu` name gives its `cpu` twin, which draws the same picture, so
 * a link made with it still opens as it was meant.
 */
export function groundModeNamed(value: string): GroundMode | undefined {
  return GROUND_MODES.find((mode) => mode === value) ?? OTHER_NAMES.get(value);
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
  return groundModeNamed(value ?? "") ?? DEFAULT_GROUND_MODE;
}
