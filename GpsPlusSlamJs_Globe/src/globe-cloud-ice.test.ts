/**
 * The high ice clouds: streaks on one curved sheet, from a texture drawn on
 * the graphics card in the first frames.
 *
 * Why this file matters: the texture's drawing is the one heavy thing the
 * sheet does, and made in one frame it can stop a phone for a moment just as
 * the globe appears. These tests count what each frame reads, hold the tile's
 * parts complete, and hold that the sheet comes in from nothing however the
 * frames fall.
 */
import type * as THREE from "three";
import { describe, expect, it } from "vitest";

import { CLOUD_LIVE_NOISE } from "gps-plus-slam-app-framework/visualization/atmosphere/cloud-live-noise";

import {
  CLOUD_ICE,
  CLOUD_ICE_SMEAR_GLSL,
  CLOUD_ICE_TUFTS_GLSL,
  createIceStreaks,
  iceBakeStrips,
} from "./globe-cloud-ice.js";

/** A renderer that notes each draw's target, scissor and mipmap flag. */
function recorder() {
  const draws: {
    target: THREE.WebGLRenderTarget;
    y: number;
    rows: number;
    mips: boolean;
    fragment: string;
  }[] = [];
  let target: THREE.WebGLRenderTarget | null = null;
  /** While true a draw is only compiled, as an app does ahead of time. */
  const only = { compiles: false };
  const listeners = new Map<string, () => void>();
  const renderer = {
    domElement: {
      addEventListener: (type: string, f: () => void) => {
        listeners.set(type, f);
      },
      removeEventListener: (type: string) => {
        listeners.delete(type);
      },
    },
    getRenderTarget: () => target,
    setRenderTarget: (next: THREE.WebGLRenderTarget | null) => {
      target = next;
    },
    render: (scene: THREE.Scene) => {
      if (target === null) throw new Error("drawn into the page");
      if (only.compiles) return;
      expect(target.scissorTest).toBe(true);
      const mesh = scene.children[0] as THREE.Mesh;
      draws.push({
        target,
        y: target.scissor.y,
        rows: target.scissor.w,
        mips: target.texture.generateMipmaps,
        fragment: (mesh.material as THREE.ShaderMaterial).fragmentShader,
      });
      // three calls it after each real draw of the mesh.
      (mesh.onAfterRender as () => void)();
    },
  };
  return {
    renderer: renderer as unknown as THREE.WebGLRenderer,
    draws,
    only,
    restore: () => listeners.get("webglcontextrestored")?.(),
    listening: () => listeners.size,
  };
}

const lattice = { value: null as THREE.Texture | null };

