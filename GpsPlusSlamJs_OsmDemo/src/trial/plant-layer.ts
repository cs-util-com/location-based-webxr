/**
 * Draws any number of small plants near the camera, one draw a shape. Each
 * plant knows how far it is seen and sinks into the ground there, so none pops
 * up. The tiles of ground in view hand over their plants; what grows on a tile
 * is worked out once.
 * A trial: no sidecar and no test yet.
 */
import * as THREE from "three";

/** Place 4, size 4 (wide, tall, reach, 0), leaf rgb, second rgb. */
export const PLANT_FIELDS = 14;

/** The plants of one tile and shape, the ones seen farthest first. */
export interface PlantRun {
  readonly data: Float32Array;
  readonly count: number;
}

function plantMaterial(isSolid: boolean): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    roughness: 1,
    side: isSolid ? THREE.FrontSide : THREE.DoubleSide,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        [
          "#include <common>",
          "attribute vec2 plantShade;",
          "attribute vec4 plantPlace;",
          "attribute vec4 plantSize;",
          "attribute vec3 plantLeaf;",
          "attribute vec3 plantHead;",
          "varying vec3 vPlant;",
          "vec3 plantTurn(vec3 v) { float c = cos(plantPlace.w), s = sin(plantPlace.w); return vec3(c * v.x + s * v.z, v.y, -s * v.x + c * v.z); }",
        ].join("\n"),
      )
      .replace(
        "#include <beginnormal_vertex>",
        // THE SIZE STRETCHES THE FACES: the normal goes the other way.
        "vec3 objectNormal = plantTurn(normalize(normal / vec3(plantSize.x, plantSize.y, plantSize.w)));",
      )
      .replace(
        "#include <begin_vertex>",
        [
          "float plantAway = length((modelViewMatrix * vec4(plantPlace.xyz, 1.0)).xyz);",
          "float plantUp = 1.0 - smoothstep(0.72, 1.0, plantAway / plantSize.z);",
          "vec3 plantAt = position * vec3(plantSize.x, plantSize.y * plantUp, plantSize.w);",
          "vec3 transformed = plantPlace.xyz + plantTurn(plantAt);",
          "if (plantUp <= 0.0) transformed = plantPlace.xyz;",
          "vPlant = mix(plantLeaf, plantHead, plantShade.y) * plantShade.x;",
        ].join("\n"),
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vPlant;")
      .replace(
        "#include <color_fragment>",
        "#include <color_fragment>\ndiffuseColor.rgb *= vPlant;",
      )
      .replace(
        "#include <normal_fragment_begin>",
        // A blade is lit as the ground, whichever side is seen.
        "#include <normal_fragment_begin>\nnormal = normalize(vNormal);",
      );
  };
  material.customProgramCacheKey = () => `trial-plants-${String(isSolid)}`;
  return material;
}

export class PlantLayer {
  readonly mesh: THREE.Mesh<
    THREE.InstancedBufferGeometry,
    THREE.MeshStandardMaterial
  >;
  private buffer: THREE.InstancedInterleavedBuffer | undefined;
  count = 0;
  private filled = 0;

  constructor(
    readonly name: string,
    shape: THREE.BufferGeometry,
    isSolid: boolean,
    readonly room: number,
  ) {
    const geometry = new THREE.InstancedBufferGeometry();
    for (const key of ["position", "normal", "plantShade"]) {
      geometry.setAttribute(key, shape.getAttribute(key));
    }
    geometry.instanceCount = 0;
    this.mesh = new THREE.Mesh(geometry, plantMaterial(isSolid));
    this.mesh.name = `trial-${name}`;
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.visible = false;
    this.mesh.userData["cosmetic"] = true;
    this.mesh.raycast = () => undefined;
  }

  get triangles(): number {
    return (this.mesh.geometry.getAttribute("position").count / 3) * this.count;
  }

  begin(): void {
    this.filled = 0;
  }

  add(run: PlantRun, reached: number): void {
    if (this.buffer === undefined) {
      this.buffer = new THREE.InstancedInterleavedBuffer(
        new Float32Array(this.room * PLANT_FIELDS),
        PLANT_FIELDS,
      );
      this.buffer.setUsage(THREE.DynamicDrawUsage);
      const g = this.mesh.geometry;
      const put = (key: string, size: number, at: number) =>
        g.setAttribute(
          key,
          new THREE.InterleavedBufferAttribute(this.buffer!, size, at),
        );
      put("plantPlace", 4, 0);
      put("plantSize", 4, 4);
      put("plantLeaf", 3, 8);
      put("plantHead", 3, 11);
    }
    const n = Math.min(reached, this.room - this.filled);
    if (n <= 0) return;
    (this.buffer.array as Float32Array).set(
      run.data.subarray(0, n * PLANT_FIELDS),
      this.filled * PLANT_FIELDS,
    );
    this.filled += n;
  }

  end(): void {
    this.count = this.filled;
    this.mesh.visible = this.count > 0;
    this.mesh.geometry.instanceCount = this.count;
    if (this.buffer === undefined || this.count === 0) return;
    this.buffer.clearUpdateRanges();
    this.buffer.addUpdateRange(0, this.count * PLANT_FIELDS);
    this.buffer.needsUpdate = true;
  }
}
