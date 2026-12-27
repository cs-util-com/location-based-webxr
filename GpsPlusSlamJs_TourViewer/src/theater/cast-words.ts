/**
 * What the steps of putting a cast together are called, and when two names are
 * the same.
 *
 * Sidecar: `cast-words.ts.md`.
 */

import type { SceneStep, TheaterScene } from "../theater-document";
import { called } from "./actor-words";
import { nameOf } from "./pin-view";

const WORDS: Partial<
  Record<SceneStep["kind"], (who: string, step: SceneStep) => string>
> = {
  add: (who) => `adding ${who}`,
  remove: (who) => `removing ${who}`,
  rename: (_, { part }) =>
    `the name ${part?.to.name ?? ""} for ${called(part?.from.name ?? "")}`,
  figure: (who) => `the picture of ${who}`,
  height: (who) => `the height of ${who}`,
  neck: (who) => `the neck of ${who}`,
  text: (_, { words }) => {
    if (words?.to.parts === undefined) return "taking out the text";
    return words.from.parts === undefined
      ? "adding the text"
      : "changing the text";
  },
};

/** Whether `step` is about who plays or what they say: any other one belongs to AR, where it
 *  is seen. */
export const isCastStep = ({ kind }: SceneStep): boolean =>
  WORDS[kind] !== undefined;

/** `step` within a sentence: "adding Ada". */
export const undoWords = (scene: TheaterScene, step: SceneStep): string =>
  WORDS[step.kind]?.(called(nameOf(scene, step.actorId)), step) ?? "";

const keyOf = (name: string): string =>
  name.normalize("NFKC").toLocaleLowerCase("en");
/** Whether two names are one to whoever reads them. */
export const namedLike = (a: string, b: string): boolean =>
  keyOf(a) === keyOf(b);
