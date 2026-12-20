/**
 * Pins that a renderer lent to a part survives that part's clean-up and can
 * still be freed afterwards by its lender, whichever way it carries `dispose`.
 */
import { describe, expect, it, vi } from "vitest";

import { spareDispose } from "./spare-dispose.js";

describe("spareDispose", () => {
  it("holds off the lent dispose during the clean-up, then gives an own one back", () => {
    const dispose = vi.fn();
    const lent = { dispose };
    spareDispose(lent, () => {
      lent.dispose();
    });
    expect(dispose).not.toHaveBeenCalled();
    expect(lent.dispose).toBe(dispose);
  });

  it("leaves nothing on an object that has its dispose from its class", () => {
    const freed = vi.fn();
    class Lent {
      dispose(): void {
        freed();
      }
    }
    const lent = new Lent();
    spareDispose(lent, () => {
      lent.dispose();
    });
    expect(freed).not.toHaveBeenCalled();
    expect(Object.hasOwn(lent, "dispose")).toBe(false);
    lent.dispose();
    expect(freed).toHaveBeenCalledOnce();
  });

  it("gives it back when the clean-up fails", () => {
    const dispose = vi.fn();
    const lent = { dispose };
    expect(() => {
      spareDispose(lent, () => {
        throw new Error("half freed");
      });
    }).toThrow("half freed");
    expect(lent.dispose).toBe(dispose);
  });
});
