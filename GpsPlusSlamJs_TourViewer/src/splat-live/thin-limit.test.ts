import { describe, expect, it } from "vitest";

// @ts-expect-error -- the copied graphics programs have no types
import { ADAM_SRC, makeAdamSrc } from "./splat-js/shaders.js";

const source = makeAdamSrc as (mode?: string, thin?: number) => string;

describe("the bound on thin splats", () => {
  // Why this test matters: the bound must be in all three forms of the pass (a
  // splat out of view would otherwise get thin again), and without it the
  // program has to be the original, or `round=0` traces nothing.
  it("is in every form of the pass when asked for, and in none without", () => {
    for (const mode of ["all", "compact", "invis"]) {
      expect(source(mode, 5)).toContain(`hi - lo - ${Math.log(5).toFixed(6)}`);
      expect(source(mode)).not.toContain("hi - lo");
      expect(source(mode)).not.toContain("SHAPE");
    }
    expect(source("all")).toBe((ADAM_SRC as string).replace("/*SHAPE*/", ""));
  });
});
