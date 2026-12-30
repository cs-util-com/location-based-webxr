/**
 * What the ground itself looks like, for the trial `try=surface`: worked out
 * in the ground's shader from the class and the direction of each metre. Lawn
 * with mown stripes, fields with rows and wheel tracks, leaves on the floor of
 * a wood, sand, gravel and rock. No triangle and no draw more.
 * A trial: no sidecar and no test yet.
 */
import * as THREE from "three";
import { chainShaderPatch } from "gps-plus-slam-app-framework/utils/chain-shader-patch";
import { TRIAL_AREA_FIELDS, TRIAL_COVER, type TrialGround } from "osm-h3";

import { CROPS, cropOf } from "./crop-of.js";

export interface GroundSurface {
  /** Patches the ground's lit material, once, after every other patch. */
  install(material: THREE.Material): void;
  setGround(ground: TrialGround): void;
  setShift(x: number, z: number): void;
  /** Which grounds are painted, by the names in the link. */
  show(isOn: (name: string) => boolean): void;
}

/** What the shader tells apart. */
const LOOK = {
  none: 0,
  lawn: 1,
  meadow: 2,
  field: 3,
  wood: 4,
  sand: 5,
  rock: 6,
  yard: 7,
  bare: 8,
  bed: 9,
} as const;

