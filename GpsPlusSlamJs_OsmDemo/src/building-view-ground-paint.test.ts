/**
 * The painted ground on the lit ground material: the hook order and the
 * appearance switch.
 *
 * Why these tests matter: the lit ground carries two shader patches
 * (slope, paint), and the paint patch sets a program cache key.
 * A patch installed after it without a key would be compiled into a program
 * the key does not describe, so two materials could share a stale program;
 * one installed by replacement would silently drop the other. And the painted
 * appearance changes two compile-time material settings (flat shading) as well
 * as uniforms: if the material is not marked for recompilation, the switch
 * shows the old facets under the new colour, and if `data-ground-program` is not rewritten, the e2e cannot tell
 * the switch happened. The paint's noise must stay on the ground across a
 * re-anchor, and its sun must be the scene's sun.
 *
 * @see building-view.ts.md
 */

import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { createGroundPaintUniforms } from "gps-plus-slam-app-framework/visualization/ground-paint";
import { enuFrameAt, type LatLng } from "osm-h3";

import type * as PaintModule from "gps-plus-slam-app-framework/visualization/ground-paint";

import { BuildingView, installLitGroundPatches } from "./building-view.js";
import type * as SlopeModule from "./ground-slope-shader.js";

/**
 * The install order, as it happens. The slope patch sets no program cache
 * key, so a slope installed after the paint leaves every uniform, every
 * chunk and the key's "ground-paint" as they were: only the order of the
 * calls shows it. These pass-through wrappers log each install.
 */
const installs = vi.hoisted(() => [] as string[]);
vi.mock("./ground-slope-shader.js", async (importActual) => {
  const actual = await importActual<typeof SlopeModule>();
  return {
    ...actual,
    installGroundSlope: (
      ...args: Parameters<typeof actual.installGroundSlope>
    ) => {
      installs.push("slope");
      actual.installGroundSlope(...args);
    },
  };
});
vi.mock(
  "gps-plus-slam-app-framework/visualization/ground-paint",
  async (importActual) => {
    const actual = await importActual<typeof PaintModule>();
    return {
      ...actual,
      installGroundPaint: (
        ...args: Parameters<typeof actual.installGroundPaint>
      ) => {
        installs.push("paint");
        actual.installGroundPaint(...args);
      },
    };
  },
);
import type { GroundAppearance } from "./ground-mode.js";
import { DEFAULT_LIGHT_SETTINGS } from "./light-settings.js";
import { slopeColourUniforms } from "./ground-slope-shader.js";

function groundUniforms() {
  return {
    uSlope: { value: 0 },
    ...slopeColourUniforms(),
    ...createGroundPaintUniforms(),
  };
}

function compile(
  material: THREE.Material,
): THREE.WebGLProgramParametersWithUniforms {
  const shader = {
    uniforms: {},
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  } as unknown as THREE.WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  return shader;
}

describe("installLitGroundPatches", () => {
  it("installs slope and paint, with the paint last and keyed", () => {
    const material = new THREE.MeshStandardMaterial();
    installLitGroundPatches(material, groundUniforms());
    const shader = compile(material);
    // Both patches reached the program: neither replaced the other.
    expect(shader.fragmentShader).toContain("uSlope");
    expect(shader.fragmentShader).toContain("uniform float uPaint;");
    expect(Object.keys(shader.uniforms)).toEqual(
      expect.arrayContaining(["uSlope", "uPaint", "uPaintOffset"]),
    );
    // The paint's key is the material's key (the order itself is pinned by
    // the next test).
    expect(material.customProgramCacheKey()).toContain("ground-paint");
  });

  it("installs the slope, then the paint", () => {
    // The paint's key must describe the whole program, so no keyless patch
    // may come after it: the order is the rule `ground-paint.ts` states.
    installs.length = 0;
    installLitGroundPatches(new THREE.MeshStandardMaterial(), groundUniforms());
    expect(installs).toEqual(["slope", "paint"]);
  });

  it("refuses a second install on the same material", () => {
    // The paint keeps one install per material; a second call (a constructor
    // run twice over a shared material) would stack two multiplies.
    const material = new THREE.MeshStandardMaterial();
    installLitGroundPatches(material, groundUniforms());
    expect(() => installLitGroundPatches(material, groundUniforms())).toThrow(
      /already installed/,
    );
  });
});

interface AppearanceView {
  groundAppearance: GroundAppearance;
  groundDebug: boolean;
  landUse: { setAppearance: (a: GroundAppearance) => void };
  applyGroundRamp: () => void;
  groundUniforms: ReturnType<typeof groundUniforms>;
  ground: { material: THREE.Material };
  groundMaterial: THREE.MeshStandardMaterial;
  groundRampMaterial: THREE.MeshBasicMaterial;
  container: { dataset: Record<string, string> };
  frames: number;
  requestFrame: () => void;
}

