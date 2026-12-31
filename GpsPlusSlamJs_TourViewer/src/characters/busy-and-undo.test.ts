// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import { busy, endOffer, offerUndo } from "./busy-and-undo.js";

function button(label: string): HTMLButtonElement {
  const b = document.createElement("button");
  b.textContent = label;
  document.body.append(b);
  return b;
}

describe("busy-and-undo", () => {
  // Why: the async rule: every import and save shows its in-progress state
  // for the time it takes and comes back when it settles, also on failure.
  it("shows the busy state while the work runs and restores it", async () => {
    const b = button("Save");
    let release!: () => void;
    const work = busy(
      b,
      "Saving...",
      () => new Promise<string>((r) => (release = () => r("ok"))),
    );
    expect([b.textContent, b.disabled, b.getAttribute("aria-busy")]).toEqual([
      "Saving...",
      true,
      "true",
    ]);
    release();
    await expect(work).resolves.toBe("ok");
    expect([b.textContent, b.disabled, b.getAttribute("aria-busy")]).toEqual([
      "Save",
      false,
      null,
    ]);
  });

  it("restores the button when the work fails", async () => {
    const b = button("Import");
    await expect(
      busy(b, "Reading...", () => Promise.reject(new Error("bad"))),
    ).rejects.toThrow("bad");
    expect([b.textContent, b.disabled]).toEqual(["Import", false]);
  });

  // Why: a disabled button loses the keyboard focus, and the next Tab would
  // begin at the top of the page. Whoever went on meanwhile stays there.
  it("has the focus again after the work, unless something else has it", async () => {
    const b = button("Save as file");
    const other = button("Close");
    for (const now of [null, other]) {
      b.focus();
      await busy(b, "Making the file...", () => {
        // What a browser does with a disabled one.
        b.blur();
        now?.focus();
        return Promise.resolve();
      });
      expect(document.activeElement).toBe(now ?? b);
    }
    other.focus();
    other.blur();
    await busy(b, "Making the file...", () => Promise.resolve());
    expect(document.activeElement).toBe(document.body);
  });

  // Why: two overlapping runs on one button (an import waiting for a name
  // while a second starts) keep the first idle label and release last.
  it("keeps the idle label across overlapping runs", async () => {
    const b = button("Import");
    let first!: () => void;
    const one = busy(
      b,
      "Reading...",
      () => new Promise<void>((r) => (first = r)),
    );
    let second!: () => void;
    const two = busy(
      b,
      "Saving...",
      () => new Promise<void>((r) => (second = r)),
    );
    first();
    await one;
    expect(b.disabled).toBe(true);
    second();
    await two;
    expect([b.textContent, b.disabled]).toEqual(["Import", false]);
  });

  // Why: a delete can be undone for a few seconds; the
  // offer runs its undo once and then goes away, or lapses on its own.
  it("offers an undo that runs once or lapses", () => {
    vi.useFakeTimers();
    const box = document.createElement("div");
    const run = vi.fn();
    offerUndo(box, "Pip deleted", run);
    const undo = box.querySelector("button")!;
    expect(box.textContent).toContain("Pip deleted");
    undo.click();
    expect(run).toHaveBeenCalledOnce();
    expect(box.children).toHaveLength(0);
    offerUndo(box, "Rita deleted", run);
    vi.advanceTimersByTime(6000);
    expect(box.children).toHaveLength(0);
    vi.useRealTimers();
  });

  // Why: what cannot be taken back, such as the folder of a character, is
  // removed only then: not before, not twice, and never after an Undo.
  it("says once when an offer can no longer be pressed", () => {
    vi.useFakeTimers();
    const box = document.createElement("div");
    const [undo, gone] = [vi.fn(), vi.fn()];
    offerUndo(box, "Pip deleted", undo, gone);
    vi.advanceTimersByTime(5999);
    expect(gone).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(gone).toHaveBeenCalledOnce();

    offerUndo(box, "Rita deleted", undo, gone);
    const next = vi.fn();
    offerUndo(box, "Gerd deleted", undo, next);
    expect(gone).toHaveBeenCalledTimes(2);
    expect(box.textContent).toContain("Gerd");
    box.querySelector("button")!.click();
    vi.advanceTimersByTime(20_000);
    expect(undo).toHaveBeenCalledOnce();
    expect(next).not.toHaveBeenCalled();
    expect(gone).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  // Why: whoever leaves the page with an Undo still offered meant the delete.
  // What it waits for has to happen then, once, and not a second time.
  it("ends an offer early as if its time were over", () => {
    vi.useFakeTimers();
    const box = document.createElement("div");
    const heard: string[] = [];
    const hear = (what: string) => () => void heard.push(what);
    endOffer(box);
    offerUndo(box, "Deleted", hear("undo"), hear("gone"));
    endOffer(box);
    expect([box.childElementCount, heard]).toEqual([0, ["gone"]]);
    endOffer(box);
    vi.advanceTimersByTime(60_000);
    expect(heard).toEqual(["gone"]);
    vi.useRealTimers();
  });
});
