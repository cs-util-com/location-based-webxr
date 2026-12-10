/**
 * @vitest-environment jsdom
 */
import { describe, expect, it, vi } from "vitest";

import { createForestLayer } from "./forest-layer.js";
import {
  attachForestsSwitch,
  createTreeCountFollower,
  forestTreesNote,
} from "./forests-switch.js";

/**
 * WHY THESE TESTS MATTER. The forests switch starts asynchronous work (the
 * worker plants the tiles around the target), so by the async-UI rule it
 * must show that it is busy until the durable end state (the trees around
 * the view drawn: the layer settled), and a failed generation must surface
 * and revert the box. Off is immediate: the layer frees its tiles at once.
 */
function setup(initial = true) {
  document.body.innerHTML =
    '<input type="checkbox" id="b"><span id="t" role="status"></span>';
  const box = document.getElementById("b") as HTMLInputElement;
  const status = document.getElementById("t") as HTMLElement;
  let value = initial;
  const listeners: (() => void)[] = [];
  const enabled: boolean[] = [];
  const onError = vi.fn();
  const forests = attachForestsSwitch({
    box,
    status,
    store: {
      selected: () => value,
      subscribe: (listener) => listeners.push(listener),
    },
    choose: (on) => {
      value = on;
      for (const listener of listeners) listener();
    },
    setEnabled: (on) => enabled.push(on),
    onError,
  });
  const click = (on: boolean): void => {
    box.checked = on;
    box.dispatchEvent(new Event("change"));
  };
  return {
    box,
    status,
    click,
    enabled,
    onError,
    forests,
    settled: (on: boolean) => forests.settled(on),
  };
}

describe("the forests switch", () => {
  // WHY: planting takes worker time; the box must say so and stay disabled
  // until the trees around the view are drawn, not just until the click is
  // handled (and not until the whole far ring is, which takes seconds).
  it("is busy while planting, until the layer has settled on", () => {
    const t = setup(false);
    t.click(true);
    expect(t.enabled).toEqual([true]);
    expect(t.box.disabled).toBe(true);
    expect(t.status.textContent).toBe("Planting forests...");
    t.settled(false);
    expect(t.box.disabled).toBe(true);
    t.settled(true);
    expect(t.box.disabled).toBe(false);
    expect(t.status.textContent).toBe("");
    expect(t.box.checked).toBe(true);
  });

  // WHY: off only frees tiles, so the switch must not linger busy.
  it("switches off at once", () => {
    const t = setup(true);
    t.click(false);
    expect(t.enabled).toEqual([false]);
    t.settled(false);
    expect(t.box.disabled).toBe(false);
    expect(t.status.textContent).toBe("");
    expect(t.box.checked).toBe(false);
  });

  // WHY: a failed generation must reach the error channel, and the box
  // must go back to what is drawn (off), not stay on over no forest.
  it("surfaces a failed planting and reverts the box", () => {
    const t = setup(false);
    t.click(true);
    t.forests.failed(new Error("no heights"));
    expect(t.onError).toHaveBeenCalledOnce();
    expect(t.box.checked).toBe(false);
    expect(t.box.disabled).toBe(false);
    expect(t.status.textContent).toBe("");
    expect(t.enabled).toEqual([true, false]);
  });

  // WHY: a tile failing later (a camera move) is reported, but the user's
  // choice stands: one bad tile must not switch the forests off.
  it("reports a failed tile without reverting when nothing waits", () => {
    const t = setup(true);
    t.forests.failed(new Error("one bad tile"));
    expect(t.onError).toHaveBeenCalledOnce();
    expect(t.box.checked).toBe(true);
    expect(t.enabled).toEqual([]);
  });
});

describe("the forests switch on the real layer", () => {
  // WHY: in AR the layer is paused and asks nothing until AR ends. A click
  // there must still end the busy state (the choice is recorded and the
  // trees come with the end of AR), or the box stays disabled for the
  // whole AR session.
  it("settles a click made while the layer is paused", () => {
    document.body.innerHTML =
      '<input type="checkbox" id="b"><span id="t" role="status"></span>';
    const box = document.getElementById("b") as HTMLInputElement;
    const status = document.getElementById("t") as HTMLElement;
    let value = false;
    const listeners: (() => void)[] = [];
    let settled: (on: boolean) => void = () => undefined;
    const layer = createForestLayer({
      client: { forestTile: () => new Promise(() => undefined) },
      drawer: {
        addTile: () => undefined,
        removeTile: () => false,
        setVisible: () => undefined,
        setFrame: () => undefined,
      },
      pane: { dataset: {} },
      requestRender: () => undefined,
      farM: 700,
      nearM: 300,
      now: () => 0,
      onSettled: (on) => settled(on),
    });
    layer.setEnabled(false);
    layer.setTarget({ lat: 50, lng: 8 });
    layer.setPaused(true);
    const forests = attachForestsSwitch({
      box,
      status,
      store: {
        selected: () => value,
        subscribe: (listener) => listeners.push(listener),
      },
      choose: (on) => {
        value = on;
        for (const listener of listeners) listener();
      },
      setEnabled: (on) => layer.setEnabled(on),
      onError: () => undefined,
    });
    settled = (on) => forests.settled(on);
    box.checked = true;
    box.dispatchEvent(new Event("change"));
    expect(box.disabled).toBe(false);
    expect(status.textContent).toBe("");
    expect(box.checked).toBe(true);
  });
});

describe("createTreeCountFollower", () => {
  // WHY THIS TEST MATTERS. The status line's forest tree count must follow
  // the tiles as they land and leave (a camera walk changes it with the
  // layer staying ready), but a status rewrite per tile would rewrite it
  // dozens of times a second. It is written at most once per delay, and
  // only when the count changed.
  it("writes the count at most once per delay, and only when it changed", () => {
    let count = 0;
    const write = vi.fn();
    const timers: (() => void)[] = [];
    const changed = createTreeCountFollower({
      count: () => count,
      write,
      delayMs: 250,
      schedule: (run, ms) => {
        expect(ms).toBe(250);
        timers.push(run);
      },
    });
    count = 10;
    changed();
    changed();
    changed();
    expect(timers).toHaveLength(1);
    expect(write).not.toHaveBeenCalled();
    timers.shift()!();
    expect(write).toHaveBeenCalledOnce();
    changed();
    timers.shift()!();
    expect(write).toHaveBeenCalledOnce();
    count = 12;
    changed();
    timers.shift()!();
    expect(write).toHaveBeenCalledTimes(2);
  });
});

describe("forestTreesNote", () => {
  // WHY THIS TEST MATTERS. The status line counts the forest trees drawn so a
  // user can tell "switched off" from "no woods here"; a zero or a count that
  // is not a number must leave no text, as the other counts there do.
  it("names the forest trees drawn, and nothing for none", () => {
    expect(forestTreesNote(1)).toBe("1 forest tree");
    expect(forestTreesNote(2400)).toBe("2400 forest trees");
    expect(forestTreesNote(0)).toBe("");
    expect(forestTreesNote(Number.NaN)).toBe("");
  });
});
