/**
 * Today's clouds from a satellite: NOAA's global longwave infrared mosaic
 * (GMGSI), fetched once per page load from nowCOAST's WMS, decoded and cut
 * into strips off the main thread, sent to the GPU a strip a frame, turned
 * into cloud cover by a brightness ramp and composed on
 * the GPU with the fixed cloud map (which keeps the poles the picture does
 * not cover) into ONE one-channel map, which then replaces the fixed map
 * for every cloud reader. A failed or slow fetch keeps the fixed map.
 *
 * @see globe-live-clouds.ts.md
 */
import * as THREE from "three";

import {
  compileAndCheckPrograms,
  type CheckedRenderer,
} from "gps-plus-slam-app-framework/visualization/program-compile-check";

import { smoothstep } from "./globe-ease.js";
import { globeSource } from "./globe-sources.js";

export const LIVE_CLOUDS = {
  /** The service's layer: the hourly global longwave (about 12 um) mosaic. */
  layer: "global_longwave_imagery_mosaic",
  /**
   * The picture asked for, the whole Earth: about 10 km a pixel (the
   * service's own is about 3 km; it refuses 8192 wide).
   */
  width: 4096,
  height: 2048,
  /** The picture's width with data saver on: about 20 km a pixel. */
  saverWidth: 2048,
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
   * `fullLatDeg`, gone from `noneLatDeg`. The picture's data mostly ends at
   * 71.5 to 73 degrees and is pure white beyond (`noDataGrey` catches the
   * white wherever it comes lower: about 70 N east of 30 E, 68 S at times).
   */
  fullLatDeg: 67,
  noneLatDeg: 71,
  /**
   * A grey level from which the picture counts as the service's white
   * no-data (a column at the antimeridian in every picture, the polar caps,
   * an edge down to 68-70 degrees at times): there the fixed map shows.
   * The brightest real cloud top in seven hourly pictures was 239; 240-249
   * came only next to the white.
   */
  noDataGrey: 240,
  /** A fetch slower than this is aborted: the fixed map stays. */
  timeoutMs: 20_000,
  /**
   * The largest file accepted, bytes (the real one: about 545 kB at 4096,
   * 160 kB at 2048 wide): a larger answer is refused before it is decoded.
   */
  maxBytes: 1_500_000,
  /**
   * The composed map's width (capped by the device's largest texture):
   * the fixed full map's half, about 10 km a pixel, the picture's own
   * detail.
   */
  composeWidth: 4096,
  /**
   * The picture goes to the GPU in this many strips of whole rows, one a
   * frame. Measured on a desktop GPU (Chromium on D3D11): the whole 4096
   * picture in one upload was a frame of 88 to 140 ms, a strip of 4096 x
   * 256 one of 3 to 9 ms.
   */
  strips: 8,
} as const;

/**
 * The GetMap request for the whole Earth, `width` wide and half as high
 * (WMS 1.3.0: EPSG:4326 is lat,lon).
 */
