/**
 * Today's clouds from a satellite: NOAA's global longwave infrared mosaic
 * (GMGSI), fetched once per page load from nowCOAST's WMS, decoded off the
 * main thread, turned into cloud cover by a brightness ramp and composed on
 * the GPU with the fixed cloud map (which keeps the poles the picture does
 * not cover) into ONE one-channel map, which then replaces the fixed map
 * for every cloud reader. A failed or slow fetch keeps the fixed map.
 *
 * @see globe-live-clouds.ts.md
 */
import * as THREE from "three";

import { smoothstep } from "./globe-ease.js";
import { globeSource } from "./globe-sources.js";

export const LIVE_CLOUDS = {
  /** The service's layer: the hourly global longwave (about 12 um) mosaic. */
  layer: "global_longwave_imagery_mosaic",
  /** The picture asked for, the whole Earth: about 20 km a pixel. */
  width: 2048,
  height: 1024,
  /**
   * The brightness ramp, grey levels 0-255 (cold is bright): cover is
   * smoothstep(rampLow, rampHigh, grey). Measured on a real picture: clear
   * sea about 71, the hot desert 96, cold storm tops 187; 110/180 gives a
   * mean cover of 0.21 within 60 degrees, the fixed map's 0.23.
   */
  rampLow: 110,
  rampHigh: 180,
  /**
   * The polar blend, degrees of latitude: the live picture whole to
   * `fullLatDeg`, gone from `noneLatDeg`. The picture's data ends at 71.5
   * to 73 degrees and is pure white beyond, which would read as overcast.
   */
  fullLatDeg: 67,
  noneLatDeg: 71,
  /** A fetch slower than this is aborted: the fixed map stays. */
  timeoutMs: 20_000,
  /**
   * The largest file accepted, bytes (the real one is about 160 kB): a
   * larger answer is refused before it is decoded.
   */
  maxBytes: 4_000_000,
  /** The composed map's size (capped by the device's largest texture). */
  composeWidth: 4096,
} as const;

/** The GetMap request for the whole Earth (WMS 1.3.0: EPSG:4326 is lat,lon). */
export function liveCloudsUrl(): string {
  const query = new URLSearchParams({
    service: "WMS",
    version: "1.3.0",
    request: "GetMap",
    layers: LIVE_CLOUDS.layer,
    styles: "",
    crs: "EPSG:4326",
    bbox: "-90,-180,90,180",
    width: String(LIVE_CLOUDS.width),
    height: String(LIVE_CLOUDS.height),
    format: "image/jpeg",
  });
  return `${globeSource("live-clouds").path}?${query.toString()}`;
}

/** Cloud cover (0-1) of a grey level (0-255) of the picture. */
export function liveCloudCover(grey: number): number {
  const { rampLow, rampHigh } = LIVE_CLOUDS;
  return smoothstep((grey - rampLow) / (rampHigh - rampLow));
}

/** The live picture's share (0-1) at a latitude, degrees. */
export function livePolarWeight(latDeg: number): number {
  const { fullLatDeg, noneLatDeg } = LIVE_CLOUDS;
  return (
    1 - smoothstep((Math.abs(latDeg) - fullLatDeg) / (noneLatDeg - fullLatDeg))
  );
}

const f = (v: number) => v.toFixed(6);

/** The GLSL twins of `liveCloudCover` (grey 0-1) and `livePolarWeight`. */
export const LIVE_CLOUDS_GLSL = /* glsl */ `
float liveCloudCover(float grey) {
  return smoothstep(${f(LIVE_CLOUDS.rampLow / 255)}, ${f(LIVE_CLOUDS.rampHigh / 255)}, grey);
}
float livePolarWeight(float latDeg) {
  return 1.0 - smoothstep(${f(LIVE_CLOUDS.fullLatDeg)}, ${f(LIVE_CLOUDS.noneLatDeg)}, abs(latDeg));
}`;

