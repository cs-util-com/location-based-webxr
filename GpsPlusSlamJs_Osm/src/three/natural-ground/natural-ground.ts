/**
 * The natural ground as an option of the painted one: what `applyGroundTint`
 * adds to its shader, and the textures and colours it draws from.
 *
 * @see natural-ground.ts.md
 */
import * as THREE from "three";

import type { GroundTint } from "../../mesh/ground-tint.js";
import { GROUND_SHORE_BASE } from "../../mesh/ground-tint.js";
import { byteOf } from "./kind.js";
import { groundLayersAt, NOISE_LAYERS } from "./layers.js";
import { groundNoiseTexture } from "./noise.js";
import {
  groundKindOf,
  naturalGroundPalette,
  type GroundClimate,
} from "./tones.js";

/** A land that is green all year, without mountains. */
export const GREEN_LAND: GroundClimate = { dryness: 0, treeLineM: 2200 };

/** One natural ground; it can dress every tint of one material in turn. */
export interface NaturalGround {
  /**
   * The point the scene's metres east and north count from. RangeError as
   * `groundLayersAt`.
   */
  setOrigin(origin: { readonly lat: number; readonly lng: number }): void;
  /** Shown by the next tint. RangeError for a dryness outside 0..1. */
  setClimate(climate: GroundClimate): void;
  /** The height over the sea that the scene draws at y = 0, metres. */
  setDatum(heightM: number): void;
  /** The colours of a tint as this ground shows them. */
  palette(tint: GroundTint): number[];
  /** Points the uniforms at a tint's raster. */
  show(tint: GroundTint, palette: readonly number[]): void;
  /** Frees the raster of the shown tint. */
  clear(): void;
  /** Frees the noise too. */
  dispose(): void;
  readonly uniforms: Readonly<Record<string, { value: unknown }>>;
}

/** The far picture has half the raster's texels a side: near by it is not read. */
const FAR_STEP = 2;

const WATER = byteOf("water");

/**
 * The colours of the raster for the distance: each texel the mean of four, its
 * alpha 255 on land and 0 on water as in `groundTintTexture`.
 */
export function farGroundTexture(
  tint: GroundTint,
  palette: readonly number[],
  anisotropy: number,
): THREE.DataTexture {
  const { width, height, classes } = tint;
  const w = Math.ceil(width / FAR_STEP);
  const h = Math.ceil(height / FAR_STEP);
  const rgba = new Uint8Array(w * h * 4);
  const colours = Uint32Array.from({ length: 256 }, (_, byte) => {
    const cls = byte >= GROUND_SHORE_BASE ? WATER : byte;
    return palette[cls] ?? palette[0] ?? 0;
  });
  for (let r = 0; r < h; r++) {
    const row = r * FAR_STEP * width;
    const next = r * FAR_STEP + 1 < height ? row + width : row;
    for (let c = 0; c < w; c++) {
      const left = c * FAR_STEP;
      const right = left + 1 < width ? left + 1 : left;
      const bytes = [
        classes[row + left]!,
        classes[row + right]!,
        classes[next + left]!,
        classes[next + right]!,
      ] as const;
      let [red, green, blue, land] = [0, 0, 0, 0];
      for (const byte of bytes) {
        const rgb = colours[byte]!;
        red += rgb >> 16;
        green += (rgb >> 8) & 255;
        blue += rgb & 255;
        land += byte === WATER || byte >= GROUND_SHORE_BASE ? 0 : 255;
      }
      const at = (r * w + c) * 4;
      rgba[at] = red / 4;
      rgba[at + 1] = green / 4;
      rgba[at + 2] = blue / 4;
      rgba[at + 3] = land / 4;
    }
  }
  const texture = new THREE.DataTexture(rgba, w, h);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}

/** Two bytes a texel: the class, and what lies beside it (0 without a detail). */
export function groundCellsTexture(tint: GroundTint): THREE.DataTexture {
  const { width, height, classes, detail } = tint;
  if (detail !== undefined && detail.length !== classes.length) {
    throw new RangeError("the ground's detail does not match its classes");
  }
  const cells = new Uint8Array(width * height * 2);
  for (let i = 0; i < classes.length; i++) {
    cells[i * 2] = classes[i]!;
    cells[i * 2 + 1] = detail?.[i] ?? 0;
  }
  const texture = new THREE.DataTexture(cells, width, height, THREE.RGFormat);
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}

/** `sun` is the unit direction to the sun in the scene, read at every frame. */
export function createNaturalGround(sun: {
  readonly value: THREE.Vector3;
}): NaturalGround {
  let climate = GREEN_LAND;
  const cells: { value: THREE.DataTexture | null } = { value: null };
  const noise = groundNoiseTexture();
  const tones = { value: [] as THREE.Vector4[] };
  const layers = { value: NOISE_LAYERS.map(() => new THREE.Vector4()) };
  const eastScale = { value: 1 };
  const climateNow = { value: new THREE.Vector3(0, climate.treeLineM, 0) };
  const setOrigin: NaturalGround["setOrigin"] = (origin) => {
    const next = groundLayersAt(origin);
    eastScale.value = next.eastScale;
    next.layers.forEach((layer, i) => layers.value[i]!.set(...layer));
  };
  setOrigin({ lat: 0, lng: 0 });
  const clear = () => {
    cells.value?.dispose();
    cells.value = null;
  };
  return {
    setOrigin,
    setClimate(next) {
      if (!(next.dryness >= 0 && next.dryness <= 1)) {
        throw new RangeError(`a dryness is 0 to 1, got ${next.dryness}`);
      }
      climate = next;
      climateNow.value.x = next.dryness;
      climateNow.value.y = next.treeLineM;
    },
    setDatum(heightM) {
      climateNow.value.z = heightM;
    },
    palette: (tint) => naturalGroundPalette(tint.palette, climate),
    show(tint, palette) {
      clear();
      cells.value = groundCellsTexture(tint);
      const colour = new THREE.Color();
      tones.value = palette.map((rgb, byte) => {
        colour.setHex(rgb);
        return new THREE.Vector4(
          colour.r,
          colour.g,
          colour.b,
          groundKindOf(byte),
        );
      });
    },
    clear,
    dispose() {
      clear();
      noise.dispose();
    },
    uniforms: {
      groundCells: cells,
      groundNoise: { value: noise },
      groundTones: tones,
      groundLayers: layers,
      groundEastScale: eastScale,
      groundSun: sun,
      groundClimate: climateNow,
    },
  };
}
