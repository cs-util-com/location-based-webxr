// The text decides which scene is on.
import { VIEWS, type SceneName } from "./place";

export interface Step {
  scene: SceneName;
  /** Its upper edge on the screen, in pixels. */
  top: number;
}

export const isScene = (name: string | undefined): name is SceneName =>
  name !== undefined && Object.hasOwn(VIEWS, name);

/** The last step whose upper edge has passed the line; the first until then. */
export const sceneAt = (steps: readonly Step[], line: number): SceneName =>
  steps.filter(({ top }, i) => i === 0 || top < line).at(-1)?.scene ?? "lost";
