// @vitest-environment jsdom
/**
 * Why these tests matter: without the listeners the browser leaves the page
 * for the dropped file, and with it goes whatever the page was doing.
 */
import { expect, it, vi } from "vitest";

import { attachFileDrop } from "./file-drop.js";

const drag = (type: string, file: File | null): Event => {
  const event = new Event(type, { bubbles: true, cancelable: true });
  const dataTransfer = {
    types: file === null ? ["text/plain"] : ["Files"],
    files: file === null ? [] : [file],
  };
  return Object.assign(event, { dataTransfer });
};

it("takes the file, says while one is held over it, and stops when told", () => {
  const off = new AbortController();
  const [over, take] = [vi.fn(), vi.fn()];
  attachFileDrop({ win: window, over, file: take, signal: off.signal });
  const file = new File(["x"], "walk.zip");
  window.dispatchEvent(drag("dragenter", null));
  expect(over).not.toHaveBeenCalled();
  // Into the page, and from there onto a part of it.
  for (const type of ["dragenter", "dragenter", "dragleave"])
    window.dispatchEvent(drag(type, file));
  expect(over).toHaveBeenLastCalledWith(true);
  const dropped = drag("drop", file);
  window.dispatchEvent(dropped);
  expect(dropped.defaultPrevented).toBe(true);
  expect(over).toHaveBeenLastCalledWith(false);
  expect(take).toHaveBeenCalledExactlyOnceWith(file);
  window.dispatchEvent(drag("drop", null));
  off.abort();
  window.dispatchEvent(drag("drop", file));
  expect(take).toHaveBeenCalledOnce();
});