interface FetchLiveCloudsIo {
  readonly fetch?: typeof fetch;
  /** Decodes the body, off the main thread (`createImageBitmap`). */
  readonly decode?: (blob: Blob) => Promise<ImageBitmap>;
  readonly warn?: (message: string) => void;
  readonly timeoutMs?: number;
}

/**
 * Decoded as sent (the first row is the north; the compose pass turns it),
 * the grey levels kept as numbers. No `imageOrientation`: browsers that
 * ignore the options (Safari before 17, Firefox before 98) would hand back
 * the picture unturned and the clouds mirrored.
 */
const decodeOffThread = (blob: Blob) =>
  createImageBitmap(blob, {
    premultiplyAlpha: "none",
    colorSpaceConversion: "none",
  });

const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The file, within the timeout and the byte budget; throws otherwise. */
async function fetchFile(doFetch: typeof fetch, timeoutMs: number) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await doFetch(liveCloudsUrl(), {
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const declared = Number(response.headers.get("content-length"));
    if (declared > LIVE_CLOUDS.maxBytes) {
      controller.abort();
      throw new Error(`${declared} bytes, over the budget`);
    }
    const blob = await response.blob();
    if (blob.size > LIVE_CLOUDS.maxBytes) {
      throw new Error(`${blob.size} bytes, over the budget`);
    }
    return blob;
  } finally {
    clearTimeout(timer);
  }
}

/** The decoded picture, only at the size asked for; throws otherwise. */
async function decodeChecked(
  decode: (blob: Blob) => Promise<ImageBitmap>,
  blob: Blob,
) {
  const picture = await decode(blob);
  const { width, height } = LIVE_CLOUDS;
  if (picture.width !== width || picture.height !== height) {
    picture.close();
    throw new Error(
      `${picture.width}x${picture.height}, not ${width}x${height}`,
    );
  }
  return picture;
}

/**
 * A picture source: the file is fetched on the first call and kept, each
 * call decodes it afresh (a globe frees its picture when disposed). Null,
 * with one warning, when the service fails, refuses, is slower than the
 * timeout, sends too much or no image of the size asked for.
 */
function livePictureSource(
  io: FetchLiveCloudsIo = {},
): () => Promise<ImageBitmap | null> {
  const doFetch = io.fetch ?? ((input, init) => fetch(input, init));
  const decode = io.decode ?? decodeOffThread;
  // eslint-disable-next-line no-console -- the one trace of a failed fetch
  const warn = io.warn ?? ((m: string) => console.warn(m));
  const keepFixed = (e: unknown) => {
    warn(`live clouds: keeping the fixed cloud map (${why(e)})`);
    return null;
  };
  let file: Promise<Blob | null> | null = null;
  return async () => {
    file ??= fetchFile(doFetch, io.timeoutMs ?? LIVE_CLOUDS.timeoutMs).catch(
      keepFixed,
    );
    const blob = await file;
    return blob ? decodeChecked(decode, blob).catch(keepFixed) : null;
  };
}

/** Fetches and decodes the picture once (see `livePictureSource`). */
export function fetchLiveClouds(
  io: FetchLiveCloudsIo = {},
): Promise<ImageBitmap | null> {
  return livePictureSource(io)();
}

/**
 * The page's one source: a globe made again (OsmDemo after AR) decodes the
 * kept file and asks the service no second time.
 */
let pagePicture: (() => Promise<ImageBitmap | null>) | null = null;
const pageLivePicture = () => (pagePicture ??= livePictureSource())();

/** The composed map and what frees it. */
interface ComposedClouds {
  readonly texture: THREE.Texture;
  dispose(): void;
}

/**
 * The GPU work, a seam so the staging is tested without WebGL
 * (`gpuLiveCloudBuilder` is the real one).
 */
export interface LiveCloudBuilder {
  /** Sends the decoded picture to the GPU (one frame). */
  upload(renderer: THREE.WebGLRenderer, picture: ImageBitmap): THREE.Texture;
  /** One full-screen pass: the fixed map and the live cover, blended. */
  compose(
    renderer: THREE.WebGLRenderer,
    fixed: THREE.Texture,
    live: THREE.Texture,
  ): ComposedClouds;
}

