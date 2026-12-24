import { describe, expect, it } from "vitest";

import { SOLIDS } from "./room";
import { bounceWords, throughWords } from "./scan-words";

// Why this test matters: a throw can hit or miss anything in the room, and
// every sentence names it. None may talk about an "undefined" or a "left wall".

describe("the sentences after a throw", () => {
  it.each(SOLIDS)("name $name in plain words", (solid) => {
    for (const words of [
      bounceWords(solid),
      throughWords(solid, true),
      throughWords(solid, false),
    ]) {
      expect(words).toMatch(/<b>.+<\/b>$/);
      expect(words).not.toMatch(/undefined|(left|right|back) wall/);
    }
  });
});
