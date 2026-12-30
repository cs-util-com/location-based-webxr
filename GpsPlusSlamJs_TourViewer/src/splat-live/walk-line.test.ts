// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  viewerStore,
  walkStretch,
} from "../test-support/splat-viewer-fixtures.js";
import { viewerActions as V } from "../splat-viewer/viewer-slice.js";
import { attachWalkLine, lineOf, WALK_LINE_HTML } from "./walk-line.js";

describe("lineOf", () => {
  // Why this test matters: a walk whose first piece is not in the file begins
  // somewhere along the recording. "30 m walked" at the start would be wrong.
  it("counts from where the walk begins, and to where a leap goes", () => {
    const store = viewerStore({
      ...{ stretches: [walkStretch(2), walkStretch(3)], loaded: [2], keep: 1 },
    });
    expect(lineOf(store.getState())).toEqual({
      ...{ atM: 0, lengthM: 60, playing: false },
    });
    store.dispatch(V.slidTo(80));
    expect(lineOf(store.getState())?.atM).toBe(50);
  });

  // Why this test matters: a pill that leads nowhere is worse than none.
  it("is not there without a way to walk", () => {
    expect(lineOf(viewerStore({ pieces: null }).getState())).toBeNull();
  });
});

describe("the line", () => {
  let root: HTMLElement;
  beforeEach(() => {
    root = document.createElement("div");
    root.innerHTML = WALK_LINE_HTML;
  });
  const ref = <T extends HTMLElement = HTMLElement>(name: string): T => {
    const el = root.querySelector<T>(`[data-ref="${name}"]`);
    if (el === null) throw new Error(`no ${name}`);
    return el;
  };

  // Why this test matters: who cannot see the icon hears the label, and the
  // value of the slider must be metres, not a bare number.
  it("says what the button does and where one is", () => {
    const line = attachWalkLine(root, { onPlay() {}, onSlide() {} });
    line.render({ atM: 12.4, lengthM: 80, playing: false });
    expect(ref("play").getAttribute("aria-label")).toBe("Walk along");
    expect(ref("metres").textContent).toBe("12 m");
    expect(ref("slide").getAttribute("aria-valuetext")).toBe("12 m of 80 m");
    line.render({ atM: 12.4, lengthM: 80, playing: true });
    expect(ref("play").getAttribute("aria-label")).toBe("Stop walking");
    line.render(null);
    expect(ref("walk").hidden).toBe(true);
  });

  // Why this test matters: the store answers a drag with the nearest place one
  // can stand at. Written back at once the knob would fight the finger.
  it("keeps the knob under the finger, and lets it go to the place after", () => {
    const onSlide = vi.fn();
    const line = attachWalkLine(root, { onPlay() {}, onSlide });
    line.render({ atM: 0, lengthM: 80, playing: false });
    const slide = ref<HTMLInputElement>("slide");
    slide.dispatchEvent(new Event("pointerdown"));
    slide.value = "40";
    slide.dispatchEvent(new Event("input"));
    expect(onSlide).toHaveBeenCalledExactlyOnceWith(40);
    line.render({ atM: 30, lengthM: 80, playing: false });
    expect(slide.value).toBe("40");
    expect(ref("metres").textContent).toBe("30 m");
    slide.dispatchEvent(new Event("change"));
    expect(slide.value).toBe("30");
  });
});
