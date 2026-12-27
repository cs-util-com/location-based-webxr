/**
 * What the sampler count refuses to count.
 *
 * Why this file matters: the count is held against the 16 texture units a
 * phone may have. A texture it does not know of would leave the list too
 * short, and a program that does not link on the phone would pass.
 */
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { fragmentSamplers } from "./fragment-samplers.js";

const withTextures = (...slots: string[]) =>
  new THREE.MeshStandardMaterial(
    Object.fromEntries(slots.map((slot) => [slot, new THREE.Texture()])),
  );

describe("fragmentSamplers", () => {
  // Why this test matters: three switches each of its texture slots on with a
  // define of its own, and the count sets only those of the imagery and the
  // bump. A normal map and a roughness map on the relief would take two more
  // units on the phone while the list stayed as long as before.
  it("refuses a texture in a slot it does not count, and names the slot", () => {
    for (const slot of [
      "normalMap",
      "roughnessMap",
      "metalnessMap",
      "aoMap",
      "lightMap",
      "emissiveMap",
      "alphaMap",
      "envMap",
    ]) {
      expect(() => fragmentSamplers(withTextures("map", slot)), slot).toThrow(
        slot,
      );
    }
  });

  // Why this test matters: a refusal of every texture would pass the test
  // above. The imagery and the bump each take a unit; the displacement is read
  // by the vertex program alone and takes none here.
  it("counts the imagery and the bump, and no displacement", () => {
    const names = fragmentSamplers(
      withTextures("map", "bumpMap", "displacementMap"),
    );
    expect(names.sort()).toEqual(["bumpMap", "dfgLUT", "map"]);
  });
});