function view(): AppearanceView {
  const groundMaterial = new THREE.MeshStandardMaterial({
    flatShading: true,
    roughness: 0.42,
  });
  const v: AppearanceView = {
    groundAppearance: "plain",
    groundDebug: false,
    landUse: { setAppearance: () => undefined },
    applyGroundRamp: () => undefined,
    groundUniforms: groundUniforms(),
    ground: { material: groundMaterial },
    groundMaterial,
    groundRampMaterial: new THREE.MeshBasicMaterial(),
    container: { dataset: {} },
    frames: 0,
    requestFrame: () => {
      v.frames += 1;
    },
  };
  return v;
}

const set = (v: AppearanceView, appearance: GroundAppearance): void => {
  BuildingView.prototype.setGroundAppearance.call(
    v as unknown as BuildingView,
    appearance,
  );
};

describe("BuildingView.setGroundAppearance - painted", () => {
  it("draws the painted ground smooth and matte, with the paint on and the slope off", () => {
    const v = view();
    const version = v.groundMaterial.version;
    set(v, "painted");
    expect(v.groundUniforms.uPaint.value).toBe(1);
    expect(v.groundUniforms.uSlope.value).toBe(0);
    expect(v.groundMaterial.flatShading).toBe(false);
    expect(v.groundMaterial.roughness).toBe(1);
    expect(v.ground.material).toBe(v.groundMaterial);
    // One recompile for the flat-shading define, no more.
    expect(v.groundMaterial.version).toBe(version + 1);
    expect(v.frames).toBe(1);
    expect(v.container.dataset["groundProgram"]).toBe("painted flat=false");
  });

  // Why this test matters: natural ground has its own structure; the mottling
  // of the painted one over it would be a second, foreign pattern.
  it("draws the natural ground smooth and matte, without the paint", () => {
    const v = view();
    set(v, "natural");
    expect(v.groundUniforms.uPaint.value).toBe(0);
    expect(v.groundMaterial.flatShading).toBe(false);
    expect(v.groundMaterial.roughness).toBe(1);
    expect(v.container.dataset["groundProgram"]).toBe("natural flat=false");
  });

  it("restores the faceted, reflective analysis ground on the way back", () => {
    const v = view();
    set(v, "painted");
    const version = v.groundMaterial.version;
    set(v, "slope");
    expect(v.groundUniforms.uPaint.value).toBe(0);
    expect(v.groundUniforms.uSlope.value).toBe(1);
    expect(v.groundMaterial.flatShading).toBe(true);
    expect(v.groundMaterial.roughness).toBe(0.42);
    expect(v.groundMaterial.version).toBe(version + 1);
    expect(v.container.dataset["groundProgram"]).toBe("slope flat=true");
  });

  it("costs no recompile between the faceted appearances", () => {
    // plain, slope and ramp keep today's program: a uniform write or a
    // material swap, never a version bump on the lit material.
    const v = view();
    const version = v.groundMaterial.version;
    set(v, "slope");
    set(v, "ramp");
    set(v, "plain");
    expect(v.groundMaterial.version).toBe(version);
    expect(v.groundUniforms.uPaint.value).toBe(0);
    expect(v.container.dataset["groundProgram"]).toBe("plain flat=true");
  });
});

interface PaintOriginView {
  groundUniforms: ReturnType<typeof groundUniforms>;
  paintPlane: unknown;
  naturalGround: { setOrigin: (origin: LatLng) => void };
  frames: number;
  requestFrame: () => void;
}

function originView(): PaintOriginView {
  const v: PaintOriginView = {
    groundUniforms: groundUniforms(),
    paintPlane: undefined,
    naturalGround: { setOrigin: () => undefined },
    frames: 0,
    requestFrame: () => {
      v.frames += 1;
    },
  };
  return v;
}

const placeAt = (v: PaintOriginView, origin: LatLng): void => {
  BuildingView.prototype.setGroundPaintOrigin.call(
    v as unknown as BuildingView,
    origin,
  );
};

describe("BuildingView.setGroundPaintOrigin", () => {
  // Why this test matters: the paint is noise in scene metres plus an offset.
  // After a re-anchor the scene's origin is somewhere else; without the
  // offset from the session's FIRST frame, the mottle would jump under the
  // user at every re-anchor instead of staying on the ground.
  const first = { lat: 50.9375, lng: 6.9603 };
  const east = enuFrameAt(first).toLatLng({ x: 1000, y: 0 });
  const north = enuFrameAt(first).toLatLng({ x: 0, y: 250 });

  it("starts at a zero offset for the session's first origin", () => {
    const v = originView();
    placeAt(v, first);
    expect(v.groundUniforms.uPaintOffset.value.x).toBeCloseTo(0, 6);
    expect(v.groundUniforms.uPaintOffset.value.y).toBeCloseTo(0, 6);
    expect(v.frames).toBe(1);
  });

  it("offsets a re-anchored scene by its origin's place in the first frame", () => {
    const v = originView();
    placeAt(v, first);
    placeAt(v, east);
    expect(v.groundUniforms.uPaintOffset.value.x).toBeCloseTo(1000, 3);
    expect(v.groundUniforms.uPaintOffset.value.y).toBeCloseTo(0, 3);
    placeAt(v, north);
    expect(v.groundUniforms.uPaintOffset.value.x).toBeCloseTo(0, 3);
    expect(v.groundUniforms.uPaintOffset.value.y).toBeCloseTo(250, 3);
    // Back at the first origin, back at zero: the plane was fixed once and
    // not re-made from a later origin.
    placeAt(v, first);
    expect(v.groundUniforms.uPaintOffset.value.x).toBeCloseTo(0, 6);
    expect(v.frames).toBe(4);
  });
});