describe("the streaks' drawing", () => {
  // WHY: this is the promise to a phone. 1.4 million reads are about what the
  // clouds of 14,000 pixels cost, far under one frame of the globe; made at
  // once with every step reading the noise it was 168 million.
  it("reads at most 1.4 million texels in a frame, 15 million in all", () => {
    const reads = iceBakeStrips().map((s) => s.reads);
    expect(Math.max(...reads)).toBeLessThanOrEqual(1_400_000);
    expect(reads.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(15_000_000);
  });

  // WHY: the counts above are only as true as the reads a texel makes; they
  // are counted here from the shaders' own text.
  it("counts the reads its shaders make", () => {
    const fetches = (glsl: string, call: string) =>
      glsl.split("void main")[1]!.split(call).length - 1;
    const corners = CLOUD_ICE_TUFTS_GLSL.split("texelFetch(").length - 1;
    const perTuft = corners * fetches(CLOUD_ICE_TUFTS_GLSL, "tileNoise(");
    const perSmear =
      CLOUD_ICE.steps * fetches(CLOUD_ICE_SMEAR_GLSL, "textureLod(");
    const of = (pass: string) =>
      iceBakeStrips()
        .filter((s) => s.pass === pass)
        .reduce((sum, s) => sum + s.reads, 0);
    const texels = CLOUD_ICE.size ** 2;
    expect(of("tufts")).toBe(texels * perTuft);
    expect(of("smear")).toBe(texels * perSmear);
  });

  // WHY: a row left out is a hole in every cirrus of the globe, and a smear
  // before its tufts are whole reads black.
  it("covers every row of both passes once, the tufts first", () => {
    const strips = iceBakeStrips();
    for (const pass of ["tufts", "smear"]) {
      const of = strips.filter((s) => s.pass === pass);
      let y = 0;
      for (const s of of) {
        expect(s.y).toBe(y);
        y += s.rows;
      }
      expect(y).toBe(CLOUD_ICE.size);
    }
    expect(strips.map((s) => s.pass).lastIndexOf("tufts")).toBeLessThan(
      strips.findIndex((s) => s.pass === "smear"),
    );
  });
});

describe("the streaks' period", () => {
  // WHY: the noise's offset wraps at the lattice's size; a tile that does not
  // divide it would tear the streaks there.
  it("divides the lattice", () => {
    expect(CLOUD_LIVE_NOISE.latticeSize % CLOUD_ICE.tileCells).toBe(0);
    expect(CLOUD_LIVE_NOISE.latticeSize % CLOUD_ICE.wideCells).toBe(0);
  });
});

describe("createIceStreaks", () => {
  const strips = iceBakeStrips();

  it("draws one strip a frame, and mipmaps only with the last", () => {
    const { renderer, draws } = recorder();
    const ice = createIceStreaks(renderer, lattice);
    for (let i = 0; i < strips.length; i++) {
      expect(ice.step(1000 + i * 16)).toBe(0);
      expect(draws).toHaveLength(i + 1);
    }
    expect(draws.map(({ y, rows }) => ({ y, rows }))).toEqual(
      strips.map(({ y, rows }) => ({ y, rows })),
    );
    expect(draws.filter((d) => d.mips)).toEqual([draws.at(-1)]);
    // The sheet reads the smeared tile, not the tufts.
    expect(draws.at(-1)?.target.texture).toBe(ice.texture);
    expect(renderer.getRenderTarget()).toBeNull();
    // Nothing more is drawn once it is whole.
    ice.step(9_000);
    expect(draws).toHaveLength(strips.length);
  });

  // WHY: the layer covers half the sky; coming in at once it pops. A slow
  // frame or a page that slept must not jump it in either.
  it("fades in from 0 to 1, by at most a tenth a frame", () => {
    const { renderer } = recorder();
    const ice = createIceStreaks(renderer, lattice);
    let now = 0;
    for (const _ of strips) ice.step((now += 16));
    let last = 0;
    let frames = 0;
    while (last < 1) {
      const share = ice.step((now += frames === 3 ? 60_000 : 16));
      expect(share).toBeGreaterThan(last);
      expect(share - last).toBeLessThanOrEqual(0.1);
      last = share;
      frames += 1;
      expect(frames).toBeLessThan(1_000);
    }
    expect(ice.step(now + 16)).toBe(1);
  });

  // WHY: a phone that takes the graphics memory back gives the target back
  // empty: the ice would stay away until a reload.
  it("draws again after a lost context", () => {
    const { renderer, draws, restore } = recorder();
    const ice = createIceStreaks(renderer, lattice);
    let now = 0;
    for (let i = 0; i < 300; i++) ice.step((now += 16));
    restore();
    expect(ice.step(now + 16)).toBe(0);
    expect(draws).toHaveLength(strips.length + 1);
  });

  // WHY: an app that compiles the globe's programs ahead turns the first
  // frames' draws into compiles. The strips of those frames are never drawn,
  // and without this the tile stays black for as long as the page is open.
  it("draws again when asked, for a caller that took its draws", () => {
    const { renderer, draws } = recorder();
    const ice = createIceStreaks(renderer, lattice);
    for (let i = 0; i < 300; i++) ice.step(i * 16);
    ice.redraw();
    draws.length = 0;
    for (let i = 0; i < strips.length; i++) expect(ice.step(i * 16)).toBe(0);
    expect(draws).toHaveLength(strips.length);
  });

  // WHY: an app compiles the next level of a globe that is already shown, a
  // compile-only frame before each drawn one. A strip counted there without
  // being drawn leaves a band of the tile empty for as long as the page is open.
  it("counts a strip only when it was drawn", () => {
    const { renderer, draws, only } = recorder();
    const ice = createIceStreaks(renderer, lattice);
    for (let i = 0; i < strips.length; i++) {
      only.compiles = true;
      expect(ice.step(i * 16)).toBe(0);
      only.compiles = false;
      expect(ice.step(i * 16)).toBe(0);
    }
    expect(draws.map(({ y, rows }) => ({ y, rows }))).toEqual(
      strips.map(({ y, rows }) => ({ y, rows })),
    );
    expect(ice.step(1_000)).toBeGreaterThan(0);
  });

  it("frees its two targets and its listener", () => {
    const { renderer, draws, listening } = recorder();
    const ice = createIceStreaks(renderer, lattice);
    for (let i = 0; i < strips.length; i++) ice.step(i * 16);
    const freed = new Set<unknown>();
    for (const target of new Set(draws.map((d) => d.target))) {
      target.addEventListener("dispose", () => freed.add(target));
    }
    expect(listening()).toBe(1);
    ice.dispose();
    expect(listening()).toBe(0);
    expect(freed.size).toBe(2);
  });
});
