import { afterEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";

import type { ShadowTier } from "gps-plus-slam-app-framework/visualization/two-map-shadow-rig";

import { BuildingView } from "./building-view.js";

/**
 * WHY THESE TESTS MATTER. The light dialog's building shadows switch moves
 * the view to a new tier, which recompiles every lit program. The view must
 * hold its frames while `compileAsync` runs (the recompile never lands in a
 * frame), end the hold with one frame either way, and on a failed link go
 * back to the tier it had, so the picture never shows a half-switched state.
 * `BuildingView` builds a `WebGLRenderer` and cannot be constructed here, so
 * these run the REAL methods on a minimal view.
 */
interface SwitchView {
  container: { dataset: Record<string, string | undefined> };
  cityShadows: { setTier: (tier: ShadowTier) => void };
  renderer: {
    debug: { checkShaderErrors: boolean; onShaderError: null };
    info: { programs: unknown[] };
    compileAsync: () => Promise<unknown>;
  };
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  framesHeld: boolean;
  requestFrame: () => void;
  setCityShadows: (tier: ShadowTier) => void;
}

function minimalView(programs: unknown[] = []) {
  const tiers: ShadowTier[] = [];
  const heldAtFrame: boolean[] = [];
  let finishCompile!: () => void;
  const view: SwitchView = {
    container: { dataset: { cityShadows: "off" } },
    cityShadows: { setTier: (tier) => tiers.push(tier) },
    renderer: {
      debug: { checkShaderErrors: true, onShaderError: null },
      info: { programs },
      compileAsync: () =>
        new Promise((resolve) => (finishCompile = () => resolve(undefined))),
    },
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(),
    framesHeld: false,
    requestFrame: () => heldAtFrame.push(view.framesHeld),
    setCityShadows: (tier) =>
      BuildingView.prototype.setCityShadows.call(view, tier),
  };
  const switchTo = (tier: ShadowTier) =>
    BuildingView.prototype.switchCityShadows.call(view, tier);
  return { view, tiers, heldAtFrame, finish: () => finishCompile(), switchTo };
}

afterEach(() => vi.unstubAllGlobals());

describe("BuildingView.switchCityShadows, the switch's recompile", () => {
  it("holds frames while compiling, then draws one frame on the new tier", async () => {
    const { view, tiers, heldAtFrame, finish, switchTo } = minimalView();
    const done = switchTo("high");
    expect(view.framesHeld).toBe(true);
    expect(tiers).toEqual(["high"]);
    expect(view.container.dataset["cityShadows"]).toBe("high");
    finish();
    await expect(done).resolves.toBeNull();
    expect(view.framesHeld).toBe(false);
    // The tier change's own request came while held; the last one after.
    expect(heldAtFrame.at(-1)).toBe(false);
  });

  it("goes back to the tier before when a program did not link", async () => {
    const failed = {
      name: "MeshStandardMaterial",
      diagnostics: { runnable: false, programLog: "too many uniforms" },
      getUniforms: () => ({}),
    };
    const { view, tiers, finish, switchTo } = minimalView([failed]);
    const done = switchTo("high");
    finish();
    await expect(done).resolves.toContain("MeshStandardMaterial");
    expect(tiers).toEqual(["high", "off"]);
    expect(view.container.dataset["cityShadows"]).toBe("off");
    expect(view.framesHeld).toBe(false);
  });

  it("requestFrame schedules nothing while frames are held", () => {
    const raf = vi.fn();
    vi.stubGlobal("requestAnimationFrame", raf);
    const view = { suspended: false, framesHeld: true, frame: undefined };
    (
      BuildingView.prototype as unknown as { requestFrame(this: unknown): void }
    ).requestFrame.call(view);
    expect(raf).not.toHaveBeenCalled();
    view.framesHeld = false;
    (
      BuildingView.prototype as unknown as { requestFrame(this: unknown): void }
    ).requestFrame.call(view);
    expect(raf).toHaveBeenCalledTimes(1);
  });
});
