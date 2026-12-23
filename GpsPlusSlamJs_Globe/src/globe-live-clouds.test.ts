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
 * here on a fake renderer (compiled ahead and kept, the shader's lines,
 * its work freed on failure). Its frame cost was measured in a browser:
 * see the sidecar.
 */
import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  LIVE_CLOUDS,
  LIVE_CLOUDS_GLSL,
  createLiveClouds,
  fetchLiveClouds,
  liveCloudCover,
  liveCloudsUrl,
  liveComposedCover,
  livePolarWeight,
  type LiveCloudBuilder,
} from "./globe-live-clouds.js";
import { globeSource } from "./globe-sources.js";

/** The address a fetch was given. */
const urlOf = (input: RequestInfo | URL) =>
  input instanceof Request ? input.url : input.toString();

const picture = (width: number = LIVE_CLOUDS.width) =>
  ({ width, height: width / 2, close: vi.fn() }) as unknown as ImageBitmap;

describe("liveCloudsUrl", () => {
  // Why: one wrong parameter (CRS:84's lon,lat order under EPSG:4326, a
  // PNG, a smaller size) gives a turned, heavier or blurrier picture with
  // no error at all. The full picture is about 10 km a pixel (the service
  // refuses 8192 wide); data saver asks for the half, about 20 km.
  it("asks the registry's service for the whole Earth, latitude first, as a 4096 x 2048 JPEG, or 2048 x 1024 to save data", () => {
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
      width: "4096",
      height: "2048",
      format: "image/jpeg",
    });
    const saver = new URL(liveCloudsUrl(LIVE_CLOUDS.saverWidth)).searchParams;
    expect([saver.get("width"), saver.get("height")]).toEqual(["2048", "1024"]);
    expect(saver.get("bbox")).toBe("-90,-180,90,180");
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

  // Why: the shader runs the GLSL twins, not the tested TypeScript; a
  // swapped edge, a dropped "1.0 -", a swapped mix or a wrong threshold
  // would pass a test that only looks for the numbers, so every line is
  // pinned.
  it("has GLSL twins, line for line, built from the same numbers", () => {
    const n = (v: number) => v.toFixed(6);
    const { rampLow, rampHigh, fullLatDeg, noneLatDeg, noDataGrey } =
      LIVE_CLOUDS;
    expect(
      LIVE_CLOUDS_GLSL.trim()
        .split("\n")
        .map((line) => line.trim()),
    ).toEqual([
      "float liveCloudCover(float grey) {",
      `return smoothstep(${n(rampLow / 255)}, ${n(rampHigh / 255)}, grey);`,
      "}",
      "float livePolarWeight(float latDeg) {",
      `return 1.0 - smoothstep(${n(fullLatDeg)}, ${n(noneLatDeg)}, abs(latDeg));`,
      "}",
      "float liveComposedCover(float fixedCover, float grey, float nearMax, float latDeg) {",
      `float weight = nearMax < ${n(noDataGrey / 255)} ? livePolarWeight(latDeg) : 0.0;`,
      "return mix(fixedCover, liveCloudCover(grey), weight);",
      "}",
    ]);
  });
});

describe("liveComposedCover", () => {
  // Why: this is what every cloud reader sees with the live clouds: the
  // live cover where the picture has data (not the fixed map's), the fixed
  // map's beyond the polar blend, and the two blended between.
  it("takes the live cover inside, the fixed map's beyond the blend, and mixes between", () => {
    expect(liveComposedCover(0.9, 71, 71, 0)).toBe(0);
    expect(liveComposedCover(0.1, 200, 200, 0)).toBe(1);
    expect(liveComposedCover(0.1, 200, 200, -45)).toBe(1);
    expect(liveComposedCover(0.3, 200, 200, 80)).toBeCloseTo(0.3, 12);
    expect(liveComposedCover(0.3, 200, 200, -80)).toBeCloseTo(0.3, 12);
    const mid = (LIVE_CLOUDS.fullLatDeg + LIVE_CLOUDS.noneLatDeg) / 2;
    expect(liveComposedCover(0.2, 200, 200, mid)).toBeCloseTo(0.6, 9);
    expect(liveComposedCover(0.2, 200, 200, -mid)).toBeCloseTo(0.6, 9);
  });

  // Why: the service paints what it has no data for pure white: a column
  // at the antimeridian in every picture, the polar caps, and an edge that
  // came down to 68-70 degrees in December pictures. White read as cloud
  // would draw an overcast line down the Pacific; there the fixed map
  // shows. The brightest real cloud top in seven hourly pictures was 239
  // (227-230 within 60 degrees); 240-249 only next to the white, so the
  // threshold and its one-pixel neighbourhood (`nearMax`) catch the white
  // and its fringe and no real cloud.
  it("shows the fixed map where the picture, or a pixel next to it, is the service's white", () => {
    expect(LIVE_CLOUDS.noDataGrey).toBe(240);
    expect(liveComposedCover(0.3, 255, 255, 0)).toBeCloseTo(0.3, 12);
    expect(liveComposedCover(0.3, 71, 255, 0)).toBeCloseTo(0.3, 12);
    expect(liveComposedCover(0.3, 240, 240, 10)).toBeCloseTo(0.3, 12);
    expect(liveComposedCover(0.3, 239, 239, 10)).toBe(1);
    expect(liveComposedCover(0.3, 71, 239, 10)).toBe(0);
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

  // Why: the map demo's address holds the place and the camera, and the
  // privacy page says the satellite service receives no position; with
  // the browser's default policy (or a page that sets a looser one) the
  // Referer would carry that address to the service.
  it("sends no referrer", async () => {
    const fetchFn = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) =>
      Promise.resolve(new Response(new Blob(["jpeg"]))),
    );
    await fetchLiveClouds({
      fetch: fetchFn,
      decode: () => Promise.resolve(picture()),
      warn: vi.fn(),
    });
    expect(fetchFn.mock.calls[0]?.[1]?.referrerPolicy).toBe("no-referrer");
  });

  // Why: the body is read as it streams and put back together; the
  // decoder is handed the file with the type the service declared (an
  // untyped blob leaves the decoder to sniff the bytes), whether or not
  // the body streams.
  it("hands the decoder the file with its declared type", async () => {
    const types: string[] = [];
    const decode = (blob: Blob) => {
      types.push(blob.type);
      return Promise.resolve(picture());
    };
    const headers = { "content-type": "image/jpeg" };
    for (const body of [new Blob(["jpeg"]), null]) {
      await fetchLiveClouds({
        fetch: () => Promise.resolve(new Response(body, { headers })),
        decode,
        warn: vi.fn(),
      });
    }
    await fetchLiveClouds({
      fetch: () => Promise.resolve(new Response(new Blob(["jpeg"]))),
      decode,
      warn: vi.fn(),
    });
    expect(types).toEqual(["image/jpeg", "image/jpeg", ""]);
  });
});

