import { describe, expect, it } from "vitest";

import { Rest } from "./rest";

// Why these tests matter: a scene stops drawing on this answer. Too late, and a
// phone draws for ever; too early, and a ball hangs in the air.

describe("Rest", () => {
  it("needs the whole time without a move", () => {
    const rest = new Rest(1, 0.5);
    const spots = [{ x: 0, y: 0 }];
    expect(rest.after(0.25, spots)).toBe(false);
    expect(rest.after(0.25, spots)).toBe(false);
    expect(rest.after(0.25, spots)).toBe(true);
    rest.wake();
    expect(rest.after(0.25, spots)).toBe(false);
  });

  it("starts anew when one goes further, or one is added", () => {
    const rest = new Rest(1, 0.5);
    rest.after(0.5, [{ x: 0, y: 0 }]);
    expect(rest.after(0.5, [{ x: 0, y: 2 }])).toBe(false);
    expect(
      rest.after(0.5, [
        { x: 0, y: 2 },
        { x: 9, y: 9 },
      ]),
    ).toBe(false);
    expect(
      rest.after(0.5, [
        { x: 0.5, y: 2 },
        { x: 9, y: 9 },
      ]),
    ).toBe(true);
  });

  it("is not fooled by a slow creep", () => {
    const rest = new Rest(1, 0.5);
    let still = false;
    for (let i = 0; i < 100; i++) {
      still ||= rest.after(0.05, [{ x: i * 0.2, y: 0 }]);
    }
    expect(still).toBe(false);
  });
});