const DECLARE = `
uniform sampler2D surfaceMap;
uniform vec4 surfaceAt;
uniform float surfaceOn;
uniform vec3 surfaceParts;
float surfHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float surfNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(surfHash(i), surfHash(i + vec2(1, 0)), f.x), mix(surfHash(i + vec2(0, 1)), surfHash(i + vec2(1, 1)), f.x), f.y);
}
// How much of a pattern of this size is left where a pixel covers more of it.
float surfKeep(float sizeM, float pixelM) { return 1.0 - smoothstep(0.25, 0.7, pixelM / sizeM); }
// A line across v: 1 in its middle, as wide as given, soft by the pixel.
float surfLine(float v, float every, float wide, float pixelM) {
  float d = abs(fract(v / every + 0.5) - 0.5) * every;
  return (1.0 - smoothstep(wide - pixelM * 0.5, wide + pixelM * 0.5 + 0.02, d)) * min(1.0, wide * 2.5 / max(pixelM, 0.001));
}
vec3 surfacePaint(vec3 base, vec2 worldAt) {
  vec2 at = worldAt - surfaceAt.xy;
  if (at.x < 1.0 || at.y < 1.0 || at.x > surfaceAt.z - 1.0 || at.y > surfaceAt.z - 1.0) return base;
  float pixelM = max(length(dFdx(worldAt)), length(dFdy(worldAt)));
  float big = surfNoise(at / 7.0) * 0.6 + surfNoise(at / 2.3 + 9.0) * 0.4;
  // THE EDGE OF TWO GROUNDS wanders a little: a mapped line is never that straight.
  vec2 wander = (vec2(surfNoise(at * 1.3), surfNoise(at * 1.3 + 40.0)) - 0.5) * 0.9;
  vec4 m = texelFetch(surfaceMap, ivec2(at + wander), 0);
  int look = int(m.r * 255.0 + 0.5);
  if (look == ${LOOK.none}) return base;
  if (surfaceOn < 1.5) {
    float isShown = look == ${LOOK.yard} ? surfaceParts.x : look == ${LOOK.bed} ? surfaceParts.y : look == ${LOOK.field} ? surfaceParts.z : 0.0;
    if (isShown < 0.5) return base;
  }
  float turn = m.g * 3.14159265;
  vec2 dir = vec2(cos(turn), sin(turn));
  float along = dot(at, dir), across = dot(at, vec2(-dir.y, dir.x));
  float fine = surfNoise(at * 9.0) * surfKeep(0.11, pixelM) + 0.5 * (1.0 - surfKeep(0.11, pixelM));
  float mid = surfNoise(at * 2.6 + 3.0) * surfKeep(0.4, pixelM) + 0.5 * (1.0 - surfKeep(0.4, pixelM));
  float wide = surfNoise(at / 19.0 + 5.0);
  vec3 c = base;
  if (look == ${LOOK.lawn} || look == ${LOOK.meadow}) {
    float wild = look == ${LOOK.meadow} ? 1.0 : 0.55;
    c *= 1.0 + (fine - 0.5) * 0.34 + (mid - 0.5) * 0.2 * wild;
    c = mix(c, c * vec3(1.14, 1.06, 0.8), smoothstep(0.42, 0.8, big) * 0.6 * wild);
    c = mix(c, c * vec3(0.76, 0.88, 0.8), smoothstep(0.5, 0.85, wide) * 0.6 * wild);
    if (look == ${LOOK.lawn} && m.b > 0.35) {
      float stripe = smoothstep(-0.12 - pixelM, 0.12 + pixelM, sin(across * 3.14159 / 2.2));
      c *= 1.0 + (stripe - 0.5) * 0.13 * surfKeep(4.4, pixelM);
    }
  } else if (look == ${LOOK.field}) {
    vec3 soil = vec3(0.31, 0.225, 0.14);
    int crop = int(m.a * 255.0 + 0.5);
    // THE CROP'S OWN COLOUR over the paint: from afar a field is what grows.
    vec3 leaf = crop == 1 ? vec3(0.60, 0.47, 0.235) : crop == 2 ? vec3(0.17, 0.29, 0.065) : crop == 3 ? vec3(0.12, 0.235, 0.06) : crop == 4 ? vec3(0.70, 0.55, 0.07) : crop == 5 ? vec3(0.27, 0.42, 0.10) : c;
    c = mix(c, leaf, 0.72);
    float row = surfLine(across, 0.75, 0.2, pixelM) * surfKeep(0.75, pixelM) + 0.5 * (1.0 - surfKeep(0.75, pixelM));
    float bare = crop == 2 || crop == 3 ? 0.55 : 0.2;
    c = mix(mix(c, soil, bare), c * 1.06, row);
    c *= 0.94 + big * 0.12 + (fine - 0.5) * 0.2;
    // THE WHEELS of the tractor leave two lines every 18 m.
    float track = max(surfLine(across + 0.9, 18.0, 0.22, pixelM), surfLine(across - 0.9, 18.0, 0.22, pixelM));
    c = mix(c, soil * 1.15, track * 0.62);
    // Broad bands along the field, as the harvester leaves them.
    c *= 1.0 + (surfNoise(vec2(across / 6.0, along / 160.0)) - 0.5) * 0.16;
  } else if (look == ${LOOK.wood}) {
    vec3 leaves = vec3(0.155, 0.115, 0.055);
    float litter = smoothstep(0.25, 0.7, big * 0.7 + mid * 0.3);
    c = mix(c * 1.5, leaves, 0.7 * litter);
    c *= 0.78 + fine * 0.5;
  } else if (look == ${LOOK.sand}) {
    float ripple = sin(across * 9.0 + surfNoise(at * 0.8) * 7.0);
    c = mix(c, vec3(0.72, 0.58, 0.36), 0.45);
    c *= 1.0 + ripple * 0.05 * surfKeep(0.7, pixelM) + (big - 0.5) * 0.16 + (fine - 0.5) * 0.1;
  } else if (look == ${LOOK.rock}) {
    vec3 stone = vec3(0.36, 0.33, 0.29);
    float crack = abs(surfNoise(at * 0.55 + wander) - 0.5);
    c = stone * (0.78 + 0.4 * mid) * mix(0.55, 1.0, smoothstep(0.0, 0.05 + pixelM * 0.2, crack));
    c = mix(c, base, 0.35 * smoothstep(0.55, 0.75, big));
  } else if (look == ${LOOK.yard}) {
    c = vec3(0.33, 0.44, 0.135);
    c *= 1.0 + (fine - 0.5) * 0.34 + (mid - 0.5) * 0.2;
    c = mix(c, c * vec3(1.14, 1.04, 0.8), smoothstep(0.42, 0.8, big) * 0.5);
  } else if (look == ${LOOK.bare}) {
    c *= 0.86 + fine * 0.2 + big * 0.12;
  } else if (look == ${LOOK.bed}) {
    c = vec3(0.2, 0.14, 0.09) * (0.8 + fine * 0.45);
  }
  // From far off only the broad patches stay.
  return c;
}`;

