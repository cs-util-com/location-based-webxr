import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { GroundTint } from "osm-h3";
import { createNaturalGround } from "osm-h3/three";

import { landUseTint } from "./land-use-tint.js";
import { GROUND_COLOUR } from "./surface-colours.js";

/** A 2 x 1 tint: one park texel, one unpainted. */
function tintOf(ground = GROUND_COLOUR): GroundTint {
  return {
    width: 2,
    height: 1,
    texelM: 2,
    originX: -2,
    originY: -1,
    classes: new Uint8Array([1, 0]),
    palette: [ground, 0x6f9a5c],
    shares: new Map(),
    skipped: 0,
  } as unknown as GroundTint;
}

function groundMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: GROUND_COLOUR });
}

/** Runs the material's compile hook on three's own shader, as the renderer would. */
function compiled(material: THREE.Material): {
  uniforms: Record<string, { value: unknown }>;
  fragmentShader: string;
} {
  const shader = {
    uniforms: {},
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  } as unknown as THREE.WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  return shader;
}

const groundOn = (material: THREE.Material): unknown =>
  compiled(material).uniforms["groundOn"]?.value;

/** A 2 x 1 tint baked in two looks: look 1 paints the park blue. */
function lookedTint(): GroundTint {
  return {
    ...tintOf(),
    lookPalettes: [
      [GROUND_COLOUR, 0x6f9a5c],
      [0x202020, 0x0000ff],
    ],
  };
}

describe("landUseTint with looks", () => {
  // WHY: a time-of-day build's tint must follow the blend: the weights set
  // before the tint arrived apply to it, and its neutral (the fade target
  // at the window's edge) follows the mixed ground, or the ground under
  // the tint keeps look 0's colour while the rest of the page moves.
  it("hands a looked tint the weights and the ground as its neutral", () => {
    const material = groundMaterial();
    const control = landUseTint(material);
    control.setLookWeights([0, 1]);
    control.setTint(lookedTint());
    const neutral = (): number[] =>
      (compiled(material).uniforms["groundNeutral"]?.value as THREE.Vector3)
        .toArray()
        .map((c) => Math.round(c * 1e6) / 1e6);
    const want = (hex: number): number[] =>
      new THREE.Color(hex).toArray().map((c) => Math.round(c * 1e6) / 1e6);
    expect(neutral()).toEqual(want(GROUND_COLOUR));
    control.setGroundColour(0x405060);
    expect(neutral()).toEqual(want(0x405060));
    expect(material.color.getHex()).toBe(0xffffff);
    expect(() => control.setLookWeights([1])).toThrow(RangeError);
  });

  // WHY: a fixed scheme's tint is the build byte for byte; weights left
  // over from a blend must not reach it (a tint without looks refuses them).
  it("leaves a tint without looks alone", () => {
    const control = landUseTint(groundMaterial());
    control.setLookWeights([0, 1]);
    expect(() => control.setTint(tintOf())).not.toThrow();
    expect(() => control.setGroundColour(0x405060)).not.toThrow();
  });
});

describe("landUseTint on natural ground", () => {
  const sun = { value: new THREE.Vector3(0, 1, 0) };
  const isNatural = (material: THREE.Material): boolean =>
    compiled(material).fragmentShader.includes("groundNatural(");

  // Why this test matters: the picker changes the ground while a tint is
  // drawn; each of the two grounds is its own program over one raster, and the
  // other appearances must come back exactly as they were.
  it("draws the same tint again when the appearance changes", () => {
    const material = groundMaterial();
    const natural = createNaturalGround(sun);
    const control = landUseTint(material, { natural: () => natural });
    control.setAppearance("painted");
    control.setTint(tintOf());
    expect(isNatural(material)).toBe(false);
    control.setAppearance("natural");
    expect(isNatural(material)).toBe(true);
    expect(control.neutral()).toBe(natural.neutral());
    control.setAppearance("painted");
    expect(isNatural(material)).toBe(false);
    expect(control.neutral()).toBe(GROUND_COLOUR);
  });

  // Why this test matters: before the first city the ground is bare; in the
  // scheme's colour it would change when the city comes.
  it("shows its own colour before the first tint", () => {
    const material = groundMaterial();
    const natural = createNaturalGround(sun);
    const control = landUseTint(material, {
      natural: () => natural,
      appearance: "natural",
    });
    control.expectGround(0x405060);
    expect(material.color.getHex()).toBe(natural.neutral());
    control.setGroundColour(0x203040);
    expect(material.color.getHex()).toBe(natural.neutral());
  });

  // Why this test matters: a look that blends by the hour hands weights to
  // its tint; natural ground has no looks and must not be asked for them.
  it("takes a tint of several looks without them", () => {
    const material = groundMaterial();
    const natural = createNaturalGround(sun);
    const control = landUseTint(material, {
      natural: () => natural,
      appearance: "natural",
    });
    control.setLookWeights([0, 1]);
    expect(() => control.setTint(lookedTint())).not.toThrow();
    expect(() => control.setLookWeights([1, 0])).not.toThrow();
    expect(control.neutral()).toBe(natural.neutral());
  });
});

