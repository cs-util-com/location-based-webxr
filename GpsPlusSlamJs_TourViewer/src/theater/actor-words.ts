/**
 * How somebody who plays is called within a sentence: "the King", but "Ada".
 *
 * Sidecar: `actor-words.ts.md`.
 */

import { NEW_SCENE } from "../theater-document";

/** Those of a new scene are named by what they are. */
const ROLES: ReadonlySet<string> = new Set(
  NEW_SCENE.actors.map(({ name }) => name),
);

/** `name` as it stands within a sentence. */
export function called(name: string): string {
  if (name === "") return "the character";
  return ROLES.has(name) ? `the ${name}` : name;
}

/** All of `names` where a sentence begins: "The King, Ada, and the Jester". */
export const allCalledFirst = (names: readonly string[]): string =>
  new Intl.ListFormat("en").format(names.map(called)).replace(/^the /, "The ");

/** The same where the sentence begins. */
export const calledFirst = (name: string): string =>
  // Only an article that is no part of the name.
  called(name) === name ? name : called(name).replace(/^the /, "The ");
