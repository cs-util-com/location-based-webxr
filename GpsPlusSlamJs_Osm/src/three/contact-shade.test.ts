import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { createContactShade, type ChainPatch } from "./contact-shade.js";

type Shader = THREE.WebGLProgramParametersWithUniforms;

/** Notes each patch and its key, as the app's chain would install it. */
function chained() {
  const patches: {
    material: THREE.Material;
    key: string;
    shader: () => Shader;
  }[] = [];
  const chain: ChainPatch = (material, patch, key) => {
    patches.push({
      material,
      key,
      shader: () => {
        const kind =
          material instanceof THREE.MeshLambertMaterial
            ? THREE.ShaderLib.lambert
            : THREE.ShaderLib.standard;
        const shader = {
          uniforms: {},
          vertexShader: kind.vertexShader,
          fragmentShader: kind.fragmentShader,
        } as Shader;
        patch(shader);
        return shader;
      },
    });
  };
  return { patches, chain };
}

const mesh = (material: THREE.Material, layer?: string): THREE.Mesh => {
  const made = new THREE.Mesh(new THREE.BoxGeometry(), material);
  if (layer !== undefined) made.userData["cityLayer"] = layer;
  return made;
};

describe("contact shade", () => {
  // WHY: a patched overlay, water or sky would be darkened by houses it does
  // not stand between, and a second patch on a material darkens it twice.
  it("patches each lit, solid material once", () => {
    const { patches, chain } = chained();
    const shade = createContactShade({ chain });
    const wall = new THREE.MeshStandardMaterial();
    const crown = new THREE.MeshLambertMaterial();
    const water = new THREE.MeshStandardMaterial();
    water.userData["water"] = true;
    const root = new THREE.Group();
    root.add(
      mesh(wall, "buildings"),
      mesh(wall, "buildings"),
      mesh(crown),
      mesh(water),
      mesh(new THREE.MeshStandardMaterial({ transparent: true })),
      mesh(new THREE.MeshBasicMaterial()),
    );
    shade.applyTo(root);
    shade.applyTo(root);
    expect(patches.map((p) => p.material)).toEqual([wall, crown]);
    expect(new Set(patches.map((p) => p.key)).size).toBe(2);
  });

  // WHY: on the shader of the installed three.js, so a renamed chunk fails
  // here and not as a city that silently lost its shade. One texture more is
  // what a phone's limit of 16 leaves room for.
  it("adds one texture read after the light has fallen", () => {
    const { patches, chain } = chained();
    const shade = createContactShade({ chain });
    shade.applyTo(mesh(new THREE.MeshStandardMaterial(), "buildings"));
    shade.applyTo(mesh(new THREE.MeshLambertMaterial(), "roads"));
    for (const [i, { shader }] of patches.entries()) {
      const { fragmentShader, uniforms } = shader();
      const before = (text: string) => fragmentShader.indexOf(text);
      expect(before("#include <lights_fragment_end>")).toBeGreaterThan(0);
      expect(before("textureLod( contactPlan")).toBeGreaterThan(
        before("#include <lights_fragment_end>"),
      );
      expect(before("textureLod( contactPlan")).toBeLessThan(
        before("vec3 outgoingLight"),
      );
      expect(fragmentShader.match(/textureLod\(/g)).toHaveLength(1);
      expect(Object.keys(uniforms).sort()).toEqual([
        "contactLook",
        "contactPlan",
        "contactSquare",
      ]);
      expect(fragmentShader.includes("#define CONTACT_HOUSE")).toBe(i === 0);
    }
  });

  // WHY: AR borrows the materials and shows the real street: nothing may be
  // drawn or darkened there. One uniform does it, with no new program.
  it("is switched off by its uniform and then draws no picture", () => {
    const { patches, chain } = chained();
    const shade = createContactShade({ chain });
    shade.applyTo(mesh(new THREE.MeshStandardMaterial()));
    const look = patches[0]!.shader().uniforms["contactLook"]!
      .value as THREE.Vector2;
    expect(look.toArray()).toEqual([1, 1]);
    shade.setEnabled(false);
    expect(look.x).toBe(0);
    const unused = {} as THREE.WebGLRenderer;
    expect(
      shade.follow({
        renderer: unused,
        target: new THREE.Vector3(),
        ground: mesh(new THREE.MeshStandardMaterial()),
        city: mesh(new THREE.MeshStandardMaterial(), "buildings"),
      }),
    ).toBe(false);
    shade.setEnabled(true);
    expect(look.x).toBe(1);
  });

  // WHY: the value goes straight into every surface's colour.
  it("refuses a share of dirt outside 0 to 1", () => {
    const { chain } = chained();
    for (const dirt of [-0.1, 1.1, Number.NaN]) {
      expect(() => createContactShade({ chain, dirt })).toThrow(RangeError);
    }
  });
});