describe("the ground without land use", () => {
  // WHY: a base colour drawn around the tint must be the colour the tint
  // itself fades to, or its edge shows as a line: the tint's own neutral when
  // it is fixed, the current ground when it is in looks or not there.
  it("is the tint's neutral, or the scheme's ground", () => {
    const control = landUseTint(groundMaterial());
    expect(control.neutral()).toBe(GROUND_COLOUR);
    control.setGroundColour(0x405060);
    expect(control.neutral()).toBe(0x405060);
    control.setTint(tintOf(0x112233));
    expect(control.neutral()).toBe(0x112233);
    control.setTint(lookedTint());
    expect(control.neutral()).toBe(0x405060);
  });
});

describe("the ground before any map data", () => {
  const COMING = 0x7d8a55;

  // WHY: the scheme is known at the start, the city only seconds later. A
  // ground (and the globe's land, which takes this neutral) that waits for
  // the city stands grey-blue until then, and jumps.
  it.each(["plain", "slope", "painted"] as const)(
    "has the coming city's neutral in the %s ground",
    (appearance) => {
      const material = groundMaterial();
      const control = landUseTint(material, { appearance });
      control.expectGround(COMING);
      expect(control.neutral()).toBe(COMING);
      expect(material.color.getHex()).toBe(COMING);
      control.setGroundColour(COMING);
      control.setTint(tintOf(COMING));
      expect(control.neutral()).toBe(COMING);
    },
  );

  // WHY: the analysis grounds are read against their own grey, so what the
  // city will wear must not reach them, whichever is set first.
  it("keeps its own colour with the tint off and under the height ramp", () => {
    const material = groundMaterial();
    const control = landUseTint(material);
    const expectNeutral = (rgb: number): void => {
      expect(control.neutral()).toBe(rgb);
      expect(material.color.getHex()).toBe(rgb);
    };
    control.setWanted(false);
    control.expectGround(COMING);
    expectNeutral(GROUND_COLOUR);
    control.setWanted(true);
    expectNeutral(COMING);
    control.setAppearance("ramp");
    expectNeutral(GROUND_COLOUR);
    control.setAppearance("plain");
    expectNeutral(COMING);
  });

  // WHY: the city that came decides from then on (AR builds its own scheme).
  it("gives way to the ground of the city that came", () => {
    const material = groundMaterial();
    const control = landUseTint(material);
    control.expectGround(COMING);
    control.setGroundColour(0x405060);
    expect(control.neutral()).toBe(0x405060);
    expect(material.color.getHex()).toBe(0x405060);
    expect(() => control.expectGround(-1)).toThrow(RangeError);
  });
});