export function createGroundSurface(): GroundSurface {
  const blank = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  blank.needsUpdate = true;
  const uniforms = {
    surfaceMap: { value: blank as THREE.Texture },
    surfaceAt: { value: new THREE.Vector4(0, 0, 0, 0) },
    surfaceOn: { value: 0 },
    surfaceParts: { value: new THREE.Vector3() },
  };
  let origin = { x: 0, y: 0 };
  return {
    install(material) {
      chainShaderPatch(
        material,
        (shader) => {
          Object.assign(shader.uniforms, uniforms);
          const anchor = "#include <roughnessmap_fragment>";
          if (!shader.fragmentShader.includes(anchor)) {
            throw new Error("trial surface: no roughness chunk");
          }
          shader.vertexShader = shader.vertexShader
            .replace("void main() {", "varying vec2 vSurfXZ;\nvoid main() {")
            .replace(
              "#include <begin_vertex>",
              "#include <begin_vertex>\nvSurfXZ = (modelMatrix * vec4(transformed, 1.0)).xz;",
            );
          shader.fragmentShader = shader.fragmentShader
            .replace(
              "void main() {",
              () => `varying vec2 vSurfXZ;\n${DECLARE}\nvoid main() {`,
            )
            .replace(
              anchor,
              () =>
                `if (surfaceOn > 0.5) diffuseColor.rgb = surfacePaint(diffuseColor.rgb, vec2(vSurfXZ.x, -vSurfXZ.y));\n${anchor}`,
            );
        },
        "trial-surface",
      );
    },
    setGround(ground) {
      const { side, cover, area, areas } = ground;
      const data = new Uint8Array(side * side * 4);
      const names = ground.classNames;
      const lookOf = (value: number): number => {
        if (value === 0) return LOOK.meadow;
        if (value > names.length) {
          if (value < names.length + 11) return LOOK.field;
          if (value < names.length + 17) return LOOK.meadow;
          if (value === TRIAL_COVER.flowerbed) return LOOK.bed;
          if (value === TRIAL_COVER.shrubbery) return LOOK.bed;
          if (value === TRIAL_COVER.rock) return LOOK.rock;
          if (value === TRIAL_COVER.scree) return LOOK.bare;
          if (value === TRIAL_COVER.bank) return LOOK.meadow;
          if (value === TRIAL_COVER.reeds) return LOOK.meadow;
          if (value === TRIAL_COVER.yard) return LOOK.yard;
          if (value === TRIAL_COVER.bunker) return LOOK.sand;
          return LOOK.none;
        }
        switch (names[value - 1]) {
          case "grass":
          case "park":
          case "cemetery":
          case "sport":
            return LOOK.lawn;
          case "meadow":
          case "orchard":
          case "wetland":
          case "scrub":
          case "allotments":
            return LOOK.meadow;
          case "farmland":
            return LOOK.field;
          case "wood":
            return LOOK.wood;
          case "sand":
            return LOOK.sand;
          case "residential":
          case "construction":
          case "farmyard":
          case "railway":
          case "industrial":
            return LOOK.bare;
          default:
            return LOOK.none;
        }
      };
      const looks = Uint8Array.from({ length: 256 }, (_, v) => lookOf(v));
      for (let i = 0; i < cover.length; i += 1) {
        const at = area[i]! * TRIAL_AREA_FIELDS;
        const [ux, uy, kind, seed] = [
          areas[at]!,
          areas[at + 1]!,
          areas[at + 2]!,
          areas[at + 3]!,
        ];
        data[i * 4] = looks[cover[i]!]!;
        let turn = Math.atan2(uy, ux);
        if (turn < 0) turn += Math.PI;
        data[i * 4 + 1] = Math.round((turn / Math.PI) * 255) % 255;
        data[i * 4 + 2] = Math.round(seed * 255);
        const tone = cover[i]! - names.length - 1;
        data[i * 4 + 3] =
          data[i * 4] === LOOK.field
            ? CROPS.indexOf(cropOf(kind, seed, tone, ground.latDeg))
            : 0;
      }
      const texture = new THREE.DataTexture(data, side, side);
      texture.magFilter = THREE.NearestFilter;
      texture.minFilter = THREE.NearestFilter;
      texture.needsUpdate = true;
      if (uniforms.surfaceMap.value !== blank)
        uniforms.surfaceMap.value.dispose();
      uniforms.surfaceMap.value = texture;
      origin = { x: ground.originX, y: ground.originY };
      uniforms.surfaceAt.value.set(origin.x, origin.y, side, 0);
    },
    setShift(x, z) {
      uniforms.surfaceAt.value.x = origin.x + x;
      uniforms.surfaceAt.value.y = origin.y - z;
    },
    show(isOn) {
      const part = (name: string) => (isOn(name) || isOn("surface") ? 1 : 0);
      uniforms.surfaceParts.value.set(
        part("gardens"),
        part("flowers"),
        part("crops"),
      );
      uniforms.surfaceOn.value = isOn("surface")
        ? 2
        : uniforms.surfaceParts.value.lengthSq() > 0
          ? 1
          : 0;
    },
  };
}