const COMPOSE_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const COMPOSE_FRAGMENT = /* glsl */ `
uniform sampler2D tFixed;
uniform sampler2D tLive;
varying vec2 vUv;
${LIVE_CLOUDS_GLSL}
void main() {
  // Rows from the south, as the cloud map's; the picture's from the north.
  float latDeg = (vUv.y - 0.5) * 180.0;
  float fixedCover = texture2D(tFixed, vUv).r;
  float liveCover = liveCloudCover(texture2D(tLive, vec2(vUv.x, 1.0 - vUv.y)).r);
  gl_FragColor = vec4(mix(fixedCover, liveCover, livePolarWeight(latDeg)), 0.0, 0.0, 1.0);
}`;

/**
 * The real builder: the picture as an RGBA texture (an ImageBitmap is
 * never flipped by WebGL; the compose pass reads its rows from the north),
 * composed into a one-channel render target that wraps in longitude, with
 * mipmaps (the readers' filters sample its levels), as the fixed full map
 * does. What a step made is freed when the step throws, and a pass whose
 * program failed to link (three.js only logs that) throws.
 */
const gpuLiveCloudBuilder: LiveCloudBuilder = {
  upload(renderer, picture) {
    const texture = new THREE.Texture(picture);
    texture.flipY = false;
    texture.premultiplyAlpha = false;
    texture.colorSpace = THREE.NoColorSpace;
    texture.generateMipmaps = false;
    texture.minFilter = THREE.LinearFilter;
    texture.wrapS = THREE.RepeatWrapping;
    texture.needsUpdate = true;
    try {
      renderer.initTexture(texture);
    } catch (e) {
      texture.dispose();
      throw e;
    }
    return texture;
  },
  compose(renderer, fixed, live) {
    const max = renderer.capabilities.maxTextureSize;
    const width = Math.min(LIVE_CLOUDS.composeWidth, max);
    const target = new THREE.WebGLRenderTarget(width, width / 2, {
      format: THREE.RedFormat,
      type: THREE.UnsignedByteType,
      colorSpace: THREE.NoColorSpace,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping,
    });
    const material = new THREE.ShaderMaterial({
      uniforms: { tFixed: { value: fixed }, tLive: { value: live } },
      vertexShader: COMPOSE_VERTEX,
      fragmentShader: COMPOSE_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });
    // One triangle over the whole target.
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3),
    );
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    const scene = new THREE.Scene();
    scene.add(mesh);
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const previous = renderer.getRenderTarget();
    const xr = renderer.xr.enabled;
    renderer.xr.enabled = false;
    try {
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      const program = (
        renderer.properties.get(material) as {
          currentProgram?: { diagnostics?: { runnable: boolean } };
        }
      ).currentProgram;
      if (program?.diagnostics?.runnable === false) {
        throw new Error("the compose program did not link");
      }
    } catch (e) {
      target.dispose();
      throw e;
    } finally {
      renderer.setRenderTarget(previous);
      renderer.xr.enabled = xr;
      geometry.dispose();
      material.dispose();
    }
    return { texture: target.texture, dispose: () => target.dispose() };
  },
};

type LiveCloudsStatus =
  /** Waiting for the picture. */
  | "fetching"
  /** Decoded, held; waits for the fixed map, then goes up. */
  | "decoded"
  /** On the GPU; composed on the next frame. */
  | "uploaded"
  /** Composed, and read by every cloud reader. */
  | "in"
  /** No picture, or the GPU step threw: the fixed map stays. */
  | "failed"
  /** The WebGL context is lost: the fixed map shows until it is back. */
  | "lost";

export interface LiveCloudsOptions {
  /** The picture, or null (default: the page's one source). */
  readonly fetchPicture?: () => Promise<ImageBitmap | null>;
  readonly builder?: LiveCloudBuilder;
  /** The page clock (ms), for `swapAtMs`. */
  readonly now?: () => number;
}

