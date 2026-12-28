/**
 * A placed model's geometry with its colour on every vertex.
 *
 * WHY THE COLOUR IS NOT ON THE MATERIAL. A model paints most faces with their
 * own colour, and `vertexColors` multiplies the material's. A material that
 * also carried the model's colour darkened every painted face a second time:
 * grey stone on grey stone came out nearly black. So the vertices carry the
 * colour and the material stays white, as the buildings and roads do, which
 * is also what lets the noon brightening set its factor.
 *
 * @see model-geometry.ts.md
 */

import * as THREE from "three";

import type { MeshData } from "../mesh/mesh-data.js";
import { geometryFrom } from "./city-objects.js";

/** `mesh` with vertex colours: a face the model left unpainted takes `colour`. */
export function modelGeometry(
  mesh: MeshData,
  /** Packed sRGB, `PoiModel.colour`. */
  colour: number,
): THREE.BufferGeometry {
  const colours = new Float32Array(mesh.positions.length);
  const paint = mesh.colours ?? new Float32Array(colours.length).fill(1);
  const vertex = new THREE.Color();
  for (let i = 0; i < colours.length; i += 3) {
    const r = paint[i]!;
    const g = paint[i + 1]!;
    const b = paint[i + 2]!;
    // White is the builder's mark for "not painted". Paint is an sRGB code,
    // which three does not convert in a vertex attribute.
    if (r === 1 && g === 1 && b === 1) vertex.setHex(colour);
    else vertex.setRGB(r, g, b, THREE.SRGBColorSpace);
    vertex.toArray(colours, i);
  }
  return geometryFrom(mesh, colours);
}

/** The white material that goes with it; the noon brightening sets its factor. */
export function modelMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    // Slightly reflective, like the buildings: a fully matte object sits oddly
    // where everything else catches the moving sun.
    roughness: 0.75,
    metalness: 0,
  });
  material.userData["neutralSurface"] = true;
  return material;
}
