import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  asciiJson,
  readChunks,
  readTextChunk,
  withTextChunk,
} from "./png-text.js";

function minimalPng(): Uint8Array {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  const iend = [0, 0, 0, 0, 73, 69, 78, 68, 0xae, 0x42, 0x60, 0x82];
  return Uint8Array.from([...sig, ...iend]);
}

describe("png-text properties", () => {
  // Why: whatever record the maker writes (any name, any description) must
  // come back from the file unchanged, or a character loses its name on the
  // way between devices.
  it("round-trips any JSON record through a text chunk", () => {
    fc.assert(
      fc.property(fc.jsonValue(), (value) => {
        const text = asciiJson(value);
        const out = withTextChunk(
          minimalPng(),
          "gps-plus-slam-character",
          text,
        );
        const back = readTextChunk(readChunks(out), "gps-plus-slam-character");
        expect(JSON.parse(back!)).toEqual(JSON.parse(JSON.stringify(value)));
      }),
    );
  });
});
