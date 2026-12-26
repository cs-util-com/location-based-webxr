import { describe, expect, it } from "vitest";

import { sayAll } from "./sweep.js";

const USUAL = { hesitations: [0, 1], noises: [30] };

describe("the chosen settings of the ear, on made speech", () => {
  // Why this test matters: this is the promise of "Waits for you" in numbers.
  // Somebody who thinks for a second in the middle keeps the line, and nearly
  // every line ends by itself.
  it("hardly ever takes a line away too early, or never ends it", () => {
    const { early, never, waitS } = sayAll(USUAL);
    expect(early).toBeLessThan(0.03);
    expect(never).toBeLessThan(0.03);
    expect(waitS).toBeLessThan(1.5);
  });

  // Why this test matters: it shows that the numbers above are measured at all,
  // since a setting known to be bad does come out bad.
  it("finds a hasty setting worse", () => {
    const hasty = sayAll({ ...USUAL, longQuietS: 0.5, quietS: 0.5, rate: 6 });
    expect(hasty.early).toBeGreaterThan(0.1);
  });
});