describe("BuildingView sun step - the paint's sun", () => {
  // Why this test matters: the paint's sun term shades slopes toward the sun.
  // Fed from anywhere but the sun step, it would light the hills from a
  // direction the scene's own light and sky disagree with.
  it("hands the sun step's direction to the paint", () => {
    const sun = new THREE.DirectionalLight();
    const v = {
      groundUniforms: groundUniforms(),
      cityShadows: { sunChanged: () => undefined },
      sunSteps: 0,
      container: { dataset: {} as Record<string, string> },
      sun,
      cityLook: { setSurfaceGain: () => undefined },
      sunAngles: { elevationRad: 0.5, azimuthRad: 1 },
      lightSettings: DEFAULT_LIGHT_SETTINGS,
    };
    const direction = new THREE.Vector3(0.3, 0.5, -0.8).normalize();
    (
      BuildingView.prototype as unknown as {
        finishSunStep: (d: THREE.Vector3) => void;
      }
    ).finishSunStep.call(v, direction);
    const fed = v.groundUniforms.uPaintSunDir.value;
    expect(fed.x).toBeCloseTo(direction.x, 6);
    expect(fed.y).toBeCloseTo(direction.y, 6);
    expect(fed.z).toBeCloseTo(direction.z, 6);
  });
});

describe("BuildingView.setAmbientOcclusion", () => {
  // Why this test matters: main.ts lists an AO box switch in the perf log
  // only when the pass actually flipped, or the log claims earlier frames ran another setting.
  interface AoView {
    ao: { enabled: boolean };
  }
  function aoView(enabled: boolean): AoView {
    return Object.assign(Object.create(BuildingView.prototype) as object, {
      ao: { enabled },
      container: { dataset: {} },
      requestFrame: () => {},
    });
  }
  const setAo = (v: AoView, on: boolean): boolean =>
    BuildingView.prototype.setAmbientOcclusion.call(
      v as unknown as BuildingView,
      on,
    );

  it("reports a flip of the pass", () => {
    const v = aoView(true);
    expect(setAo(v, false)).toBe(true);
    expect(v.ao.enabled).toBe(false);
    expect(setAo(v, true)).toBe(true);
    expect(v.ao.enabled).toBe(true);
  });

  it("reports no flip when the box asks for what is drawn", () => {
    expect(setAo(aoView(true), true)).toBe(false);
    expect(setAo(aoView(false), false)).toBe(false);
  });
});

describe("BuildingView.noteGroundSwitch", () => {
  // Why this test matters: the perf log lists the picker's switches so its
  // frame times stay attributable; the setters must not list one each (a
  // switch of both axes would read as two, and the boot as a switch), so
  // the one record is this call, made per switch, after both axes are set.
  function switchView(recording: boolean) {
    return Object.assign(Object.create(BuildingView.prototype) as object, {
      perfRecorder: recording ? {} : undefined,
      groundChanges: [] as {
        displacement: string;
        appearance: string;
        ao: string;
      }[],
      displacement: "none",
      groundAppearance: "painted",
      ao: { enabled: false },
    });
  }

  it("lists the ground in use once per call while the perf log records", () => {
    const v = switchView(true);
    BuildingView.prototype.noteGroundSwitch.call(v as unknown as BuildingView);
    expect(v.groundChanges).toEqual([
      expect.objectContaining({
        displacement: "none",
        appearance: "painted",
        ao: "off",
      }),
    ]);
  });

  // Why: the occlusion is drawn in the city's own frames only, so a log of a
  // page with the globe in it must not say that it ran.
  it("says the ambient occlusion is off while the globe draws the frames", () => {
    for (const [drawsAlone, said] of [
      [true, "off"],
      [false, "on"],
    ] as const) {
      const v = Object.assign(switchView(true), {
        ao: { enabled: true },
        world: { drawsAlone: () => drawsAlone },
      });
      BuildingView.prototype.noteGroundSwitch.call(
        v as unknown as BuildingView,
      );
      expect(v.groundChanges[0]?.ao).toBe(said);
    }
  });

  it("lists nothing without the perf log", () => {
    const v = switchView(false);
    BuildingView.prototype.noteGroundSwitch.call(v as unknown as BuildingView);
    expect(v.groundChanges).toEqual([]);
  });

  it("is not called by the appearance setter itself", () => {
    const v = Object.assign(view(), {
      perfRecorder: {},
      groundChanges: [] as unknown[],
    });
    set(v, "painted");
    expect(v.groundChanges).toEqual([]);
  });
});
