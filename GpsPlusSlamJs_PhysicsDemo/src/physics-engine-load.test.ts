/**
 * Tests for loading the physics engine.
 *
 * Why this test matters:
 * The load is shared by every caller. If a failed load were kept, each later
 * recording would fail with the same old error until the page is reloaded.
 * In its own file because it replaces the physics engine by a fake.
 */

import { describe, it, expect, vi } from "vitest";

const init = vi.hoisted(() => vi.fn<() => Promise<void>>());
vi.mock("@dimforge/rapier3d-compat", () => ({ default: { init } }));

import { initRapier } from "./physics-world";

describe("initRapier", () => {
  it("loads again after a failure, and only once after a success", async () => {
    init.mockRejectedValueOnce(new Error("offline")).mockResolvedValue();

    await expect(initRapier()).rejects.toThrow("offline");
    await expect(initRapier()).resolves.toBeUndefined();
    await initRapier();
    expect(init).toHaveBeenCalledTimes(2);
  });
});
