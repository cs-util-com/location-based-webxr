/**
 * `world-fade.ts`: the last picture of one view faded out over the next.
 *
 * Why these tests matter: the city and the globe draw their sky, haze and
 * rim each their own way, so the switch between them changed all three
 * in one frame. The kept picture must cover the first new frame whole,
 * thin out over the fade's time, and be freed at its end (a canvas-sized
 * texture kept for nothing is megabytes on a phone).
 */
import { describe, expect, it, vi } from "vitest";
import {
  ShaderMaterial,
  type FramebufferTexture,
  type Mesh,
  type Scene,
} from "three";

import { createWorldFade, WORLD_FADE } from "./world-fade.js";

function fakeRenderer() {
  const drawn: number[] = [];
  const copies: FramebufferTexture[] = [];
  const state = { autoClear: true, target: "own" as unknown };
  const renderer = {
    get autoClear() {
      return state.autoClear;
    },
    set autoClear(on: boolean) {
      state.autoClear = on;
    },
    getRenderTarget: () => state.target,
    setRenderTarget: vi.fn((target: unknown) => {
      state.target = target;
    }),
    getDrawingBufferSize: (size: { set(x: number, y: number): unknown }) =>
      size.set(640, 400),
    copyFramebufferToTexture: vi.fn((texture: FramebufferTexture) => {
      copies.push(texture);
    }),
    compile: vi.fn((_scene: Scene) => {
      expect(state.target).toBeNull();
      return new Set();
    }),
    render: vi.fn((scene: Scene) => {
      // The picture is drawn over the frame, not cleared away first, and
      // onto the canvas.
      expect(state.autoClear).toBe(false);
      expect(state.target).toBeNull();
      const mesh = scene.children[0] as Mesh;
      const material = mesh.material as ShaderMaterial;
      drawn.push(material.uniforms["uOpacity"]!.value as number);
    }),
  };
  return { renderer, drawn, copies, state };
}

describe("createWorldFade", () => {
  // Why this test matters: a copy at the CSS size, or onto another target,
  // shows a blurred or shifted city under the fade; and a new texture per
  // keep would leak one canvas-sized texture per switch.
  it("keeps the canvas at its drawing size, onto the canvas's own target", () => {
    const { renderer, copies } = fakeRenderer();
    const fade = createWorldFade(renderer as never);
    fade.keep();
    expect(copies).toHaveLength(1);
    expect([copies[0]!.image.width, copies[0]!.image.height]).toEqual([
      640, 400,
    ]);
    expect(renderer.setRenderTarget).toHaveBeenCalledWith(null);
    fade.keep();
    expect(copies[1]).toBe(copies[0]);
  });

  // Why this test matters: the fade is what hides the switch; a picture
  // that does not start whole jumps, and one that never reaches nothing
  // leaves the city over the globe.
  it("fades the kept picture from whole to nothing over its time", () => {
    const { renderer, drawn, state } = fakeRenderer();
    const fade = createWorldFade(renderer as never, 400);
    fade.keep();
    expect(fade.start(1000)).toBe(true);
    expect(fade.fading()).toBe(true);
    expect(fade.draw(1000)).toBe(true);
    expect(fade.draw(1100)).toBe(true);
    expect(fade.draw(1300)).toBe(true);
    expect(drawn).toEqual([1, 0.75, expect.closeTo(0.25, 9)]);
    // The renderer is as it was.
    expect(state.autoClear).toBe(true);
    expect(state.target).toBe("own");
  });

  // Why: a kept picture is a canvas-sized texture; one left after the fade
  // holds that GPU memory until the next switch.
  it("ends at its time and frees its kept picture", () => {
    const { renderer, copies } = fakeRenderer();
    const fade = createWorldFade(renderer as never, 400);
    fade.keep();
    const freed = vi.fn();
    copies[0]!.addEventListener("dispose", freed);
    fade.start(0);
    expect(fade.draw(399)).toBe(true);
    expect(freed).not.toHaveBeenCalled();
    expect(fade.draw(400)).toBe(false);
    expect(freed).toHaveBeenCalledTimes(1);
    expect(fade.fading()).toBe(false);
    expect(fade.draw(500)).toBe(false);
    // A later keep makes a new picture.
    fade.keep();
    expect(copies[1]).not.toBe(copies[0]);
  });

  // Why this test matters: without a kept picture (a switch from a frame
  // that drew nothing) a fade would draw an empty texture: a black flash.
  it("starts nothing without a kept picture", () => {
    const { renderer, drawn } = fakeRenderer();
    const fade = createWorldFade(renderer as never);
    expect(fade.start(0)).toBe(false);
    expect(fade.fading()).toBe(false);
    expect(fade.draw(10)).toBe(false);
    expect(drawn).toEqual([]);
  });

  // Why this test matters: the page can leave the globe while it fades in;
  // the picture and its material must not outlive the fade itself.
  it("frees the picture and its material when disposed mid-fade", () => {
    const { renderer, copies } = fakeRenderer();
    const fade = createWorldFade(renderer as never);
    fade.keep();
    fade.start(0);
    const freed = vi.fn();
    copies[0]!.addEventListener("dispose", freed);
    fade.dispose();
    expect(freed).toHaveBeenCalledTimes(1);
    expect(fade.fading()).toBe(false);
  });

  // Its program is built with the globe's, ahead, so the first frame of
  // the fade links nothing.
  it("compiles its picture's program for the canvas without drawing", () => {
    const { renderer, drawn, state } = fakeRenderer();
    const fade = createWorldFade(renderer as never);
    fade.prepare();
    expect(renderer.compile).toHaveBeenCalledTimes(1);
    const scene = renderer.compile.mock.calls[0]![0];
    expect((scene.children[0] as Mesh).material).toBeInstanceOf(ShaderMaterial);
    expect(drawn).toEqual([]);
    expect(state.target).toBe("own");
  });

  // Why: the length was chosen by a sweep (world-fade.ts.md); a change
  // should be a decision, not a slip.
  it("has a default time of 0.25 s", () => {
    expect(WORLD_FADE.durationMs).toBe(250);
  });
});
