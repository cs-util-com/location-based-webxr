/**
 * @vitest-environment jsdom
 */
import { describe, expect, it, vi } from "vitest";

import type { ForestLayerState } from "./forest-layer.js";
import { attachForestsSwitch, forestTreesNote } from "./forests-switch.js";

/**
 * WHY THESE TESTS MATTER. The forests switch starts asynchronous work (the
 * worker plants the tiles around the target), so by the async-UI rule it
 * must show that it is busy until the durable end state (every wanted tile
 * drawn: the layer `ready`), and a failed generation must surface and
 * revert the box. Off is immediate: the layer frees its tiles at once.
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
    state: (s: ForestLayerState) => forests.layerState(s),
  };
}

describe("the forests switch", () => {
  // WHY: planting takes worker time; the box must say so and stay disabled
  // until every wanted tile is drawn, not just until the click is handled.
  it("is busy while planting, until the layer is ready", () => {
    const t = setup(false);
    t.click(true);
    expect(t.enabled).toEqual([true]);
    expect(t.box.disabled).toBe(true);
    expect(t.status.textContent).toBe("Planting forests...");
    t.state("loading");
    expect(t.box.disabled).toBe(true);
    t.state("ready");
    expect(t.box.disabled).toBe(false);
    expect(t.status.textContent).toBe("");
    expect(t.box.checked).toBe(true);
  });

  // WHY: off only frees tiles, so the switch must not linger busy.
  it("switches off at once", () => {
    const t = setup(true);
    t.click(false);
    expect(t.enabled).toEqual([false]);
    t.state("off");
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
