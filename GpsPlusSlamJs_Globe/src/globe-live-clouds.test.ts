/**
 * Why this test matters: the live clouds replace the cloud map every cloud
 * reader samples, from a picture fetched from a public service at run
 * time, so each step is a promise to the viewer:
 * - the request asks the service for the whole Earth in the axis order
 *   WMS 1.3.0 gives EPSG:4326 (latitude first), or the picture comes back
 *   turned;
 * - the brightness ramp reads dark (warm, clear) ground as no cloud and
 *   bright (cold) cloud tops as full cover, with a smooth step between;
 * - the polar blend hands over to the fixed map before the service's
 *   white no-data caps begin (they would read as full overcast);
 * - a failed, refused or slow fetch keeps the fixed map, with ONE console
 *   warning and no exception into the page;
 * - the swap is staged (upload on one frame, compose on a later one) and
 *   waits for the fixed map, every reader sees the composed map at once,
 *   a new fixed map (the full one after the preview) is composed again,
 *   and a lost WebGL context falls back to the fixed map until restored.
 * The GPU work is a seam (`LiveCloudBuilder`); the real one is checked
 * here on a fake renderer (the shader reads the picture's rows turned, its
 * work is freed on failure) and on the branch preview (screenshots, frame
 * times).
 */
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

import {
  LIVE_CLOUDS,
  LIVE_CLOUDS_GLSL,
  createLiveClouds,
  fetchLiveClouds,
  liveCloudCover,
  liveCloudsUrl,
  livePolarWeight,
  type LiveCloudBuilder,
} from "./globe-live-clouds.js";
import { globeSource } from "./globe-sources.js";

const picture = () =>
  ({ width: 2048, height: 1024, close: vi.fn() }) as unknown as ImageBitmap;

describe("liveCloudsUrl", () => {
  // Why: one wrong parameter (CRS:84's lon,lat order under EPSG:4326, a
  // PNG, a smaller size) gives a turned, heavier or blurrier picture with
  // no error at all.
  it("asks the registry's service for the whole Earth, latitude first, as a 2048 x 1024 JPEG", () => {
    const url = new URL(liveCloudsUrl());
    expect(`${url.origin}${url.pathname}`).toBe(
      globeSource("live-clouds").path,
    );
    const q = url.searchParams;
    expect(Object.fromEntries(q)).toEqual({
      service: "WMS",
      version: "1.3.0",
      request: "GetMap",
      layers: "global_longwave_imagery_mosaic",
      styles: "",
      crs: "EPSG:4326",
      bbox: "-90,-180,90,180",
      width: "2048",
      height: "1024",
      format: "image/jpeg",
    });
  });
});

describe("liveCloudCover", () => {
  // Why: the ramp is the whole translation from a thermal picture to cloud
  // cover; clear sea (grey about 70) must stay clear, cold storm tops
  // (about 190) must be full cover, and the step between must be smooth.
  it("is 0 below the ramp, 1 above it, and rises smoothly inside", () => {
    const { rampLow, rampHigh } = LIVE_CLOUDS;
    expect(liveCloudCover(0)).toBe(0);
    expect(liveCloudCover(71)).toBe(0);
    expect(liveCloudCover(rampLow)).toBe(0);
    expect(liveCloudCover(rampHigh)).toBe(1);
    expect(liveCloudCover(190)).toBe(1);
    expect(liveCloudCover(255)).toBe(1);
    const mid = (rampLow + rampHigh) / 2;
    expect(liveCloudCover(mid)).toBeCloseTo(0.5, 9);
    let last = 0;
    for (let g = rampLow; g <= rampHigh; g += 1) {
      const c = liveCloudCover(g);
      expect(c).toBeGreaterThanOrEqual(last);
      last = c;
    }
  });
});

