import { describe, expect, it, vi } from "vitest";

import { grassLookAtBoot } from "./grass-look.js";

describe("grassLookAtBoot", () => {
  // Why this test matters: the ways to draw grass are compared by their links,
  // so a link without the key has to stay as it was.
  it("is off unless the link names a look", () => {
    const warn = vi.fn();
    expect(grassLookAtBoot("?grass=a", warn)).toBe("a");
    expect(grassLookAtBoot("?lat=1", warn)).toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
    expect(grassLookAtBoot("?grass=A1", warn)).toBeUndefined();
    expect(warn).toHaveBeenCalledOnce();
  });
});
