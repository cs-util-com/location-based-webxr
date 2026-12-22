import { describe, expect, it } from "vitest";

import { insertAfterAnchor } from "./shader-anchor.js";

/**
 * WHY THESE TESTS MATTER. This is a deliberate copy of the app framework's
 * helper, and its patches rest on the same two promises: a chunk that three.js
 * renamed fails naming the patch and the anchor, and GLSL with a `$` pattern
 * goes in as written, not expanded into other code.
 */
describe("insertAfterAnchor", () => {
  it("inserts after the first anchor, `$` patterns as written", () => {
    const code = "\n// $& $1 $$ $`";
    expect(
      insertAfterAnchor(
        "a #include <x> b #include <x>",
        "#include <x>",
        code,
        "p",
      ),
    ).toBe(`a #include <x>${code} b #include <x>`);
  });

  it("throws naming the place and the anchor when the anchor is missing", () => {
    expect(() =>
      insertAfterAnchor(
        "void main() {}",
        "#include <x>",
        "//",
        "my patch: the fragment shader",
      ),
    ).toThrow(
      'my patch: the fragment shader has no "#include <x>" to patch after',
    );
  });
});