describe("livePolarWeight", () => {
  // Why: the service's picture ends at about 72.7 degrees (71.5 at its
  // lowest) and is pure white beyond; the live share must be whole well
  // inside, and gone before the lowest edge, so no white cap shows.
  it("is 1 at 60 degrees, 0 at 72 and 80, and blends between, in both hemispheres", () => {
    for (const s of [1, -1]) {
      expect(livePolarWeight(s * 0)).toBe(1);
      expect(livePolarWeight(s * 60)).toBe(1);
      expect(livePolarWeight(s * 72)).toBe(0);
      expect(livePolarWeight(s * 80)).toBe(0);
      expect(livePolarWeight(s * 90)).toBe(0);
      const mid = (LIVE_CLOUDS.fullLatDeg + LIVE_CLOUDS.noneLatDeg) / 2;
      expect(livePolarWeight(s * mid)).toBeCloseTo(0.5, 9);
    }
    expect(LIVE_CLOUDS.noneLatDeg).toBeLessThan(71.46);
  });

  // Why: the shader runs the GLSL twin; it must use the same numbers as
  // the tested TypeScript.
  it("has a GLSL twin built from the same numbers", () => {
    const n = (v: number) => (v / 255).toFixed(6);
    expect(LIVE_CLOUDS_GLSL).toContain(n(LIVE_CLOUDS.rampLow));
    expect(LIVE_CLOUDS_GLSL).toContain(n(LIVE_CLOUDS.rampHigh));
    expect(LIVE_CLOUDS_GLSL).toContain(LIVE_CLOUDS.fullLatDeg.toFixed(6));
    expect(LIVE_CLOUDS_GLSL).toContain(LIVE_CLOUDS.noneLatDeg.toFixed(6));
  });
});

