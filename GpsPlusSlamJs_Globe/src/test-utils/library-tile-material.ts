/**
 * The material the installed tile library puts on a terrain tile, for the
 * tests that read the shader our own patches make of it.
 *
 * Test support only: production never imports it.
 */
import * as THREE from "three";
// Types only: the no-build lab must be able to serve every file of this
// package's src, and a type import never reaches the browser. The caller
// passes vitest's `vi` in.
import type { VitestUtils } from "vitest";

import { createGlobeTerrain } from "../globe-terrain.js";

/** The plugin draws height tiles on an OffscreenCanvas; Node has none. */
export function stubOffscreenCanvas(vi: VitestUtils): void {
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      getContext() {
        return null;
      }
    },
  );
}

/**
 * The material the installed tile library itself puts on a terrain tile,
 * with its bump code in the compile hook. The library does not export the
 * class, so its plugin builds one tile here, with only the height download
 * and the tile's bounding volume replaced.
 */
export async function libraryTileMaterial(
  vi: VitestUtils,
): Promise<THREE.MeshLambertMaterial> {
  stubOffscreenCanvas(vi);
  // The library resolves its tileset's base path against the page.
  vi.stubGlobal("window", { location: { href: "http://127.0.0.1/" } });
  try {
    const terrain = createGlobeTerrain({
      url: "/heights/{z}/{x}/{y}.png",
      imagery: {
        tiling: { maxLevel: 5 },
        init: () => Promise.resolve(),
        hasContent: () => false,
        lockTexture: () => Promise.resolve(null),
        getTexture: () => new THREE.Texture(),
        releaseTexture: () => {},
      },
      template: new THREE.MeshStandardMaterial(),
      heightScale: 1,
      device: "phone" as const,
    });
    const plugin = terrain.plugin as unknown as {
      loadRootTileset(): Promise<{ root: { children: object[] } }>;
      _gridCache: { lock: () => Promise<THREE.Texture> };
      parseToMesh(
        buffer: null,
        tile: object,
        extension: string,
        uri: string,
        signal: AbortSignal,
      ): Promise<THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>>;
    };
    const { root } = await plugin.loadRootTileset();
    const tile = {
      ...root.children[0],
      engineData: {
        boundingVolume: {
          getSphere: (sphere: THREE.Sphere) =>
            sphere.set(new THREE.Vector3(), 1),
          setRegionData: () => {},
        },
      },
    };
    plugin._gridCache.lock = () =>
      Promise.resolve(
        new THREE.DataTexture(
          new Float32Array(16),
          4,
          4,
          THREE.RedFormat,
          THREE.FloatType,
        ),
      );
    const mesh = await plugin.parseToMesh(
      null,
      tile,
      "",
      "",
      new AbortController().signal,
    );
    return mesh.material;
  } finally {
    vi.unstubAllGlobals();
  }
}
