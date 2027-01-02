/**
 * Small cities of models in a row, and what the layer draws of them, for the
 * tests of `three/near-model-layer.ts`.
 *
 * @see near-model-layers.ts.md
 */

import * as THREE from "three";

import {
  NearModelBuilder,
  type NearModelKindOptions,
  type NearModels,
} from "../mesh/near-models.js";
import { createNearModelLayer } from "../three/near-model-layer.js";

export const at = (x: number, z = 0) => new THREE.Vector3(x, 0, z);

/** A fan of `triangles` triangles at each place, east of the middle. */
export function city(
  kinds: readonly {
    readonly triangles: number;
    readonly east: readonly number[];
    readonly options?: Partial<NearModelKindOptions>;
  }[],
): NearModels {
  const all = new NearModelBuilder();
  kinds.forEach(({ triangles, east, options }, i) => {
    const model = all.kind(`kind${String(i)}`, {
      reachM: 100,
      most: 1000,
      ...options,
    })((b) => {
      for (let k = 0; k < triangles; k += 1) {
        b.face(
          [
            { x: 0, y: 0, h: 0 },
            { x: 1, y: 0, h: 0 },
            { x: 0, y: 0, h: k + 1 },
          ],
          0x808080,
        );
      }
    });
    for (const x of east) all.put(model, { x, y: 0, h: 0 }, { tint: i + 1 });
  });
  return all.build()!;
}

export const shown = (models: NearModels) => {
  const layer = createNearModelLayer();
  layer.show(models);
  return layer;
};

export const meshes = (layer: ReturnType<typeof shown>) =>
  layer.object.children as THREE.Mesh<THREE.InstancedBufferGeometry>[];

/** What the visible draws hold: each copy's place, run and tint. */
export const copiesOf = (layer: ReturnType<typeof shown>) =>
  meshes(layer)
    .filter(({ visible }) => visible)
    .flatMap(({ geometry }) =>
      Array.from({ length: geometry.instanceCount }, (_, i) => ({
        x: geometry.getAttribute("copyPlace").getX(i),
        first: geometry.getAttribute("copyRun").getX(i),
        count: geometry.getAttribute("copyRun").getY(i),
        reachM: geometry.getAttribute("copyRun").getZ(i),
        kind: Math.round(geometry.getAttribute("copyTint").getZ(i) * 255) - 1,
        casts: geometry.getAttribute("copyTint").getW(i) === 1,
      })),
    );
