import { afterEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";

import type { ShadowTier } from "gps-plus-slam-app-framework/visualization/two-map-shadow-rig";

import { BuildingView } from "./building-view.js";

/**
 * WHY THESE TESTS MATTER. The light dialog's building shadows switch moves
 * the view to a new tier, which recompiles every lit program. The view must
 * hold its frames while the compile runs (the recompile never lands in a
 * frame, not even one already scheduled), end the hold with one frame
 * either way, and on a failed link go back to the tier it had, so the
 * picture never shows a half-switched state. `BuildingView` builds a
 * `WebGLRenderer` and cannot be constructed here, so these run the REAL
 * methods on a minimal view.
 */
interface FakeProgram {
  name: string;
  diagnostics?: { runnable: boolean; programLog: string };
  getUniforms: () => unknown;
  isReady?: () => boolean;
}

interface SwitchView {
  container: { dataset: Record<string, string | undefined> };
  cityShadows: { setTier: (tier: ShadowTier) => void };
  renderer: {
    debug: { checkShaderErrors: boolean; onShaderError: null };
    properties: { get: (m: unknown) => unknown };
    render: () => void;
    getRenderTarget: () => null;
    compile: () => Set<THREE.Material>;
    compileAsync: () => Promise<unknown>;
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
  diagnostics: { runnable: true, programLog: "" },
  getUniforms: () => ({}),
});
const unlinked = (name: string): FakeProgram => ({
  name,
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
  let material = new THREE.MeshStandardMaterial();
  let current: FakeProgram | undefined;
  let madeFor: { material: unknown; tier: string | undefined } | undefined;
  let ready = false;
  let disposed = false;
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(), material));
  const view: SwitchView = {
    container: { dataset: { cityShadows: "off" } },
    cityShadows: { setTier: (tier) => tiers.push(tier) },
    renderer: {
      debug: { checkShaderErrors: true, onShaderError: null },
      properties: {
        get: (m) =>
          m === material && !disposed ? { currentProgram: current } : {},
      },
      render: () => undefined,
      getRenderTarget: () => null,
      compile: () => {
        // As three: a material compiled again for the same lights keeps its
        // program.
        const tier = view.container.dataset["cityShadows"];
        if (madeFor?.material === material && madeFor.tier === tier) {
          return new Set([material]);
        }
        madeFor = { material, tier };
        ready = false;
        current = {
          ...programFor(tier as never),
          isReady: () => ready,
        };
        return new Set([material]);
      },
      // three's own: its timer throws on a disposed material, which has no
      // program any more, and the promise is then never settled.
      compileAsync: () => {
        view.renderer.compile();
        return new Promise((resolve) => {
          const check = () => {
            if (disposed) return;
            if (ready) resolve(0);
            else setTimeout(check, 10);
          };
          setTimeout(check, 10);
        });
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
      ready = true;
    },
    disposeMaterial: () => {
      disposed = true;
      scene.clear();
    },
    replaceMaterial: () => {
      material = new THREE.MeshStandardMaterial();
      current = undefined;
      scene.clear();
      scene.add(new THREE.Mesh(new THREE.BoxGeometry(), material));
    },
    switchTo,
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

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

  // Why: the city's parts are replaced while the page loads. three's own
  // wait never ends once a material it compiled is disposed, so the picture
  // stood still for the check's whole 15 s and the switch then went back
  // as if the shaders had failed.
  it("keeps the new tier when a part is replaced during the compile", async () => {
    vi.useFakeTimers();
    const { view, tiers, disposeMaterial, switchTo } = minimalView();
    const done = switchTo("high");
    disposeMaterial();
    await vi.advanceTimersByTimeAsync(100);
    expect(view.framesHeld).toBe(false);
    await vi.advanceTimersByTimeAsync(20_000);
    await expect(done).resolves.toBeNull();
    expect(tiers).toEqual(["high"]);
  });

  // Why: the part that came instead brings materials nothing has compiled
  // yet. Unless the switch compiles and checks them too, they link in the
  // next frame, and a tier they cannot draw is kept as if it worked.
  it("waits for the part that came during the compile, and checks it", async () => {
    vi.useFakeTimers();
    let replaced = false;
    const { view, tiers, finish, replaceMaterial, switchTo } = minimalView(
      (tier) => (replaced ? unlinked("Replacement") : linked(tier)),
    );
    const done = switchTo("high");
    replaced = true;
    replaceMaterial();
    await vi.advanceTimersByTimeAsync(100);
    expect(view.framesHeld).toBe(true);
    finish();
    await vi.advanceTimersByTimeAsync(100);
    expect(view.framesHeld).toBe(false);
    await expect(done).resolves.toContain("Replacement");
    expect(tiers).toEqual(["high", "off"]);
  });

  // Why: three makes a new `properties` when it restores a lost context. The
  // old one keeps the programs from before, so a check that still reads it
  // keeps a tier the new context cannot draw.
  it("checks the programs of a context restored during the compile", async () => {
    vi.useFakeTimers();
    const { view, tiers, finish, switchTo } = minimalView();
    const done = switchTo("high");
    view.renderer.properties = {
      get: () => ({ currentProgram: unlinked("Restored") }),
    };
    finish();
    await vi.advanceTimersByTimeAsync(100);
    await expect(done).resolves.toContain("Restored");
    expect(tiers).toEqual(["high", "off"]);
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

describe("BuildingView.setGroundDisplacement and the city shadows", () => {
  // Why this test matters: the small models stand on the ground and go with it.
  // The shadow maps are kept between frames, so without a word of it the
  // shadows of cars lay on the houses until the camera had moved 24 m.
  it("has the shadows drawn again when the ground is hidden or shown", () => {
    const castersChanged = vi.fn();
    const view = Object.assign(
      Object.create(BuildingView.prototype) as object,
      {
        ground: new THREE.Mesh(),
        displacement: "cpu",
        requestFrame: () => undefined,
        cityShadows: { castersChanged },
      },
    );
    const calls = (["none", "none", "cpu"] as const).map((mode) => {
      BuildingView.prototype.setGroundDisplacement.call(view, mode);
      return castersChanged.mock.calls.length;
    });
    expect(calls).toEqual([1, 1, 2]);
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