describe("landUseTint", () => {
  it("applies a build's tint, white material, shown by default", () => {
    // WHY: the default look (owner Q6) is the tint on in the plain and slope
    // grounds; the material must be white under it, or the neutral is squared.
    const material = groundMaterial();
    const control = landUseTint(material);
    control.setTint(tintOf());
    expect(control.showing()).toBe(true);
    expect(material.color.getHex()).toBe(0xffffff);
    expect(groundOn(material)).toBe(1);
    expect(material.customProgramCacheKey()).toContain("ground-tint");
  });

  it("hides it for the layer switch and the height ramp, without changing the colour", () => {
    // WHY: the e2e luma and chroma gates run with the switch off and must see
    // exactly today's ground; off is the neutral everywhere on a white material.
    const material = groundMaterial();
    const control = landUseTint(material);
    control.setTint(tintOf());
    control.setWanted(false);
    expect(control.showing()).toBe(false);
    expect(groundOn(material)).toBe(0);
    expect(material.color.getHex()).toBe(0xffffff);
    control.setWanted(true);
    control.setAppearance("ramp");
    expect(control.showing()).toBe(false);
    expect(groundOn(material)).toBe(0);
    control.setAppearance("slope");
    expect(control.showing()).toBe(true);
    expect(groundOn(material)).toBe(1);
  });

  it("shows under the painted ground and hides again under the ramp", () => {
    // WHY: the painted ground's land cover IS the tint (its warm class tones
    // over the olive base), so painted must show it like the plain and slope
    // grounds; only the height ramp hides it, whichever ground came before.
    const material = groundMaterial();
    const control = landUseTint(material);
    control.setTint(tintOf());
    control.setAppearance("painted");
    expect(control.showing()).toBe(true);
    expect(groundOn(material)).toBe(1);
    control.setAppearance("ramp");
    expect(control.showing()).toBe(false);
    expect(groundOn(material)).toBe(0);
    control.setAppearance("painted");
    expect(control.showing()).toBe(true);
  });

  it("starts hidden when the switch is already off at the first build", () => {
    // WHY: a tint arriving after the user switched it off must not flash on.
    const material = groundMaterial();
    const control = landUseTint(material, { wanted: false });
    control.setTint(tintOf());
    expect(control.showing()).toBe(false);
    expect(groundOn(material)).toBe(0);
  });

  it("replaces the previous tint and frees its texture", () => {
    // WHY: every full build brings a new raster; keeping the old texture alive
    // is a GPU leak per rebuild, and the new one must be the one sampled.
    const material = groundMaterial();
    const control = landUseTint(material);
    control.setTint(tintOf());
    const first = compiled(material).uniforms["groundTint"]
      ?.value as THREE.Texture;
    let freed = false;
    first.addEventListener("dispose", () => {
      freed = true;
    });
    control.setTint(tintOf(0x707070));
    const second = compiled(material).uniforms["groundTint"]?.value;
    expect(freed).toBe(true);
    expect(second).not.toBe(first);
    expect(second).toBeInstanceOf(THREE.Texture);
    // One patch, not two stacked: the fragment declares the sampler once.
    const declarations =
      compiled(material).fragmentShader.match(/uniform sampler2D groundTint;/g)
        ?.length ?? 0;
    expect(declarations).toBe(1);
  });

  it("is a no-op for the same tint again", () => {
    // WHY: a redraw from the cached payload hands the same object back; it must
    // not rebuild a texture per layer toggle.
    const material = groundMaterial();
    const control = landUseTint(material);
    const tint = tintOf();
    control.setTint(tint);
    const texture = compiled(material).uniforms["groundTint"]?.value;
    control.setTint(tint);
    expect(compiled(material).uniforms["groundTint"]?.value).toBe(texture);
  });

  it("gives the material the scheme's ground whenever no tint is applied", () => {
    // WHY: the scheme's ground has one owner in both states; a
    // ground set while a tint is applied must land when the tint goes.
    const material = groundMaterial();
    const control = landUseTint(material);
    control.setGroundColour(0x405060);
    expect(material.color.getHex()).toBe(0x405060);
    control.setTint(tintOf(0x405060));
    control.setGroundColour(0x8899aa);
    expect(material.color.getHex()).toBe(0xffffff);
    control.setTint(undefined);
    expect(control.showing()).toBe(false);
    expect(material.color.getHex()).toBe(0x8899aa);
    expect(material.customProgramCacheKey()).not.toContain("ground-tint");
  });

  it("refuses a ground colour that is not 0xrrggbb", () => {
    // WHY: the colour comes from a scheme table; a typo must fail loudly here
    // rather than paint the ground black.
    const control = landUseTint(groundMaterial());
    for (const bad of [-1, 0x1000000, 1.5, Number.NaN]) {
      expect(() => control.setGroundColour(bad)).toThrow(RangeError);
    }
  });

  it("dispose frees the tint and leaves the ground colour", () => {
    // WHY: the view's dispose must not leave a texture or a white ground behind.
    const material = groundMaterial();
    const control = landUseTint(material);
    control.setTint(tintOf());
    control.dispose();
    expect(control.showing()).toBe(false);
    expect(material.color.getHex()).toBe(GROUND_COLOUR);
    expect(material.customProgramCacheKey()).not.toContain("ground-tint");
  });
});

describe("the shore under the exact water", () => {
  const shored = (): GroundTint => ({ ...tintOf(), hasShore: true });
  const shoreOf = (material: THREE.Material): number[] => {
    const { value } = compiled(material).uniforms["groundShore"]!;
    return (value as THREE.Vector2).toArray();
  };

  // WHY: the paint is replaced while the user walks. A new one that forgot the
  // range would show its blurred edge beside the exact water again.
  it("is kept for every later paint, and given back", () => {
    const material = groundMaterial();
    const landUse = landUseTint(material);
    const near = { fromM: 500, toM: 800 };
    landUse.setShore(near);
    landUse.setTint(shored());
    expect(shoreOf(material)).toEqual([500, 800]);
    landUse.setTint(shored());
    expect(shoreOf(material)).toEqual([500, 800]);
    landUse.setShore(undefined);
    const [from, to] = shoreOf(material);
    expect(from).toBeGreaterThan(to!);
  });
});