export interface LiveClouds {
  /** The map the readers sample: the composed one once in, else `fixed`. */
  texture(fixed: THREE.Texture): THREE.Texture;
  /**
   * Per frame, with the fixed map now and whether it is in: uploads, then
   * composes on a later frame; composes again when the fixed map changes.
   * Never throws.
   */
  update(
    renderer: THREE.WebGLRenderer,
    fixed: THREE.Texture,
    fixedReady: boolean,
  ): void;
  state(): {
    readonly status: LiveCloudsStatus;
    /** The page time (ms) the live map first went in, or null. */
    readonly swapAtMs: number | null;
    readonly error: string | null;
  };
  dispose(): void;
}

/** The live clouds: the fetch starts at once, the swap comes by `update`. */
export function createLiveClouds(options: LiveCloudsOptions = {}): LiveClouds {
  const builder = options.builder ?? gpuLiveCloudBuilder;
  const now = options.now ?? (() => performance.now());
  let disposed = false;
  let failed = false;
  let lost = false;
  let picture: ImageBitmap | null = null;
  let live: THREE.Texture | null = null;
  let composed: ComposedClouds | null = null;
  let composedFrom: THREE.Texture | null = null;
  let swapAtMs: number | null = null;
  let error: string | null = null;
  let canvas: EventTarget | null = null;

  void (options.fetchPicture ?? pageLivePicture)().then(
    (p) => {
      if (disposed) {
        p?.close();
        return;
      }
      picture = p;
      if (!p) failed = true;
    },
    (e: unknown) => {
      failed = true;
      error = why(e);
    },
  );

  const dropGpu = () => {
    live?.dispose();
    live = null;
    composed?.dispose();
    composed = null;
    composedFrom = null;
  };
  const onLost = () => {
    lost = true;
    dropGpu();
  };
  const onRestored = () => {
    lost = false;
  };
  const listen = (renderer: THREE.WebGLRenderer) => {
    const target = (renderer as { domElement?: unknown }).domElement;
    if (canvas || !(target instanceof EventTarget)) return;
    canvas = target;
    canvas.addEventListener("webglcontextlost", onLost);
    canvas.addEventListener("webglcontextrestored", onRestored);
  };
  const status = (): LiveCloudsStatus => {
    if (failed) return "failed";
    if (lost) return "lost";
    if (composed) return "in";
    if (live) return "uploaded";
    return picture ? "decoded" : "fetching";
  };

  /** The upload on one frame; a compose on a later one, per fixed map. */
  const gpuStep = (
    renderer: THREE.WebGLRenderer,
    fixed: THREE.Texture,
    held: ImageBitmap,
  ) => {
    if (!live) {
      live = builder.upload(renderer, held);
      return;
    }
    if (composedFrom === fixed) return;
    composed?.dispose();
    composed = null;
    composed = builder.compose(renderer, fixed, live);
    composedFrom = fixed;
    swapAtMs ??= now();
  };

  return {
    texture: (fixed) => (composed && !lost ? composed.texture : fixed),
    update(renderer, fixed, fixedReady) {
      if (disposed || failed) return;
      listen(renderer);
      if (lost || !picture || !fixedReady) return;
      try {
        gpuStep(renderer, fixed, picture);
      } catch (e) {
        dropGpu();
        failed = true;
        error = why(e);
        // eslint-disable-next-line no-console -- the one trace of a GPU failure
        console.warn(`live clouds: keeping the fixed cloud map (${error})`);
      }
    },
    state: () => ({
      status: status(),
      swapAtMs,
      error,
    }),
    dispose() {
      if (disposed) return;
      disposed = true;
      canvas?.removeEventListener("webglcontextlost", onLost);
      canvas?.removeEventListener("webglcontextrestored", onRestored);
      dropGpu();
      picture?.close();
      picture = null;
    },
  };
}
