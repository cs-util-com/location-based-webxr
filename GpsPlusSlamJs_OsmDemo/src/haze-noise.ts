/**
 * The noise the haze's fog banks follow, as a texture that repeats: the sky's own
 * cloud noise, spread so that every value is as frequent as any other. Then "over
 * 0.6" is true of four tenths of the land, and a look can say how much of it lies
 * under a bank.
 *
 * @see haze-noise.ts.md
 */
import { createCloudTexture } from "gps-plus-slam-app-framework/visualization/atmosphere/cloud-layer";
import { type DataTexture, LinearFilter } from "three";

/** Each value's place among all of them, 0 to 255. */
export function evenlySpread(values: Uint8Array): Uint8Array {
  const count = new Uint32Array(256);
  for (const value of values) count[value]! += 1;
  const place = new Uint8Array(256);
  let below = 0;
  for (let value = 0; value < 256; value++) {
    const middle = below + count[value]! / 2;
    place[value] = Math.round((255 * middle) / values.length);
    below += count[value]!;
  }
  return values.map((value) => place[value]!);
}

/** The texture, red only; the caller disposes it. */
export function createHazeNoise(): DataTexture {
  const noise = createCloudTexture();
  // The sky holds the same values: a copy is spread, never the values themselves.
  noise.image.data = evenlySpread(noise.image.data as Uint8Array);
  // One level, read in a loop: a mipmap's would need a slope that no loop has.
  noise.generateMipmaps = false;
  noise.minFilter = LinearFilter;
  return noise;
}
