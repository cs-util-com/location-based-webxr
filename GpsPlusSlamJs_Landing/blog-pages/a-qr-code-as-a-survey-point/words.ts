// The sentences for readers who do not see the scene.
import type { Wishes } from "./gestures";
import type { SceneName } from "./place";

/** What the handle is, scene by scene. The last scene has none. */
export const HANDLE: Readonly<Record<SceneName, string>> = {
  lost: "The printed code. Drag it onto the wall, or press Enter to put it up and take it off.",
  look: "The phone. Drag it around the code, or use the arrow keys.",
  walk: "The phone. Drag it along the path, or use the arrow keys.",
  move: "The wall with the code. Drag it away, or use the arrow keys.",
  real: "",
};

/** What there is to see after the reader did something. */
export function outcome(scene: SceneName, w: Wishes): string {
  switch (scene) {
    case "lost":
      return w.on
        ? "The code is on the wall. Every orange block stands on its base."
        : "Before the first steps, without the code, the phone cannot tell where the blocks belong. The faint blocks are possible places.";
    case "look":
      return "The phone sees the four corners of the code. The orange blocks stay on their bases.";
    case "walk":
      return "The phone is on its way along the path. GPS positions gather around it, and the orange blocks stay on their bases.";
    case "move":
      return w.moved[0] === 0 && w.moved[1] === 0
        ? "The wall is at its measured place."
        : "The wall was moved. Every orange block moved with it, off its base.";
    case "real":
      return "";
  }
}