export function liveCloudsUrl(width: number = LIVE_CLOUDS.width): string {
  const query = new URLSearchParams({
    service: "WMS",
    version: "1.3.0",
    request: "GetMap",
    layers: LIVE_CLOUDS.layer,
    styles: "",
    crs: "EPSG:4326",
    bbox: "-90,-180,90,180",
    width: String(width),
    height: String(width / 2),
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

/**
 * The composed cover (0-1) of one place: the live cover where the picture
 * has data, blended by latitude with the fixed map's cover; the fixed
 * map's alone where the picture, or a pixel next to it (`nearMax`, the
 * brightest of them), is the service's white. Grey levels 0-255.
 */
export function liveComposedCover(
  fixedCover: number,
  grey: number,
  nearMax: number,
  latDeg: number,
): number {
  const weight = nearMax < LIVE_CLOUDS.noDataGrey ? livePolarWeight(latDeg) : 0;
  return fixedCover + (liveCloudCover(grey) - fixedCover) * weight;
}

const f = (v: number) => v.toFixed(6);

/**
 * The GLSL twins of `liveCloudCover`, `livePolarWeight` and
 * `liveComposedCover` (grey levels 0-1 there).
 */
export const LIVE_CLOUDS_GLSL = /* glsl */ `
float liveCloudCover(float grey) {
  return smoothstep(${f(LIVE_CLOUDS.rampLow / 255)}, ${f(LIVE_CLOUDS.rampHigh / 255)}, grey);
}
float livePolarWeight(float latDeg) {
  return 1.0 - smoothstep(${f(LIVE_CLOUDS.fullLatDeg)}, ${f(LIVE_CLOUDS.noneLatDeg)}, abs(latDeg));
}
float liveComposedCover(float fixedCover, float grey, float nearMax, float latDeg) {
  float weight = nearMax < ${f(LIVE_CLOUDS.noDataGrey / 255)} ? livePolarWeight(latDeg) : 0.0;
  return mix(fixedCover, liveCloudCover(grey), weight);
}`;

interface FetchLiveCloudsIo {
  readonly fetch?: typeof fetch;
  /** Decodes the body, off the main thread (`createImageBitmap`). */
  readonly decode?: (blob: Blob) => Promise<ImageBitmap>;
  readonly warn?: (message: string) => void;
  readonly timeoutMs?: number;
  /** The picture's width (default `LIVE_CLOUDS.width`; half as high). */
  readonly width?: number;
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

/**
 * The body, read as it streams: past the byte budget the download is
 * aborted at once (an answer without a declared length is not buffered
 * whole first).
 */
async function readCapped(response: Response, abort: () => void) {
  const reader = response.body?.getReader();
  if (!reader) return response.blob();
  // The declared type, as `response.blob()` keeps it.
  const type = response.headers.get("content-type") ?? "";
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return new Blob(parts as BlobPart[], { type });
    size += value.byteLength;
    if (size > LIVE_CLOUDS.maxBytes) {
      abort();
      void reader.cancel().catch(() => undefined);
      throw new Error(`over ${LIVE_CLOUDS.maxBytes} bytes, over the budget`);
    }
    parts.push(value);
  }
}

/** The file, within the timeout and the byte budget; throws otherwise. */
async function fetchFile(
  doFetch: typeof fetch,
  timeoutMs: number,
  width: number,
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    // No Referer: a page's address (the map demo's holds the place and
    // the camera) never reaches the service, whatever the page's policy.
    const response = await doFetch(liveCloudsUrl(width), {
      signal: controller.signal,
      referrerPolicy: "no-referrer",
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const declared = Number(response.headers.get("content-length"));
    if (declared > LIVE_CLOUDS.maxBytes) {
      controller.abort();
      throw new Error(`${declared} bytes, over the budget`);
    }
    return await readCapped(response, () => controller.abort());
  } finally {
    clearTimeout(timer);
  }
}

/** The decoded picture, only at the size asked for; throws otherwise. */
async function decodeChecked(
  decode: (blob: Blob) => Promise<ImageBitmap>,
  blob: Blob,
  width: number,
) {
  const picture = await decode(blob);
  const height = width / 2;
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
  const width = io.width ?? LIVE_CLOUDS.width;
  let file: Promise<Blob | null> | null = null;
  return async () => {
    file ??= fetchFile(
      doFetch,
      io.timeoutMs ?? LIVE_CLOUDS.timeoutMs,
      width,
    ).catch(keepFixed);
    const blob = await file;
    return blob ? decodeChecked(decode, blob, width).catch(keepFixed) : null;
  };
}

/** Fetches and decodes the picture once (see `livePictureSource`). */
export function fetchLiveClouds(
  io: FetchLiveCloudsIo = {},
): Promise<ImageBitmap | null> {
  return livePictureSource(io)();
}

/**
 * The page's one source per width: a globe made again (OsmDemo after AR)
 * decodes the kept file and asks the service no second time.
 */
const pagePictures = new Map<number, () => Promise<ImageBitmap | null>>();
const pageLivePicture = (width: number) => {
  let source = pagePictures.get(width);
  if (!source) {
    source = livePictureSource({ width });
    pagePictures.set(width, source);
  }
  return source();
};

/** The composed map and what frees it. */
interface ComposedClouds {
  readonly texture: THREE.Texture;
  dispose(): void;
}

/**
 * The GPU work, a seam so the staging is tested without WebGL
 * (`createGpuLiveCloudBuilder` makes the real one).
 */
export interface LiveCloudBuilder {
  /**
   * Cuts the decoded picture into strips of whole rows, the north first,
   * off the main thread, and frees it.
   */
  slice(picture: ImageBitmap): Promise<ImageBitmap[]>;
  /** Sends one strip to the GPU (one frame). */
  upload(renderer: THREE.WebGLRenderer, strip: ImageBitmap): THREE.Texture;
  /**
   * Compiles the compose pass ahead of its first use (where the browser
   * compiles in parallel, off the frame): null once its program linked,
   * else why. Again after a lost context.
   */
  prepare(renderer: THREE.WebGLRenderer): Promise<string | null>;
  /**
   * One pass per strip, each into its band of one map: the fixed map and
   * the live cover, blended.
   */
  compose(
    renderer: THREE.WebGLRenderer,
    fixed: THREE.Texture,
    live: readonly THREE.Texture[],
  ): ComposedClouds;
  /** Frees what the builder keeps (the compose pass). */
  dispose(): void;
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
uniform vec2 uTexel;
// The band's bottom and height in the whole map, 0-1 from the south.
uniform vec2 uBand;
varying vec2 vUv;
${LIVE_CLOUDS_GLSL}
void main() {
  // vUv spans the band; v is the height in the whole map.
  float v = uBand.x + vUv.y * uBand.y;
  // Rows from the south, as the cloud map's; the strip's from the north.
  vec2 uv = vec2(vUv.x, 1.0 - vUv.y);
  float grey = texture2D(tLive, uv).r;
  // The brightest of the pixel and its four neighbours: the service's
  // white, and the filtered fringe next to it, counts as no data.
  float nearMax = max(
    max(grey, texture2D(tLive, uv + vec2(uTexel.x, 0.0)).r),
    max(
      max(texture2D(tLive, uv - vec2(uTexel.x, 0.0)).r, texture2D(tLive, uv + vec2(0.0, uTexel.y)).r),
      texture2D(tLive, uv - vec2(0.0, uTexel.y)).r
    )
  );
  float latDeg = (v - 0.5) * 180.0;
  gl_FragColor = vec4(liveComposedCover(texture2D(tFixed, vec2(vUv.x, v)).r, grey, nearMax, latDeg), 0.0, 0.0, 1.0);
}`;

/** Runs `step` with `target` bound and XR off, then puts both back. */
function withTarget<T>(
  renderer: THREE.WebGLRenderer,
  target: THREE.WebGLRenderTarget,
  step: () => T,
): T {
  const previous = renderer.getRenderTarget();
  const xr = renderer.xr.enabled;
  renderer.xr.enabled = false;
  try {
    renderer.setRenderTarget(target);
    return step();
  } finally {
    renderer.setRenderTarget(previous);
    renderer.xr.enabled = xr;
  }
}

const decodeOptions = {
  premultiplyAlpha: "none",
  colorSpaceConversion: "none",
} as const;

/**
 * The picture's strips, `LIVE_CLOUDS.strips` of whole rows, the north
 * first; the picture is freed either way, and the strips already cut when
 * one fails.
 */
async function sliceOffThread(picture: ImageBitmap): Promise<ImageBitmap[]> {
  const rows = picture.height / LIVE_CLOUDS.strips;
  try {
    const cut = await Promise.allSettled(
      Array.from({ length: LIVE_CLOUDS.strips }, (_, i) =>
        createImageBitmap(
          picture,
          0,
          i * rows,
          picture.width,
          rows,
          decodeOptions,
        ),
      ),
    );
    const strips = cut.flatMap((c) =>
      c.status === "fulfilled" ? [c.value] : [],
    );
    const failure = cut.find((c) => c.status === "rejected");
    if (failure) {
      for (const strip of strips) strip.close();
      throw failure.reason;
    }
    return strips;
  } finally {
    picture.close();
  }
}

/**
 * three's `compileAsync` (0.185.1), with the context watched: the compile,
 * then each material's program asked every 10 ms whether it is ready,
 * which stops, and rejects, once the context was lost since the compile
 * began, or when a program is gone. three's own poll reads
 * `properties.get(material).currentProgram.isReady()` unguarded: a lost
 * and restored context replaces that table, so it throws in a timer
 * (outside any catch), and while the context stays lost it never settles.
 */
function compileWatchingContext(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Object3D,
  camera: THREE.Camera,
): Promise<THREE.Object3D> {
  const materials = renderer.compile(scene, camera);
  const canvas: unknown = renderer.domElement;
  const events = canvas instanceof EventTarget ? canvas : null;
  let lost = false;
  const onLost = () => {
    lost = true;
  };
  events?.addEventListener("webglcontextlost", onLost);
  const run = new Promise<THREE.Object3D>((resolve, reject) => {
    const check = () => {
      if (lost) {
        reject(new Error("the WebGL context was lost"));
        return;
      }
      for (const material of materials) {
        const state = renderer.properties.get(material) as {
          currentProgram?: { isReady(): boolean };
        };
        const program = state.currentProgram;
        if (!program) {
          reject(new Error("the compose program is gone"));
          return;
        }
        if (program.isReady()) materials.delete(material);
      }
      if (materials.size === 0) resolve(scene);
      else setTimeout(check, 10);
    };
    check();
  });
  return run.finally(() => {
    events?.removeEventListener("webglcontextlost", onLost);
  });
}

/**
 * The real builder. Each strip goes up as an RGBA texture (an ImageBitmap
 * is never flipped by WebGL; the compose pass reads its rows from the
 * north). The compose pass (one material, one triangle) lives as long as
 * the builder: its program is compiled ahead, with shader errors checked
 * (`compileAndCheckPrograms`; three only logs a failed link, and only
 * while they are checked) and a render target bound (the program's key
 * depends on one), so no compose frame compiles; the wait for it stops at
 * a lost context (`compileWatchingContext`). Each compose renders into
 * a one-channel target of `composeWidth` (capped by the device) that wraps
 * in longitude, with mipmaps (the readers' filters sample its levels), as
 * the fixed full map does: one band per strip (viewport and scissor), the
 * mipmaps made after the last. What a step made is freed when it throws.
 */
function createGpuLiveCloudBuilder(composeWidth: number): LiveCloudBuilder {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      tFixed: { value: null },
      tLive: { value: null },
      // One texel of a strip, set per compose (full or saver size).
      uTexel: { value: new THREE.Vector2() },
      uBand: { value: new THREE.Vector2() },
    },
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
  /**
   * The compile of the pass and the check after it, settled either way:
   * until then the material's program is asked every 10 ms whether it is
   * ready, so the material is freed only after it (see `dispose`). A lost
   * context settles it.
   */
  let compiling: Promise<void> | null = null;
  return {
    slice: sliceOffThread,
    upload(renderer, strip) {
      const texture = new THREE.Texture(strip);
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
    async prepare(renderer) {
      const probe = new THREE.WebGLRenderTarget(1, 1, {
        format: THREE.RedFormat,
        depthBuffer: false,
        stencilBuffer: false,
      });
      try {
        // The compile itself runs before the call returns: the probe is
        // bound for it, and unbound before the wait.
        const watched: CheckedRenderer = {
          debug: renderer.debug,
          properties: renderer.properties,
          compileAsync: (s, c) => {
            const run = compileWatchingContext(renderer, s, c);
            compiling = run.then(
              () => undefined,
              () => undefined,
            );
            return run;
          },
        };
        const linked = withTarget(renderer, probe, () =>
          compileAndCheckPrograms(watched, scene, camera, {
            // Only this pass draws the material, and it keeps the fixed map.
            ownsFailure: true,
          }),
        );
        // Freed after the check too: it reads the material's program.
        compiling = Promise.all([compiling, linked]).then(() => undefined);
        return await linked;
      } finally {
        probe.dispose();
      }
    },
    compose(renderer, fixed, live) {
      const max = renderer.capabilities.maxTextureSize;
      const width = Math.min(composeWidth, max);
      const height = width / 2;
      // Mipmaps on from the start: the target's storage is made with its
      // levels when it is first bound (three counts them from this flag).
      const target = new THREE.WebGLRenderTarget(width, height, {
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
      const uniforms = material.uniforms as {
        tFixed: { value: THREE.Texture | null };
        tLive: { value: THREE.Texture | null };
        uTexel: { value: THREE.Vector2 };
        uBand: { value: THREE.Vector2 };
      };
      uniforms.tFixed.value = fixed;
      target.scissorTest = true;
      const count = live.length;
      try {
        live.forEach((strip, i) => {
          const image = strip.image as { width: number; height: number };
          const y = height - ((i + 1) * height) / count;
          target.viewport.set(0, y, width, height / count);
          target.scissor.set(0, y, width, height / count);
          uniforms.tLive.value = strip;
          uniforms.uTexel.value.set(1 / image.width, 1 / image.height);
          uniforms.uBand.value.set(1 - (i + 1) / count, 1 / count);
          withTarget(renderer, target, () => {
            // The render makes the mipmaps when this is set: once, last.
            target.texture.generateMipmaps = i === count - 1;
            renderer.render(scene, camera);
          });
        });
      } catch (e) {
        target.dispose();
        throw e;
      } finally {
        uniforms.tFixed.value = null;
        uniforms.tLive.value = null;
      }
      return { texture: target.texture, dispose: () => target.dispose() };
    },
    dispose() {
      const free = () => {
        geometry.dispose();
        material.dispose();
      };
      // Freed under the running poll, the material's program would be
      // gone; freed after it, with a lost context too (that ends the poll).
      if (compiling) void compiling.then(free);
      else free();
    },
  };
}

type LiveCloudsStatus =
  /** Waiting for the picture. */
  | "fetching"
  /** Decoded and cut, held; waits for the fixed map, then goes up. */
  | "decoded"
  /** Going to the GPU, a strip a frame. */
  | "uploading"
  /** All on the GPU; composed once the compose program has linked. */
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
  /**
   * The browser was told to save data: the page's source asks for the
   * half-size picture (`LIVE_CLOUDS.saverWidth`).
   */
  readonly saveData?: boolean;
  /**
   * The composed map's width (default `LIVE_CLOUDS.composeWidth`; capped
   * by the device's largest texture).
   */
  readonly composeWidth?: number;
  /** The page clock (ms), for `swapAtMs`. */
  readonly now?: () => number;
}

export interface LiveClouds {
  /** The map the readers sample: the composed one once in, else `fixed`. */
  texture(fixed: THREE.Texture): THREE.Texture;
  /**
   * Per frame, with the fixed map now and whether it is in: uploads a
   * strip (the first starts the compile), composes on a frame after the
   * last once the program linked, composes again when the fixed map
   * changes. Never throws.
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
  const builder =
    options.builder ??
    createGpuLiveCloudBuilder(options.composeWidth ?? LIVE_CLOUDS.composeWidth);
  const now = options.now ?? (() => performance.now());
  let disposed = false;
  let failed = false;
  let lost = false;
  let strips: ImageBitmap[] | null = null;
  let live: THREE.Texture[] = [];
  let composed: ComposedClouds | null = null;
  let composedFrom: THREE.Texture | null = null;
  let swapAtMs: number | null = null;
  let error: string | null = null;
  let canvas: EventTarget | null = null;
  /** The compose program: not asked for, compiling, or linked. */
  let compiled: "no" | "compiling" | "yes" = "no";
  /** Counts lost contexts: a compile from before one is not trusted. */
  let contexts = 0;

  const pictureWidth =
    options.saveData === true ? LIVE_CLOUDS.saverWidth : LIVE_CLOUDS.width;
  const closeAll = (held: readonly ImageBitmap[]) => {
    for (const strip of held) strip.close();
  };
  void (options.fetchPicture ?? (() => pageLivePicture(pictureWidth)))()
    .then((p) => {
      if (!p || disposed) {
        p?.close();
        return null;
      }
      return builder.slice(p);
    })
    .then(
      (cut) => {
        if (disposed) {
          if (cut) closeAll(cut);
          return;
        }
        strips = cut;
        if (!cut) failed = true;
      },
      (e: unknown) => {
        failed = true;
        error = why(e);
      },
    );

  const dropGpu = () => {
    for (const texture of live) texture.dispose();
    live = [];
    composed?.dispose();
    composed = null;
    composedFrom = null;
  };
  const fail = (e: unknown) => {
    dropGpu();
    // The fixed map stays for the session: the strips are not needed again.
    if (strips) closeAll(strips);
    strips = null;
    failed = true;
    error = why(e);
    // eslint-disable-next-line no-console -- the one trace of a GPU failure
    console.warn(`live clouds: keeping the fixed cloud map (${error})`);
  };
  const onLost = () => {
    lost = true;
    dropGpu();
    compiled = "no";
    contexts += 1;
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
    if (strips && live.length === strips.length) return "uploaded";
    if (live.length > 0) return "uploading";
    return strips ? "decoded" : "fetching";
  };

  /** Starts the compile; its end counts only in the same context. */
  const compile = (renderer: THREE.WebGLRenderer) => {
    compiled = "compiling";
    const context = contexts;
    const current = () => !disposed && !failed && context === contexts;
    builder.prepare(renderer).then(
      (failure) => {
        if (!current()) return;
        if (failure === null) compiled = "yes";
        else fail(new Error(failure));
      },
      (e: unknown) => {
        if (current()) fail(e);
      },
    );
  };

  /**
   * One strip's upload a frame (the compile with the first); a compose,
   * per fixed map, on a frame after the last once the program linked.
   */
  const gpuStep = (
    renderer: THREE.WebGLRenderer,
    fixed: THREE.Texture,
    held: readonly ImageBitmap[],
  ) => {
    const next = held[live.length];
    if (next) {
      live.push(builder.upload(renderer, next));
      if (live.length === 1) compile(renderer);
      return;
    }
    if (compiled !== "yes" || composedFrom === fixed) return;
    composed?.dispose();
    composed = null;
    composed = builder.compose(renderer, fixed, live);
    composedFrom = fixed;
    swapAtMs ??= now();
  };

  return {
    texture: (fixed) => (composed ? composed.texture : fixed),
    update(renderer, fixed, fixedReady) {
      if (disposed || failed) return;
      listen(renderer);
      if (lost || !strips || !fixedReady) return;
      try {
        gpuStep(renderer, fixed, strips);
      } catch (e) {
        fail(e);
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
      builder.dispose();
      if (strips) closeAll(strips);
      strips = null;
    },
  };
}
