// What the first scene says about a throw.

import { isWall, type Solid } from "./room";

const THROUGH: Readonly<Record<string, string>> = {
  floor: "Through the floor. <b>You had not scanned it.</b>",
  wall: "Through the wall. <b>You had not scanned it.</b>",
  cat: "Straight through the cat. <b>The cat did not notice.</b>",
  lamp: "Through the lamp, <b>without a flicker.</b>",
};

const nameOf = ({ name }: Solid): string => (isWall(name) ? "wall" : name);

export const bounceWords = (solid: Solid): string =>
  `Bounce! The ${nameOf(solid)} holds, <b>because you scanned it.</b>`;

/** `demo`: the ball was thrown by the page itself. */
export function throughWords(solid: Solid, demo: boolean): string {
  const name = nameOf(solid);
  return demo
    ? `Nobody had scanned the ${name}. <b>Your turn: sweep the room.</b>`
    : (THROUGH[name] ??
        `Straight through the ${name}. <b>You had not scanned it.</b>`);
}