describe("fetchLiveClouds, at a width", () => {
  // Why: the saver picture is half as wide; asked for at that width it is
  // the right size, and the full picture's size check must not refuse it
  // (or data saver would always keep the fixed map).
  it("asks for the width given and takes only a picture of that size", async () => {
    const urls: string[] = [];
    const fetchFn = (input: RequestInfo | URL) => {
      urls.push(urlOf(input));
      return Promise.resolve(new Response(new Blob(["jpeg"])));
    };
    const half = LIVE_CLOUDS.saverWidth;
    const taken = await fetchLiveClouds({
      width: half,
      fetch: fetchFn,
      decode: () => Promise.resolve(picture(half)),
      warn: vi.fn(),
    });
    expect(taken?.width).toBe(half);
    expect(urls).toEqual([liveCloudsUrl(half)]);
    const warn = vi.fn();
    const refused = await fetchLiveClouds({
      fetch: fetchFn,
      decode: () => Promise.resolve(picture(half)),
      warn,
    });
    expect(refused).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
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

  // Why: an answer that declares no length is checked while it streams:
  // past the budget the download stops at once and is aborted, so a
  // server sending without end never fills the page's memory (only the
  // 20 s timeout would stop it otherwise).
  it("stops an undeclared body as soon as it passes the byte budget", async () => {
    const chunk = 1_000_000;
    const total = 10;
    let pulled = 0;
    let signal: AbortSignal | null | undefined;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        if (pulled > total) controller.close();
        else controller.enqueue(new Uint8Array(chunk));
      },
    });
    const warn = vi.fn();
    const decode = vi.fn(() => Promise.resolve(picture()));
    const result = await fetchLiveClouds({
      fetch: (_input, init) => {
        signal = init?.signal;
        return Promise.resolve(new Response(body));
      },
      decode,
      warn,
    });
    expect(result).toBeNull();
    expect(decode).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(signal?.aborted).toBe(true);
    expect(pulled).toBeLessThanOrEqual(
      Math.ceil(LIVE_CLOUDS.maxBytes / chunk) + 1,
    );
  });

  // Why: an answer declared too large is not downloaded (the request is
  // aborted, not just ignored), and no fetch leaves its timeout timer
  // behind to fire into a finished page.
  it("aborts an over-budget download and leaves no timer behind", async () => {
    vi.useFakeTimers();
    try {
      let signal: AbortSignal | null | undefined;
      const over = await fetchLiveClouds({
        fetch: (_input, init) => {
          signal = init?.signal;
          return Promise.resolve(
            new Response(new Blob(["x"]), {
              headers: { "content-length": String(LIVE_CLOUDS.maxBytes + 1) },
            }),
          );
        },
        decode: () => Promise.resolve(picture()),
        warn: vi.fn(),
      });
      expect(over).toBeNull();
      expect(signal?.aborted).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
      const ok = await fetchLiveClouds({
        fetch: () => Promise.resolve(new Response(new Blob(["x"]))),
        decode: () => Promise.resolve(picture()),
        warn: vi.fn(),
      });
      expect(ok).not.toBeNull();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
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

  // Why: with data saver on the page asks for the half-size picture (about
  // a third of the bytes), and keeps it apart from the full one.
  it("asks for the half-size picture with data saver on", async () => {
    vi.resetModules();
    const fetchFn = vi.fn((input: RequestInfo | URL) => {
      void input;
      return Promise.resolve(new Response(new Blob(["jpeg"])));
    });
    const create = vi.fn(() =>
      Promise.resolve(picture(LIVE_CLOUDS.saverWidth)),
    );
    vi.stubGlobal("fetch", fetchFn);
    vi.stubGlobal("createImageBitmap", create);
    try {
      const fresh = await import("./globe-live-clouds.js");
      const live = fresh.createLiveClouds({
        builder: recordingBuilder(),
        saveData: true,
      });
      await vi.waitFor(() => {
        expect(live.state().status).toBe("decoded");
      });
      live.dispose();
      expect(fetchFn.mock.calls.map(([u]) => urlOf(u))).toEqual([
        liveCloudsUrl(LIVE_CLOUDS.saverWidth),
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

/**
 * A builder that records its calls and returns plain textures; its compile
 * ends when the test says (`compiled`), or at once.
 */
function recordingBuilder({
  deferCompile = false,
  strips = 1,
} = {}): LiveCloudBuilder & {
  log: string[];
  composed: THREE.Texture[];
  /** The strip textures each compose was given. */
  composedFrom: THREE.Texture[][];
  /** The strips `slice` made (with more than one). */
  cut: ImageBitmap[];
  compiled(failure: string | null): void;
} {
  const log: string[] = [];
  const cut: ImageBitmap[] = [];
  const composed: THREE.Texture[] = [];
  const composedFrom: THREE.Texture[][] = [];
  let finish: (failure: string | null) => void = () => {};
  return {
    log,
    composed,
    composedFrom,
    cut,
    compiled: (failure) => finish(failure),
    slice(p) {
      if (strips === 1) return Promise.resolve([p]);
      p.close();
      cut.push(...Array.from({ length: strips }, () => picture(p.width)));
      return Promise.resolve([...cut]);
    },
    upload() {
      log.push("upload");
      return new THREE.Texture();
    },
    prepare() {
      log.push("prepare");
      if (!deferCompile) return Promise.resolve(null);
      return new Promise<string | null>((resolve) => {
        finish = resolve;
      });
    },
    compose(_renderer, fixed, live) {
      log.push(`compose ${fixed.name}`);
      composedFrom.push([...live]);
      const texture = new THREE.Texture();
      composed.push(texture);
      return {
        texture,
        dispose: () => {
          log.push("dispose composed");
        },
      };
    },
    dispose() {
      log.push("dispose builder");
    },
  };
}

const renderer = (canvas?: EventTarget) =>
  ({
    domElement: canvas,
    getContext: () => ({ isContextLost: () => false }),
  }) as unknown as THREE.WebGLRenderer;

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
  // Why: the swap must cost no long frame: the picture goes up and the
  // compose program compiles (off the frame where the browser compiles in
  // parallel) on one frame, the compose runs only once the program linked,
  // never before the fixed map is in (the poles come from it), and every
  // reader gets the composed map from the same call. The program is kept:
  // the full map after the preview is composed with no second compile.
  it("uploads and compiles on one frame, composes once compiled, and swaps", async () => {
    const builder = recordingBuilder({ deferCompile: true });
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
    await settle();
    // The fixed map is not in yet: nothing is uploaded.
    live.update(r, fixed, false);
    expect(builder.log).toEqual([]);
    live.update(r, fixed, true);
    expect(builder.log).toEqual(["upload", "prepare"]);
    // Still compiling: no compose, the fixed map shows.
    live.update(r, fixed, true);
    expect(builder.log).toEqual(["upload", "prepare"]);
    expect(live.state().status).toBe("uploaded");
    expect(live.texture(fixed)).toBe(fixed);
    builder.compiled(null);
    await settle();
    live.update(r, fixed, true);
    expect(builder.log).toEqual(["upload", "prepare", "compose preview"]);
    expect(live.texture(fixed)).toBe(builder.composed[0]);
    expect(live.state()).toMatchObject({ status: "in", swapAtMs: 1234 });
    // Nothing more while the fixed map stays the same.
    live.update(r, fixed, true);
    expect(builder.log).toHaveLength(3);
    // The full map replaces the preview: composed again, the old freed.
    const full = named("full");
    live.update(r, full, true);
    expect(builder.log).toEqual([
      "upload",
      "prepare",
      "compose preview",
      "dispose composed",
      "compose full",
    ]);
    expect(live.texture(full)).toBe(builder.composed[1]);
    expect(fetched.fetchPicture).toHaveBeenCalledTimes(1);
    live.dispose();
    expect(builder.log.at(-1)).toBe("dispose builder");
  });

  // Why: a compose program that did not link would compose a black map
  // (no clouds, no error); it must end in the fixed map with one warning
  // that says why, and never compose.
  it("keeps the fixed map, with one warning, when the compose program does not link", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const builder = recordingBuilder({ deferCompile: true });
      const live = createLiveClouds({
        fetchPicture: () => Promise.resolve(picture()),
        builder,
      });
      await settle();
      const fixed = named("preview");
      live.update(renderer(), fixed, true);
      builder.compiled("the compose shader did not link: bad");
      await settle();
      for (let i = 0; i < 3; i++) live.update(renderer(), fixed, true);
      expect(live.texture(fixed)).toBe(fixed);
      expect(live.state()).toMatchObject({
        status: "failed",
        error: "the compose shader did not link: bad",
      });
      expect(builder.log).toEqual(["upload", "prepare"]);
      expect(warn).toHaveBeenCalledTimes(1);
      live.dispose();
    } finally {
      warn.mockRestore();
    }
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
    await settle();
    const fixed = named("preview");
    live.update(renderer(), fixed, true);
    await settle();
    for (let i = 0; i < 3; i++) live.update(renderer(), fixed, true);
    expect(live.texture(fixed)).toBe(fixed);
    expect(live.state()).toMatchObject({
      status: "failed",
      error: "no framebuffer",
    });
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
    live.dispose();
  });

  // Why: after a failure the fixed map stays for the session, so the cut
  // strips (about 32 MiB at 4096) are freed at once, not held until the
  // globe goes; and dispose does not free them twice.
  it("frees the cut strips when the GPU step fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const builder = recordingBuilder({ strips: 3 });
      builder.compose = () => {
        throw new Error("no framebuffer");
      };
      const live = createLiveClouds({
        fetchPicture: () => Promise.resolve(picture()),
        builder,
      });
      await settle();
      const fixed = named("preview");
      for (let i = 0; i < 5; i++) {
        live.update(renderer(), fixed, true);
        await settle();
      }
      expect(live.state().status).toBe("failed");
      expect(builder.cut).toHaveLength(3);
      const closes = () =>
        builder.cut.map((s) => vi.mocked(s.close).mock.calls.length);
      expect(closes()).toEqual([1, 1, 1]);
      live.dispose();
      expect(closes()).toEqual([1, 1, 1]);
    } finally {
      warn.mockRestore();
    }
  });

  // Why: a lost WebGL context loses the composed map and the compiled
  // program: the fixed map shows until the context is back, then the kept
  // picture goes up, the program compiles again and the map is composed
  // again (no second fetch). A compile that ends after the loss is not
  // trusted.
  it("shows the fixed map while the context is lost and compiles and composes again after", async () => {
    const builder = recordingBuilder({ deferCompile: true });
    const kept = picture();
    const fetchPicture = vi.fn(() => Promise.resolve(kept));
    const live = createLiveClouds({ fetchPicture, builder });
    await settle();
    const canvas = new EventTarget();
    const r = renderer(canvas);
    const fixed = named("preview");
    live.update(r, fixed, true);
    builder.compiled(null);
    await settle();
    live.update(r, fixed, true);
    expect(live.state().status).toBe("in");
    canvas.dispatchEvent(new Event("webglcontextlost"));
    expect(live.texture(fixed)).toBe(fixed);
    expect(live.state().status).toBe("lost");
    live.update(r, fixed, true);
    expect(builder.log).toEqual([
      "upload",
      "prepare",
      "compose preview",
      "dispose composed",
    ]);
    canvas.dispatchEvent(new Event("webglcontextrestored"));
    live.update(r, fixed, true);
    expect(builder.log.slice(4)).toEqual(["upload", "prepare"]);
    // A compile from before a second loss is not trusted.
    canvas.dispatchEvent(new Event("webglcontextlost"));
    builder.compiled(null);
    await settle();
    canvas.dispatchEvent(new Event("webglcontextrestored"));
    live.update(r, fixed, true);
    live.update(r, fixed, true);
    expect(builder.log.slice(6)).toEqual(["upload", "prepare"]);
    builder.compiled(null);
    await settle();
    live.update(r, fixed, true);
    expect(live.state().status).toBe("in");
    expect(live.texture(fixed)).toBe(builder.composed[1]);
    expect(fetchPicture).toHaveBeenCalledTimes(1);
    live.dispose();
    expect(kept.close).toHaveBeenCalledTimes(1);
  });

  // Why: the full picture in one upload was a frame of 88 to 140 ms on a
  // desktop GPU; cut in strips, one goes up per frame (3 to 9 ms each
  // there), and the compose waits
  // for the last, so no half-uploaded map is ever shown.
  it("uploads one strip a frame and composes once all are up", async () => {
    const builder = recordingBuilder({ strips: 3 });
    const live = createLiveClouds({
      fetchPicture: () => Promise.resolve(picture()),
      builder,
    });
    await settle();
    const r = renderer();
    const fixed = named("preview");
    const statuses: string[] = [];
    for (let frame = 0; frame < 4; frame++) {
      live.update(r, fixed, true);
      statuses.push(live.state().status);
      await settle();
    }
    expect(builder.log).toEqual([
      "upload",
      "prepare",
      "upload",
      "upload",
      "compose preview",
    ]);
    expect(statuses).toEqual(["uploading", "uploading", "uploaded", "in"]);
    const strips = builder.composedFrom[0] ?? [];
    expect(strips).toHaveLength(3);
    expect(new Set(strips).size).toBe(3);
    live.dispose();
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
 * A renderer with what the real builder touches. Its render target is
 * state (`getRenderTarget` gives what was set); `compile` notes the
 * target and whether shader errors were checked, and a program's
 * diagnostics exist only when they were (as in three); `runnable` says how
 * the program linked, and the program is ready at once.
 */
function gpuRenderer({
  runnable = true,
  maxTextureSize = 16384,
}: {
  runnable?: boolean;
  maxTextureSize?: number;
} = {}) {
  const scenes: THREE.Scene[] = [];
  const compiles: { target: unknown; checked: boolean; scene: THREE.Scene }[] =
    [];
  const rendersTo: (THREE.WebGLRenderTarget | null)[] = [];
  const bands: {
    y: number;
    h: number;
    scissor: boolean;
    mips: boolean;
    band: number[];
    live: unknown;
  }[] = [];
  let target: THREE.WebGLRenderTarget | null = null;
  const program = {
    name: "compose",
    get diagnostics() {
      return compiles.at(-1)?.checked
        ? { runnable, programLog: "link error" }
        : undefined;
    },
    getUniforms: () => ({}),
    isReady: () => true,
  };
  const r = {
    domElement: new EventTarget(),
    getContext: () => ({ isContextLost: () => false }),
    extensions: { has: () => true },
    capabilities: { maxTextureSize },
    xr: { enabled: true },
    debug: {
      checkShaderErrors: false,
      onShaderError: null as unknown,
    },
    getRenderTarget: () => target,
    setRenderTarget: vi.fn((t: THREE.WebGLRenderTarget | null) => {
      target = t;
    }),
    initTexture: vi.fn(),
    compile: vi.fn((scene: THREE.Scene) => {
      compiles.push({ target, checked: r.debug.checkShaderErrors, scene });
      return new Set([materialOf(scene)]);
    }),
    render: vi.fn((scene: THREE.Scene) => {
      scenes.push(scene);
      rendersTo.push(target);
      const uniforms = materialOf(scene).uniforms as {
        uBand: { value: THREE.Vector2 };
        tLive: { value: unknown };
      };
      bands.push({
        y: target?.viewport.y ?? -1,
        h: target?.viewport.w ?? -1,
        scissor: target?.scissorTest ?? false,
        mips: target?.texture.generateMipmaps ?? false,
        band: uniforms.uBand.value.toArray(),
        live: uniforms.tLive.value,
      });
    }),
    properties: { get: () => ({ currentProgram: program }) },
  };
  return {
    renderer: r as unknown as THREE.WebGLRenderer,
    raw: r,
    scenes,
    compiles,
    rendersTo,
    bands,
  };
}

/**
 * `gpuRenderer` with three 0.185.1's compile path as it is: `compile`
 * gives each material a program in a properties table and returns the
 * materials. A program reports ready once `ready` is set, and always while
 * the context is lost (KHR_parallel_shader_compile demands it).
 * `lose()` fires `webglcontextlost`; `loseSilently()` is the time before
 * that event, which the browser queues; `restore()` replaces the table, as
 * three's `initGLContext` does, and fires `webglcontextrestored`. A
 * material's entry goes when it is disposed, and asking for a missing one
 * gives an empty entry, as in three.
 */
function threeLikeRenderer() {
  const gpu = gpuRenderer();
  const canvas = gpu.raw.domElement;
  const control = { ready: false };
  let contextLost = false;
  let table = new Map<unknown, { currentProgram?: unknown }>();
  const properties = {
    get(m: unknown) {
      let entry = table.get(m);
      if (!entry) {
        entry = {};
        table.set(m, entry);
      }
      return entry;
    },
  };
  const compile = vi.fn((scene: THREE.Object3D) => {
    gpu.compiles.push({
      target: gpu.raw.getRenderTarget(),
      checked: gpu.raw.debug.checkShaderErrors,
      scene: scene as THREE.Scene,
    });
    const materials = new Set<THREE.Material>();
    scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (!m) return;
      materials.add(m);
      properties.get(m).currentProgram = {
        name: "compose",
        diagnostics: { runnable: true, programLog: "" },
        getUniforms: () => ({}),
        isReady: () => contextLost || control.ready,
      };
      m.addEventListener("dispose", () => table.delete(m));
    });
    return materials;
  });
  const getContext = () => ({ isContextLost: () => contextLost });
  Object.assign(gpu.raw, { properties, compile, getContext });
  return {
    ...gpu,
    control,
    /** The entries three holds (a freed material has none). */
    entries: () => table.size,
    loseSilently: () => {
      contextLost = true;
    },
    lose: () => {
      contextLost = true;
      canvas.dispatchEvent(new Event("webglcontextlost"));
    },
    restore: () => {
      contextLost = false;
      table = new Map();
      canvas.dispatchEvent(new Event("webglcontextrestored"));
    },
  };
}

/** Frames, a settle after each, until the live map is in (or gives up). */
async function toIn(
  live: ReturnType<typeof createLiveClouds>,
  r: THREE.WebGLRenderer,
  fixed: THREE.Texture,
) {
  for (let i = 0; i < LIVE_CLOUDS.strips + 2; i++) {
    live.update(r, fixed, true);
    await settle();
    if (live.state().status === "in") return;
  }
}

const settle = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};

const materialOf = (scene: THREE.Scene | undefined) =>
  (scene?.children[0] as THREE.Mesh).material as THREE.ShaderMaterial;

describe("the GPU builder", () => {
  /** The crops asked of `createImageBitmap`: x, y, width, height. */
  let crops: number[][] = [];
  /** The options of each crop. */
  let cropOptions: unknown[] = [];
  beforeEach(() => {
    crops = [];
    cropOptions = [];
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(
        (
          _source: unknown,
          x: number,
          y: number,
          width: number,
          height: number,
          options: unknown,
        ) => {
          crops.push([x, y, width, height]);
          cropOptions.push(options);
          return Promise.resolve({ width, height, close: vi.fn() });
        },
      ),
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // Why: the strips are cut off the main thread from the decoded picture,
  // whole rows each, with the grey levels kept, and the picture is freed
  // once cut (it would hold 32 MB for nothing).
  it("cuts the picture into strips of whole rows and frees it", async () => {
    const whole = picture();
    const live = createLiveClouds({
      fetchPicture: () => Promise.resolve(whole),
    });
    await settle();
    const k = LIVE_CLOUDS.strips;
    const rows = LIVE_CLOUDS.height / k;
    expect(crops).toEqual(
      Array.from({ length: k }, (_, i) => [0, i * rows, 4096, rows]),
    );
    expect(cropOptions).toEqual(
      crops.map(() => ({
        premultiplyAlpha: "none",
        colorSpaceConversion: "none",
      })),
    );
    expect(whole.close).toHaveBeenCalledTimes(1);
    expect(live.state().status).toBe("decoded");
    live.dispose();
  });

  // Why: a strip that cannot be cut leaves no half picture: the strips
  // already cut and the picture are freed, and the fixed map stays.
  it("frees the strips and the picture when a cut fails", async () => {
    const made: { close: ReturnType<typeof vi.fn> }[] = [];
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn((_s: unknown, _x: number, y: number, width: number, h: number) => {
        if (y === h) return Promise.reject(new Error("cut failed"));
        const strip = { width, height: h, close: vi.fn() };
        made.push(strip);
        return Promise.resolve(strip);
      }),
    );
    const whole = picture();
    const live = createLiveClouds({
      fetchPicture: () => Promise.resolve(whole),
    });
    await settle();
    expect(live.state()).toMatchObject({
      status: "failed",
      error: "cut failed",
    });
    expect(made).toHaveLength(LIVE_CLOUDS.strips - 1);
    expect(made.every((m) => m.close.mock.calls.length === 1)).toBe(true);
    expect(whole.close).toHaveBeenCalledTimes(1);
    live.dispose();
  });

  // Why: each strip fills its own band of the composed map: the picture's
  // first strip (the north) the top band, and the last band's render makes
  // the mipmaps for the whole map once (not once per band). The latitude
  // and the fixed map's place come from the band's place in the whole map.
  it("composes one band per strip, north at the top, with the mipmaps made once", async () => {
    const live = createLiveClouds({
      fetchPicture: () => Promise.resolve(picture()),
    });
    await settle();
    const gpu = gpuRenderer();
    const fixed = named("preview");
    for (let i = 0; i < LIVE_CLOUDS.strips + 1; i++) {
      live.update(gpu.renderer, fixed, true);
      await settle();
    }
    expect(live.state().status).toBe("in");
    const k = LIVE_CLOUDS.strips;
    const height = LIVE_CLOUDS.composeWidth / 2;
    expect(gpu.bands.map((b) => [b.y, b.h])).toEqual(
      Array.from({ length: k }, (_, i) => [
        height - ((i + 1) * height) / k,
        height / k,
      ]),
    );
    expect(gpu.bands.map((b) => b.band)).toEqual(
      Array.from({ length: k }, (_, i) => [1 - (i + 1) / k, 1 / k]),
    );
    expect(gpu.bands.map((b) => b.mips)).toEqual(
      Array.from({ length: k }, (_, i) => i === k - 1),
    );
    expect(gpu.bands.every((b) => b.scissor)).toBe(true);
    expect(new Set(gpu.bands.map((b) => b.live)).size).toBe(k);
    live.dispose();
  });

  // Why: the picture's rows run from the north and WebGL does not flip an
  // ImageBitmap; the cloud map's rows run from the south, so the compose
  // pass reads the picture turned (else Europe gets the Southern Ocean's
  // clouds), and the latitude of a row is its height from the south. The
  // compose program is compiled ahead, with a render target set (its key
  // depends on one) and with shader errors checked, and is kept: the
  // recompose of the full map compiles nothing. The renderer's state is
  // put back after each step.
  it("compiles ahead, composes with the picture's rows turned, keeps the program and puts the renderer back", async () => {
    const live = createLiveClouds({
      fetchPicture: () => Promise.resolve(picture()),
    });
    await settle();
    const gpu = gpuRenderer();
    const fixed = named("preview");
    live.update(gpu.renderer, fixed, true);
    expect(gpu.compiles).toHaveLength(1);
    expect(gpu.compiles[0]?.target).toBeInstanceOf(THREE.WebGLRenderTarget);
    expect(gpu.compiles[0]?.checked).toBe(true);
    expect(gpu.raw.render).not.toHaveBeenCalled();
    await settle();
    expect(gpu.raw.debug.checkShaderErrors).toBe(false);
    await toIn(live, gpu.renderer, fixed);
    expect(live.state().status).toBe("in");
    const material = materialOf(gpu.scenes[0]);
    expect(materialOf(gpu.compiles[0]?.scene)).toBe(material);
    for (const line of [
      "float v = uBand.x + vUv.y * uBand.y;",
      "vec2 uv = vec2(vUv.x, 1.0 - vUv.y);",
      "float grey = texture2D(tLive, uv).r;",
      // The four neighbours of the no-data test, one texel each way.
      "max(grey, texture2D(tLive, uv + vec2(uTexel.x, 0.0)).r)",
      "texture2D(tLive, uv - vec2(uTexel.x, 0.0)).r",
      "texture2D(tLive, uv + vec2(0.0, uTexel.y)).r",
      "texture2D(tLive, uv - vec2(0.0, uTexel.y)).r",
      "float latDeg = (v - 0.5) * 180.0;",
      "gl_FragColor = vec4(liveComposedCover(texture2D(tFixed, vec2(vUv.x, v)).r, grey, nearMax, latDeg), 0.0, 0.0, 1.0);",
    ]) {
      expect(material.fragmentShader).toContain(line);
    }
    expect(gpu.raw.getRenderTarget()).toBeNull();
    expect(gpu.raw.xr.enabled).toBe(true);
    const k = LIVE_CLOUDS.strips;
    expect(gpu.raw.render).toHaveBeenCalledTimes(k);
    live.update(gpu.renderer, named("full"), true);
    expect(gpu.raw.render).toHaveBeenCalledTimes(2 * k);
    expect(materialOf(gpu.scenes[k])).toBe(material);
    expect(gpu.compiles).toHaveLength(1);
    live.dispose();
  });

  // Why: the compile asks the material's program every 10 ms whether it
  // is ready; a globe disposed during the compile (leaving the world view,
  // starting AR) must not free the material under that poll, or the poll
  // reads a program that is gone. The pass is freed once the compile has
  // ended.
  it("frees the compose pass only after a running compile ends", async () => {
    vi.useFakeTimers();
    try {
      const live = createLiveClouds({
        fetchPicture: () => Promise.resolve(picture()),
      });
      await settle();
      const gpu = threeLikeRenderer();
      live.update(gpu.renderer, named("preview"), true);
      expect(gpu.compiles).toHaveLength(1);
      live.dispose();
      vi.advanceTimersByTime(50);
      await settle();
      expect(gpu.entries()).toBe(1);
      gpu.control.ready = true;
      vi.advanceTimersByTime(20);
      await settle();
      expect(gpu.entries()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  // Why: a WebGL context lost and restored while the compose program
  // compiles (a phone's GPU reset, a tab in the background) replaces
  // three's properties table; three's own poll then reads an empty entry
  // and throws a TypeError in a timer, outside any catch, into the page's
  // error reports. The compile must stop at the loss without a throw, and
  // the live map must still go in after the restore (compiled again in the
  // new context).
  it("survives a context lost and restored during the compile, and goes in after", async () => {
    vi.useFakeTimers();
    try {
      // The loss at the compile's start, on a poll's tick and between
      // two; the restore at once or after a poll's tick.
      const sweep = [0, 10, 25].flatMap((lostAtMs) =>
        [0, 15].map((restoredAfterMs) => ({ lostAtMs, restoredAfterMs })),
      );
      for (const { lostAtMs, restoredAfterMs } of sweep) {
        const at = `lost at ${lostAtMs} ms, restored ${restoredAfterMs} ms later`;
        const live = createLiveClouds({
          fetchPicture: () => Promise.resolve(picture()),
        });
        await settle();
        const gpu = threeLikeRenderer();
        const fixed = named("preview");
        live.update(gpu.renderer, fixed, true);
        expect(gpu.compiles, at).toHaveLength(1);
        vi.advanceTimersByTime(lostAtMs);
        gpu.lose();
        vi.advanceTimersByTime(restoredAfterMs);
        gpu.restore();
        vi.advanceTimersByTime(50);
        await settle();
        expect(live.state().error, at).toBeNull();
        gpu.control.ready = true;
        for (let i = 0; i < LIVE_CLOUDS.strips + 2; i++) {
          live.update(gpu.renderer, fixed, true);
          vi.advanceTimersByTime(20);
          await settle();
          if (live.state().status === "in") break;
        }
        expect(live.state(), at).toMatchObject({ status: "in", error: null });
        expect(gpu.compiles, at).toHaveLength(2);
        live.dispose();
      }
    } finally {
      vi.useRealTimers();
    }
  });

  // Why: the browser queues `webglcontextlost` as a task, so a frame can
  // start the compile in a context that is already lost before anyone was
  // told. The compile fails at once there. Taken as final, that failure
  // would leave the live clouds out for the rest of the session, although
  // the context comes back. The event comes after the failure, or not at
  // all when it was fired before the clouds listened (their first frame).
  it("goes in after a loss that the compile sees before its event", async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      for (const eventComes of [true, false]) {
        const at = `the event comes: ${eventComes}`;
        const live = createLiveClouds({
          fetchPicture: () => Promise.resolve(picture()),
        });
        await settle();
        const gpu = threeLikeRenderer();
        gpu.control.ready = true;
        const fixed = named("preview");
        gpu.loseSilently();
        live.update(gpu.renderer, fixed, true);
        await settle();
        if (eventComes) gpu.lose();
        expect(live.state(), at).toMatchObject({ status: "lost", error: null });
        live.update(gpu.renderer, fixed, true);
        gpu.restore();
        await toIn(live, gpu.renderer, fixed);
        expect(live.state(), at).toMatchObject({ status: "in", error: null });
        live.dispose();
      }
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
      vi.useRealTimers();
    }
  });

  // Why: the compose pass is freed only after its compile settles; a globe
  // disposed while the context is lost (leaving the world view, starting
  // AR) must still free the pass's geometry and material, not hold them
  // for the page's life.
  it("frees the compose pass when disposed while the context is lost", async () => {
    vi.useFakeTimers();
    try {
      const live = createLiveClouds({
        fetchPicture: () => Promise.resolve(picture()),
      });
      await settle();
      const gpu = threeLikeRenderer();
      live.update(gpu.renderer, named("preview"), true);
      const mesh = gpu.compiles[0]?.scene.children[0] as THREE.Mesh;
      const geometryFreed = vi.fn();
      mesh.geometry.addEventListener("dispose", geometryFreed);
      vi.advanceTimersByTime(30);
      gpu.lose();
      live.dispose();
      vi.advanceTimersByTime(50);
      await settle();
      expect(gpu.entries()).toBe(0);
      expect(geometryFreed).toHaveBeenCalledTimes(1);
      // Nothing polls on: no timer is left but the check's own timeout,
      // which is cleared once the compile settled.
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  // Why: the no-data test reads the picture's four neighbours one texel
  // away, in the strip it samples; a texel of the wrong size reads two
  // pixels away (the fringe beside the white then shows as cloud) or half
  // a pixel (the white's fringe is missed).
  it("steps one texel of the picture it was given, full or half size", async () => {
    const texels: number[][] = [];
    for (const width of [LIVE_CLOUDS.width, LIVE_CLOUDS.saverWidth]) {
      const live = createLiveClouds({
        fetchPicture: () => Promise.resolve(picture(width)),
      });
      await settle();
      const gpu = gpuRenderer();
      await toIn(live, gpu.renderer, named("preview"));
      const uniforms = materialOf(gpu.scenes[0]).uniforms as {
        uTexel: { value: THREE.Vector2 };
      };
      texels.push(uniforms.uTexel.value.toArray());
      live.dispose();
    }
    const rows = (width: number) => width / 2 / LIVE_CLOUDS.strips;
    expect(texels).toEqual([
      [1 / 4096, 1 / rows(4096)],
      [1 / 2048, 1 / rows(2048)],
    ]);
  });

  // Why: the composed map's size sets the swap frame's cost (filling it
  // and its mip chain); a smaller one is asked for on a weaker device, and
  // no device is asked for more than its largest texture.
  it("composes at the width asked for, capped by the device", async () => {
    const widths: number[] = [];
    for (const [composeWidth, maxTextureSize] of [
      [undefined, 16384],
      [2048, 16384],
      [undefined, 2048],
    ] as const) {
      const live = createLiveClouds({
        fetchPicture: () => Promise.resolve(picture()),
        ...(composeWidth === undefined ? {} : { composeWidth }),
      });
      await settle();
      const gpu = gpuRenderer({ maxTextureSize });
      await toIn(live, gpu.renderer, named("preview"));
      const target = gpu.rendersTo[0];
      widths.push(target?.width ?? 0);
      expect(target?.height).toBe((target?.width ?? 0) / 2);
      live.dispose();
    }
    expect(widths).toEqual([LIVE_CLOUDS.composeWidth, 2048, 2048]);
  });

  // Why: three only logs a program that failed to link, and only while
  // shader errors are checked (off in a production renderer); the compile
  // turns the check on, so the failure is seen, nothing is composed and the
  // fixed map stays. An upload or a compose that throws frees what it made.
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
      const a = gpuRenderer({ runnable: false });
      unlinked.update(a.renderer, fixed, true);
      await settle();
      unlinked.update(a.renderer, fixed, true);
      expect(unlinked.state().status).toBe("failed");
      expect(unlinked.state().error).toContain("did not link");
      expect(unlinked.texture(fixed)).toBe(fixed);
      expect(a.raw.render).not.toHaveBeenCalled();
      expect(textureDispose).toHaveBeenCalledTimes(1);
      unlinked.dispose();
      // A compose that throws.
      const thrown = createLiveClouds({
        fetchPicture: () => Promise.resolve(picture()),
      });
      await settle();
      const b = gpuRenderer();
      b.raw.render.mockImplementation(() => {
        throw new Error("no framebuffer");
      });
      for (let i = 0; i < LIVE_CLOUDS.strips; i++) {
        thrown.update(b.renderer, fixed, true);
        await settle();
      }
      expect(b.raw.render).not.toHaveBeenCalled();
      targetDispose.mockClear();
      thrown.update(b.renderer, fixed, true);
      expect(thrown.state()).toMatchObject({
        status: "failed",
        error: "no framebuffer",
      });
      expect(targetDispose).toHaveBeenCalledTimes(1);
      expect(b.raw.getRenderTarget()).toBeNull();
      thrown.dispose();
      // An upload that throws.
      textureDispose.mockClear();
      const upload = createLiveClouds({
        fetchPicture: () => Promise.resolve(picture()),
      });
      await settle();
      const c = gpuRenderer();
      c.raw.initTexture.mockImplementation(() => {
        throw new Error("out of memory");
      });
      upload.update(c.renderer, fixed, true);
      expect(upload.state()).toMatchObject({
        status: "failed",
        error: "out of memory",
      });
      expect(textureDispose).toHaveBeenCalledTimes(1);
      expect(c.compiles).toHaveLength(0);
      upload.dispose();
      expect(warn).toHaveBeenCalledTimes(3);
    } finally {
      warn.mockRestore();
      targetDispose.mockRestore();
      textureDispose.mockRestore();
    }
  });
});
