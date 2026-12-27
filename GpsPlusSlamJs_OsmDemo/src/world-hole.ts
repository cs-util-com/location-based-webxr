/**
 * The square hole in the globe's tiles where the demo's ground lies: every
 * tile's material drops the fragments inside it. Moved by a uniform, so a
 * change compiles nothing. Not three's clipping planes: `compile` leaves
 * them out of the program it builds, so the first draw of every tile
 * material linked a second one and the page stood still for seconds.
 *
 * @see world-hole.ts.md
 */
import * as THREE from "three";

const PROGRAM_KEY = "world-hole";
const FRAGMENT_CHUNK = "#include <clipping_planes_fragment>";
const VERTEX_CHUNK = "#include <clipping_planes_vertex>";

export interface WorldHole {
  /** A tile set's `load-model` listener, after those that give materials. */
  readonly onLoad: (event: unknown) => void;
  open(min: THREE.Vector3, max: THREE.Vector3): void;
  close(): void;
}

const put = (source: string, at: string, more: string): string => {
  if (!source.includes(at)) throw new Error(`The hole found no ${at}`);
  return source.replace(at, `${at}\n${more}`);
};

export function createWorldHole(): WorldHole {
  /** West, north, east and south edge in the globe's world (x, z). */
  const sides = { value: new THREE.Vector4() };
  const close = () => {
    // The edges the wrong way round: nothing lies inside.
    sides.value.set(1, 1, -1, -1);
  };
  close();
  const cut = new WeakSet<THREE.Material>();
  const cutInto = (material: THREE.Material) => {
    if (cut.has(material)) return;
    cut.add(material);
    const compiled = material.onBeforeCompile.bind(material);
    const key = material.customProgramCacheKey.bind(material);
    material.onBeforeCompile = (shader, renderer) => {
      compiled(shader, renderer);
      shader.uniforms["uWorldHole"] = sides;
      shader.vertexShader = `varying highp vec2 vWorldHoleAt;\n${put(
        shader.vertexShader,
        VERTEX_CHUNK,
        "vWorldHoleAt = ( modelMatrix * vec4( transformed, 1.0 ) ).xz;",
      )}`;
      shader.fragmentShader = `uniform highp vec4 uWorldHole;
varying highp vec2 vWorldHoleAt;
${put(
  shader.fragmentShader,
  FRAGMENT_CHUNK,
  `if ( all( greaterThan( vWorldHoleAt, uWorldHole.xy ) ) &&
  all( lessThan( vWorldHoleAt, uWorldHole.zw ) ) ) discard;`,
)}`;
    };
    material.customProgramCacheKey = () => `${key()}|${PROGRAM_KEY}`;
    material.needsUpdate = true;
  };
  return {
    onLoad(event) {
      const { scene } = event as { scene?: THREE.Object3D };
      scene?.traverse((o) => {
        const material = (o as Partial<THREE.Mesh>).material;
        for (const m of material === undefined ? [] : [material].flat()) {
          cutInto(m);
        }
      });
    },
    open(min, max) {
      sides.value.set(min.x, min.z, max.x, max.z);
    },
    close,
  };
}