describe("fetchLiveClouds", () => {
  // Why: the service is someone else's; when it fails the globe keeps
  // the fixed clouds and says so once, never throws into the page.
  it("resolves null with one warning on a network error, a refusal and a failed decode", async () => {
    const cases: [string, typeof fetch, (b: Blob) => Promise<ImageBitmap>][] = [
      [
        "network",
        () => Promise.reject(new TypeError("Failed to fetch")),
        () => Promise.resolve(picture()),
      ],
      [
        "refusal",
        () => Promise.resolve(new Response("busy", { status: 503 })),
        () => Promise.resolve(picture()),
      ],
      [
        "decode",
        () => Promise.resolve(new Response(new Blob(["x"]))),
        () => Promise.reject(new Error("bad image")),
      ],
    ];
    for (const [name, fetchFn, decode] of cases) {
      const warn = vi.fn();
      const result = await fetchLiveClouds({ fetch: fetchFn, decode, warn });
      expect(result, name).toBeNull();
      expect(warn, name).toHaveBeenCalledTimes(1);
    }
  });

  // Why: a slow service must not hold anything: past the timeout the
  // request is aborted and the fixed clouds stay.
  it("aborts a slow fetch after the timeout", async () => {
    const warn = vi.fn();
    let aborted = false;
    const slow: typeof fetch = (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          aborted = true;
          reject(new DOMException("aborted", "AbortError"));
        });
      });
    const result = await fetchLiveClouds({
      fetch: slow,
      decode: () => Promise.resolve(picture()),
      warn,
      timeoutMs: 5,
    });
    expect(result).toBeNull();
    expect(aborted).toBe(true);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  // Why: the picture is fetched once and decoded off the main thread,
  // with no warning on the happy path.
  it("fetches the URL once and decodes the body without warning", async () => {
    const fetchFn = vi.fn(() =>
      Promise.resolve(new Response(new Blob(["jpeg"]))),
    );
    const decoded = picture();
    const decode = vi.fn(() => Promise.resolve(decoded));
    const warn = vi.fn();
    const result = await fetchLiveClouds({
      fetch: fetchFn as unknown as typeof fetch,
      decode,
      warn,
    });
    expect(result).toBe(decoded);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect((fetchFn.mock.calls[0] as unknown[])[0]).toBe(liveCloudsUrl());
    expect(decode).toHaveBeenCalledTimes(1);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe("fetchLiveClouds, the guards", () => {
  // Why: browsers that ignore the createImageBitmap options would hand
  // back the picture unturned; with no orientation asked for, every
  // browser decodes the same rows and the compose pass turns them.
  it("decodes with the grey levels kept and no orientation asked for", async () => {
    const decoded = picture();
    const create = vi.fn(() => Promise.resolve(decoded));
    vi.stubGlobal("createImageBitmap", create);
    try {
      const result = await fetchLiveClouds({
        fetch: () => Promise.resolve(new Response(new Blob(["jpeg"]))),
        warn: vi.fn(),
      });
      expect(result).toBe(decoded);
      const options = (create.mock.calls[0] as unknown[])[1];
      expect(options).toEqual({
        premultiplyAlpha: "none",
        colorSpaceConversion: "none",
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  // Why: the file comes from someone else's server: a body over the byte
  // budget (declared or real) is not decoded, and a picture of the wrong
  // size is freed, not composed (it would land the clouds in the wrong
  // places).
  it("keeps the fixed map, with one warning, past the byte budget or at the wrong size", async () => {
    const big = LIVE_CLOUDS.maxBytes + 1;
    const wrong = { width: 1024, height: 512, close: vi.fn() };
    const cases: [string, typeof fetch, () => Promise<ImageBitmap>, number][] =
      [
        [
          "declared",
          () =>
            Promise.resolve(
              new Response(new Blob(["x"]), {
                headers: { "content-length": String(big) },
              }),
            ),
          () => Promise.resolve(picture()),
          0,
        ],
        [
          "real",
          () => Promise.resolve(new Response(new Blob([new Uint8Array(big)]))),
          () => Promise.resolve(picture()),
          0,
        ],
        [
          "size",
          () => Promise.resolve(new Response(new Blob(["x"]))),
          () => Promise.resolve(wrong as unknown as ImageBitmap),
          1,
        ],
      ];
    for (const [name, fetchFn, decode, decodes] of cases) {
      const warn = vi.fn();
      const decodeSpy = vi.fn(decode);
      const result = await fetchLiveClouds({
        fetch: fetchFn,
        decode: decodeSpy,
        warn,
      });
      expect(result, name).toBeNull();
      expect(warn, name).toHaveBeenCalledTimes(1);
      expect(decodeSpy, name).toHaveBeenCalledTimes(decodes);
    }
    expect(wrong.close).toHaveBeenCalledTimes(1);
  });

  // Why: OsmDemo makes the globe again after an AR session; the page asks
  // the service once and decodes the kept file for the new globe (the old
  // globe closed its picture).
  it("asks the service once per page, however often the globe is made", async () => {
    vi.resetModules();
    const fetchFn = vi.fn(() =>
      Promise.resolve(new Response(new Blob(["jpeg"]))),
    );
    const create = vi.fn(() => Promise.resolve(picture()));
    vi.stubGlobal("fetch", fetchFn);
    vi.stubGlobal("createImageBitmap", create);
    try {
      const fresh = await import("./globe-live-clouds.js");
      const builder = recordingBuilder();
      const first = fresh.createLiveClouds({ builder });
      await vi.waitFor(() => {
        expect(first.state().status).toBe("decoded");
      });
      first.dispose();
      const second = fresh.createLiveClouds({ builder });
      await vi.waitFor(() => {
        expect(second.state().status).toBe("decoded");
      });
      second.dispose();
      expect(fetchFn).toHaveBeenCalledTimes(1);
      expect(create).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

/** A builder that records its calls and returns plain textures. */
function recordingBuilder(): LiveCloudBuilder & {
  log: string[];
  composed: THREE.Texture[];
} {
  const log: string[] = [];
  const composed: THREE.Texture[] = [];
  return {
    log,
    composed,
    upload() {
      log.push("upload");
      return new THREE.Texture();
    },
    compose(_renderer, fixed) {
      log.push(`compose ${fixed.name}`);
      const texture = new THREE.Texture();
      composed.push(texture);
      return {
        texture,
        dispose: () => {
          log.push("dispose composed");
        },
      };
    },
  };
}

const renderer = (canvas?: EventTarget) =>
  ({ domElement: canvas }) as unknown as THREE.WebGLRenderer;

/** A fetch the test resolves when it says. */
function deferredPicture() {
  let resolve: (p: ImageBitmap | null) => void = () => {};
  const promise = new Promise<ImageBitmap | null>((r) => {
    resolve = r;
  });
  return { fetchPicture: vi.fn(() => promise), resolve };
}

const named = (name: string) => {
  const t = new THREE.Texture();
  t.name = name;
  return t;
};

describe("createLiveClouds", () => {
  // Why: the swap must cost no long frame: the upload and the compose run
  // on different frames, never before the fixed map is in (the poles come
  // from it), and every reader gets the composed map from the same call.
  it("fetches once, uploads on one frame, composes on the next, and swaps", async () => {
    const builder = recordingBuilder();
    const fetched = deferredPicture();
    const live = createLiveClouds({
      fetchPicture: fetched.fetchPicture,
      builder,
      now: () => 1234,
    });
    const fixed = named("preview");
    const r = renderer();
    live.update(r, fixed, true);
    expect(live.texture(fixed)).toBe(fixed);
    expect(live.state().status).toBe("fetching");
    fetched.resolve(picture());
    await Promise.resolve();
    await Promise.resolve();
    // The fixed map is not in yet: nothing is uploaded.
    live.update(r, fixed, false);
    expect(builder.log).toEqual([]);
    live.update(r, fixed, true);
    expect(builder.log).toEqual(["upload"]);
    expect(live.texture(fixed)).toBe(fixed);
    live.update(r, fixed, true);
    expect(builder.log).toEqual(["upload", "compose preview"]);
    expect(live.texture(fixed)).toBe(builder.composed[0]);
    expect(live.state()).toMatchObject({ status: "in", swapAtMs: 1234 });
    // Nothing more while the fixed map stays the same.
    live.update(r, fixed, true);
    expect(builder.log).toHaveLength(2);
    // The full map replaces the preview: composed again, the old freed.
    const full = named("full");
    live.update(r, full, true);
    expect(builder.log).toEqual([
      "upload",
      "compose preview",
      "dispose composed",
      "compose full",
    ]);
    expect(live.texture(full)).toBe(builder.composed[1]);
    expect(fetched.fetchPicture).toHaveBeenCalledTimes(1);
    live.dispose();
  });

  // Why: a failed fetch keeps the fixed map for the whole session, and
  // never asks again (once per page load, no polling).
  it("keeps the fixed map when the fetch gives nothing", async () => {
    const builder = recordingBuilder();
    const fetched = deferredPicture();
    const live = createLiveClouds({
      fetchPicture: fetched.fetchPicture,
      builder,
    });
    fetched.resolve(null);
    await Promise.resolve();
    await Promise.resolve();
    const fixed = named("preview");
    for (let i = 0; i < 3; i++) live.update(renderer(), fixed, true);
    expect(live.texture(fixed)).toBe(fixed);
    expect(live.state().status).toBe("failed");
    expect(builder.log).toEqual([]);
    expect(fetched.fetchPicture).toHaveBeenCalledTimes(1);
    live.dispose();
  });

  // Why: the per-frame step runs inside the render loop: a GPU step that
  // throws must end in the fixed map with one warning, not a dead page.
  it("falls back to the fixed map, with one warning, when the GPU step throws", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const builder = recordingBuilder();
    builder.compose = () => {
      throw new Error("no framebuffer");
    };
    const live = createLiveClouds({
      fetchPicture: () => Promise.resolve(picture()),
      builder,
    });
    await Promise.resolve();
    await Promise.resolve();
    const fixed = named("preview");
    for (let i = 0; i < 4; i++) live.update(renderer(), fixed, true);
    expect(live.texture(fixed)).toBe(fixed);
    expect(live.state()).toMatchObject({
      status: "failed",
      error: "no framebuffer",
    });
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
    live.dispose();
  });

  // Why: a lost WebGL context loses the composed map: the fixed map shows
  // until the context is back, then the kept picture is composed again
  // (no second fetch).
  it("shows the fixed map while the context is lost and composes again after", async () => {
    const builder = recordingBuilder();
    const kept = picture();
    const fetchPicture = vi.fn(() => Promise.resolve(kept));
    const live = createLiveClouds({ fetchPicture, builder });
    await Promise.resolve();
    await Promise.resolve();
    const canvas = new EventTarget();
    const r = renderer(canvas);
    const fixed = named("preview");
    live.update(r, fixed, true);
    live.update(r, fixed, true);
    expect(live.state().status).toBe("in");
    canvas.dispatchEvent(new Event("webglcontextlost"));
    expect(live.texture(fixed)).toBe(fixed);
    expect(live.state().status).toBe("lost");
    live.update(r, fixed, true);
    expect(builder.log).toEqual([
      "upload",
      "compose preview",
      "dispose composed",
    ]);
    canvas.dispatchEvent(new Event("webglcontextrestored"));
    live.update(r, fixed, true);
    live.update(r, fixed, true);
    expect(live.state().status).toBe("in");
    expect(live.texture(fixed)).toBe(builder.composed[1]);
    expect(fetchPicture).toHaveBeenCalledTimes(1);
    live.dispose();
    expect(kept.close).toHaveBeenCalledTimes(1);
  });

  // Why: a source that rejects (not the default one, which resolves null)
  // still ends in the fixed map, and says why.
  it("records the reason when the picture source rejects", async () => {
    const live = createLiveClouds({
      fetchPicture: () => Promise.reject(new Error("source broke")),
      builder: recordingBuilder(),
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(live.state()).toMatchObject({
      status: "failed",
      error: "source broke",
    });
    live.dispose();
  });

  // Why: a picture that arrives after the globe is gone is freed, not
  // kept.
  it("frees a picture that arrives after dispose", async () => {
    const fetched = deferredPicture();
    const live = createLiveClouds({
      fetchPicture: fetched.fetchPicture,
      builder: recordingBuilder(),
    });
    live.dispose();
    const late = picture();
    fetched.resolve(late);
    await Promise.resolve();
    await Promise.resolve();
    expect(late.close).toHaveBeenCalledTimes(1);
  });
});

/**
 * A renderer with what the real builder touches; `render` keeps the scene
 * and `runnable` says how the compose program linked.
 */
function gpuRenderer(runnable: boolean | undefined) {
  const scenes: THREE.Scene[] = [];
  const r = {
    capabilities: { maxTextureSize: 16384 },
    xr: { enabled: true },
    getRenderTarget: () => null,
    setRenderTarget: vi.fn(),
    initTexture: vi.fn(),
    render: vi.fn((scene: THREE.Scene) => scenes.push(scene)),
    properties: {
      get: () =>
        runnable === undefined
          ? {}
          : { currentProgram: { diagnostics: { runnable } } },
    },
  };
  return { renderer: r as unknown as THREE.WebGLRenderer, raw: r, scenes };
}

const settle = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

describe("the GPU builder", () => {
  // Why: the picture's rows run from the north and WebGL does not flip an
  // ImageBitmap; the cloud map's rows run from the south, so the compose
  // pass reads the picture turned (else Europe gets the Southern Ocean's
  // clouds). The renderer's state is put back after the pass.
  it("composes with the picture's rows turned and puts the renderer back", async () => {
    const live = createLiveClouds({
      fetchPicture: () => Promise.resolve(picture()),
    });
    await settle();
    const { renderer: r, raw, scenes } = gpuRenderer(true);
    const fixed = named("preview");
    live.update(r, fixed, true);
    live.update(r, fixed, true);
    expect(live.state().status).toBe("in");
    const mesh = scenes[0]?.children[0] as THREE.Mesh;
    const material = mesh.material as THREE.ShaderMaterial;
    expect(material.fragmentShader).toContain(
      "texture2D(tLive, vec2(vUv.x, 1.0 - vUv.y))",
    );
    expect(raw.setRenderTarget).toHaveBeenLastCalledWith(null);
    expect(raw.xr.enabled).toBe(true);
    live.dispose();
  });

  // Why: three.js only logs a program that failed to link; the pass must
  // count as failed (the fixed map stays) and free what it made, and so
  // must an upload or a compose that throws.
  it("frees its work and keeps the fixed map when a step fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const targetDispose = vi.spyOn(
      THREE.WebGLRenderTarget.prototype,
      "dispose",
    );
    const textureDispose = vi.spyOn(THREE.Texture.prototype, "dispose");
    try {
      const fixed = named("preview");
      // A compose program that did not link.
      const unlinked = createLiveClouds({
        fetchPicture: () => Promise.resolve(picture()),
      });
      await settle();
      const a = gpuRenderer(false);
      unlinked.update(a.renderer, fixed, true);
      unlinked.update(a.renderer, fixed, true);
      expect(unlinked.state()).toMatchObject({
        status: "failed",
        error: "the compose program did not link",
      });
      expect(unlinked.texture(fixed)).toBe(fixed);
      expect(targetDispose).toHaveBeenCalledTimes(1);
      unlinked.dispose();
      // A compose that throws.
      targetDispose.mockClear();
      const thrown = createLiveClouds({
        fetchPicture: () => Promise.resolve(picture()),
      });
      await settle();
      const b = gpuRenderer(undefined);
      b.raw.render.mockImplementation(() => {
        throw new Error("no framebuffer");
      });
      thrown.update(b.renderer, fixed, true);
      thrown.update(b.renderer, fixed, true);
      expect(thrown.state().status).toBe("failed");
      expect(targetDispose).toHaveBeenCalledTimes(1);
      thrown.dispose();
      // An upload that throws.
      textureDispose.mockClear();
      const upload = createLiveClouds({
        fetchPicture: () => Promise.resolve(picture()),
      });
      await settle();
      const c = gpuRenderer(undefined);
      c.raw.initTexture.mockImplementation(() => {
        throw new Error("out of memory");
      });
      upload.update(c.renderer, fixed, true);
      expect(upload.state()).toMatchObject({
        status: "failed",
        error: "out of memory",
      });
      expect(textureDispose).toHaveBeenCalledTimes(1);
      upload.dispose();
      expect(warn).toHaveBeenCalledTimes(3);
    } finally {
      warn.mockRestore();
      targetDispose.mockRestore();
      textureDispose.mockRestore();
    }
  });
});
