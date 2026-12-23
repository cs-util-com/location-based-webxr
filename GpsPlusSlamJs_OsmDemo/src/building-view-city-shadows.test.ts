import { afterEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";

import type { ShadowTier } from "gps-plus-slam-app-framework/visualization/two-map-shadow-rig";

import { BuildingView } from "./building-view.js";

/**
 * WHY THESE TESTS MATTER. The light dialog's building shadows switch moves
 * the view to a new tier, which recompiles every lit program. The view must
 * hold its frames while the programs compile (the recompile never lands in a
 * frame, not even one already scheduled), end the hold with one frame
 * either way, and on a failed link go back to the tier it had, so the
 * picture never shows a half-switched state. `BuildingView` builds a
 * `WebGLRenderer` and cannot be constructed here, so these run the REAL
 * methods on a minimal view.
 */
interface FakeProgram {
  name: string;
  diagnostics?: { runnable: boolean; programLog: string };
  isReady: () => boolean;
  getUniforms: () => unknown;
}

interface SwitchView {
  container: { dataset: Record<string, string | undefined> };
  cityShadows: { setTier: (tier: ShadowTier) => void };
  renderer: {
    debug: { checkShaderErrors: boolean; onShaderError: null };
    properties: { get: (m: unknown) => unknown };
    extensions: { has: () => boolean };
    domElement: EventTarget;
    getContext: () => { isContextLost: () => boolean };
    compile: () => Set<THREE.Material>;
  };
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  framesHeld: boolean;
  frame: number | undefined;
  requestFrame: () => void;
  cancelFrame: () => void;
  setCityShadows: (tier: ShadowTier) => void;
}

const linked = (name: string): FakeProgram => ({
  name,
  isReady: () => true,
  diagnostics: { runnable: true, programLog: "" },
  getUniforms: () => ({}),
});
const unlinked = (name: string): FakeProgram => ({
  name,
  isReady: () => true,
  diagnostics: { runnable: false, programLog: "too many uniforms" },
  getUniforms: () => ({}),
});

/**
 * A view with one mesh whose material's current program is the one
 * `programFor` names for the tier being compiled, as three picks a program
 * per light state; three keeps the older ones too.
 */
function minimalView(
  programFor: (tier: ShadowTier) => FakeProgram = (t) => linked(t),
) {
  const tiers: ShadowTier[] = [];
  const heldAtFrame: boolean[] = [];
  const material = new THREE.MeshStandardMaterial();
  let current: FakeProgram | undefined;
  let compiling = false;
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(), material));
  const view: SwitchView = {
    container: { dataset: { cityShadows: "off" } },
    cityShadows: { setTier: (tier) => tiers.push(tier) },
    renderer: {
      debug: { checkShaderErrors: true, onShaderError: null },
      properties: {
        get: (m) => (m === material ? { currentProgram: current } : {}),
      },
      extensions: { has: () => true },
      domElement: new EventTarget(),
      getContext: () => ({ isContextLost: () => false }),
      compile: () => {
        compiling = true;
        current = {
          ...programFor(view.container.dataset["cityShadows"] as never),
          isReady: () => !compiling,
        };
        return new Set([material]);
      },
    },
    scene,
    camera: new THREE.PerspectiveCamera(),
    framesHeld: false,
    frame: undefined,
    requestFrame: () => heldAtFrame.push(view.framesHeld),
    cancelFrame: () =>
      (
        BuildingView.prototype as unknown as {
          cancelFrame(this: unknown): void;
        }
      ).cancelFrame.call(view),
    setCityShadows: (tier) =>
      BuildingView.prototype.setCityShadows.call(view, tier),
  };
  const switchTo = (tier: ShadowTier) =>
    BuildingView.prototype.switchCityShadows.call(view, tier);
  return {
    view,
    tiers,
    heldAtFrame,
    finish: () => {
      compiling = false;
    },
    /** The context is lost and restored: three's table starts empty. */
    loseAndRestore: () => {
      current = undefined;
      view.renderer.domElement.dispatchEvent(new Event("webglcontextlost"));
    },
    switchTo,
  };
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
    const { view, tiers, finish, switchTo } = minimalView((tier) =>
      tier === "high" ? unlinked("MeshStandardMaterial") : linked(tier),
    );
    const done = switchTo("high");
    finish();
    await expect(done).resolves.toContain("MeshStandardMaterial");
    expect(tiers).toEqual(["high", "off"]);
    expect(view.container.dataset["cityShadows"]).toBe("off");
    expect(view.framesHeld).toBe(false);
  });

  // Why: a phone may reset its GPU while the shadow programs compile. The
  // frames are held over the compile, so a wait that does not notice the
  // loss leaves the picture still until its 15 s timeout.
  it("gives the frames back at once when the context is lost and restored", async () => {
    vi.useFakeTimers();
    try {
      for (const lostAtMs of [0, 5, 10, 25, 1000]) {
        const { view, tiers, heldAtFrame, loseAndRestore, switchTo } =
          minimalView();
        const done = switchTo("high");
        await vi.advanceTimersByTimeAsync(lostAtMs);
        expect(view.framesHeld).toBe(true);
        loseAndRestore();
        await vi.advanceTimersByTimeAsync(10);
        expect(view.framesHeld, `lost at ${lostAtMs} ms`).toBe(false);
        await expect(done).resolves.toMatch(/context was lost/);
        expect(tiers).toEqual(["high", "off"]);
        expect(heldAtFrame.at(-1)).toBe(false);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  // Why: the boot path sets the link's tier with no check, and three keeps
  // a material's failed program until the material is disposed. Turning
  // the shadows off must still succeed, or the switch would revert into
  // the broken tier and could never leave it.
  it("turns off a tier whose programs failed", async () => {
    const { view, tiers, finish, switchTo } = minimalView((tier) =>
      tier === "high" ? unlinked("MeshStandardMaterial") : linked(tier),
    );
    view.container.dataset["cityShadows"] = "high";
    const off = switchTo("off");
    finish();
    await expect(off).resolves.toBeNull();
    expect(tiers).toEqual(["off"]);
    expect(view.container.dataset["cityShadows"]).toBe("off");
  });

  // Why: `requestFrame` refuses while held, but a frame scheduled just
  // before the hold began would still draw mid-compile, the synchronous
  // recompile the hold exists to avoid.
  it("cancels a frame already scheduled when the hold starts", async () => {
    const cancel = vi.fn();
    vi.stubGlobal("cancelAnimationFrame", cancel);
    const { view, finish, switchTo } = minimalView();
    view.frame = 42;
    const done = switchTo("high");
    expect(cancel).toHaveBeenCalledWith(42);
    expect(view.frame).toBeUndefined();
    finish();
    await done;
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

describe("BuildingView.setTerrain and the city shadows", () => {
  // Why this test matters: the shadow fit needs the terrain's relief in its
  // city box (a hill above the tallest building, a valley below the
  // floor). The relief reaches the shadows only through this call, so a
  // terrain load that skipped it would fit the far map to a flat city.
  // Its reach too: the haze hides the ground's end, and one that began at
  // the near square's end would hide the ground beyond it.
  it("hands the shadows and the haze the new field's relief and reach", () => {
    const groundChanged = vi.fn();
    const setGroundRim = vi.fn();
    const view = Object.assign(
      Object.create(BuildingView.prototype) as object,
      {
        ground: new THREE.Mesh(new THREE.PlaneGeometry(10, 10, 1, 1)),
        displacement: "cpu",
        atmosphere: { setGroundRim },
        groundDebug: false,
        requestFrame: () => undefined,
        cityShadows: { groundChanged },
      },
    );
    const field = {
      heights: Float32Array.from([40, 50, 75, 60]),
      side: 2,
      extentM: 5,
      centreEnu: { x: 3, y: 4 },
      datum: 50,
      hasData: true,
      missing: 0,
      total: 4,
      reliefM: 35,
      nearReliefM: 35,
      heightAt: () => 0,
    };
    BuildingView.prototype.setTerrain.call(view, field);
    expect(groundChanged).toHaveBeenLastCalledWith({ lowM: -10, highM: 25 }, 5);
    expect(setGroundRim).toHaveBeenLastCalledWith({ x: 3, z: -4 }, 5);
    BuildingView.prototype.setTerrain.call(view, undefined, { x: 3, y: 4 });
    expect(groundChanged).toHaveBeenLastCalledWith({ lowM: 0, highM: 0 }, 2400);
    expect(setGroundRim).toHaveBeenLastCalledWith({ x: 3, z: -4 }, 2400);
  });

  // Why this test matters: a link may keep the haze at the near ground's end
  // to compare the two pictures. Where the ground ends nearer than the link
  // says, the haze has to hide that end, or the ground stops as a hard line.
  it("keeps the haze where the link wants it, never beyond the ground", () => {
    const setGroundRim = vi.fn();
    const view = Object.assign(
      Object.create(BuildingView.prototype) as object,
      { ground: new THREE.Mesh(), atmosphere: { setGroundRim } },
    );
    const rimFor = (hazeRimM: number | undefined, reachM: number): unknown => {
      Object.assign(view, { hazeRimM });
      (
        BuildingView.prototype as unknown as {
          moveGroundTo(c: { x: number; y: number }, reachM: number): void;
        }
      ).moveGroundTo.call(view, { x: 0, y: 0 }, reachM);
      return setGroundRim.mock.lastCall?.[1];
    };
    expect(rimFor(2400, 5568)).toBe(2400);
    expect(rimFor(5568, 5568)).toBe(5568);
    expect(rimFor(5568, 2400)).toBe(2400);
    expect(rimFor(undefined, 5568)).toBe(5568);
  });
});
