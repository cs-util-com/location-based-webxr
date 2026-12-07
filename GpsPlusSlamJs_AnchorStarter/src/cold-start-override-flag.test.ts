/**
 * Tests for the Stage-0 cold-start override toggle (URL-param reader).
 *
 * Why this matters: Stage 0 is a default-ON feature, so this reader defaults to
 * enabled and only an explicit `?coldStartOverride=0` (or `=false`) opts out.
 * This pins the exact opt-out values so a field tester can disable it (e.g. for
 * compass calibration captures) and it never silently disables by accident.
 */

import { describe, it, expect } from "vitest";
import { coldStartOverrideEnabledFromSearch } from "./cold-start-override-flag";

describe("coldStartOverrideEnabledFromSearch", () => {
  it("is true by default — absent, empty, or any non-opt-out value", () => {
    expect(coldStartOverrideEnabledFromSearch("")).toBe(true);
    expect(coldStartOverrideEnabledFromSearch("?other=1")).toBe(true);
    expect(coldStartOverrideEnabledFromSearch("?coldStartOverride=1")).toBe(
      true,
    );
    expect(coldStartOverrideEnabledFromSearch("?coldStartOverride=true")).toBe(
      true,
    );
    expect(coldStartOverrideEnabledFromSearch("?coldStartOverride=")).toBe(
      true,
    );
    expect(
      coldStartOverrideEnabledFromSearch("?foo=bar&coldStartOverride=yes"),
    ).toBe(true);
  });

  it("is false only for explicit opt-out: ?coldStartOverride=0 or =false", () => {
    expect(coldStartOverrideEnabledFromSearch("?coldStartOverride=0")).toBe(
      false,
    );
    expect(coldStartOverrideEnabledFromSearch("?coldStartOverride=false")).toBe(
      false,
    );
    expect(
      coldStartOverrideEnabledFromSearch("?foo=bar&coldStartOverride=0"),
    ).toBe(false);
  });

  // Why this matters: this is a field-tester-typed URL toggle. Without
  // case-insensitivity, `?coldStartOverride=False` (a natural capitalization)
  // silently leaves Stage-0 enabled — the OPPOSITE of the tester's intent — and
  // a compass calibration capture would be recorded with the compass still modified.
  // (PR #129 review.)
  it("opts out case-insensitively (False/FALSE/FaLsE, surrounding spaces)", () => {
    for (const v of ["False", "FALSE", "FaLsE", " false ", " FALSE "]) {
      expect(
        coldStartOverrideEnabledFromSearch(
          `?coldStartOverride=${encodeURIComponent(v)}`,
        ),
      ).toBe(false);
    }
    // The numeric opt-out is unaffected by case but spaces must still trim.
    expect(
      coldStartOverrideEnabledFromSearch("?coldStartOverride=%200%20"),
    ).toBe(false);
  });
});
