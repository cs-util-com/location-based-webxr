/**
 * Why these tests matter: a phone's picture takes a few hundred megabytes
 * once it is decoded, and decoding it on the page holds up the camera view.
 * It belongs into the Worker; but a phone whose Worker dies or does not start
 * must still get its picture, as it did before there was one.
 */
import { expect, it, vi } from "vitest";

import { LOADED_WITHIN_MS } from "../ar-edit-loader.js";
import { smallerPicture } from "./ar-smaller-picture.js";

const picture = new Blob(["x".repeat(100)]);
const small = new Blob(["x".repeat(50)]);
const made = (blob: Blob) => ({ blob });
const kept = { reason: "it moves" };

it("makes a picture smaller in the Worker, and leaves the page alone", async () => {
  const onPage = vi.fn();
  const inWorker = vi.fn(() => Promise.resolve(made(small)));
  expect(await smallerPicture(picture, { inWorker, onPage })).toBe(small);
  expect(inWorker).toHaveBeenCalledExactlyOnceWith(picture);
  expect(onPage).not.toHaveBeenCalled();
});

it("makes it smaller on the page when the Worker fails", async () => {
  const inWorker = () => Promise.reject(new Error("the Worker stopped"));
  const onPage = vi.fn(() => Promise.resolve(made(small)));
  expect(await smallerPicture(picture, { inWorker, onPage })).toBe(small);
  expect(onPage).toHaveBeenCalledExactlyOnceWith(picture);
});

const CLIENT = "../editor/asset-shelf/optimizer-client.js";

/** The Worker's file never comes: it says nothing, not even an error. */
async function stallWorkerFile(asked: () => void): Promise<void> {
  class StalledWorker extends EventTarget {
    postMessage = asked;
    terminate = vi.fn();
  }
  vi.stubGlobal("Worker", StalledWorker);
  await import(CLIENT);
}

/** The code on the page that starts the Worker never comes. */
function stallPageSide(asked: () => void): Promise<void> {
  vi.resetModules();
  vi.doMock(CLIENT, () => {
    asked();
    return new Promise<never>(() => undefined);
  });
  return Promise.resolve();
}

// Why: on a connection that stalls, the code neither comes nor fails. "Add"
// waits for the picture, so nothing else could be added meanwhile. A Worker
// that is only slow must not have its work done twice.
it.each([
  ["the Worker's file", stallWorkerFile],
  ["the Worker's page side", stallPageSide],
])(
  "makes it smaller on the page once %s took too long, and not before",
  async (_what, stall) => {
    let sayAsked = () => undefined as void;
    const asked = new Promise<void>((resolve) => {
      sayAsked = resolve;
    });
    await stall(sayAsked);
    vi.useFakeTimers();
    try {
      const onPage = vi.fn(() => Promise.resolve(made(small)));
      const answer = smallerPicture(picture, { onPage });
      await asked;
      await vi.advanceTimersByTimeAsync(LOADED_WITHIN_MS - 1);
      expect(onPage).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(onPage).toHaveBeenCalledExactlyOnceWith(picture);
      expect(await answer).toBe(small);
    } finally {
      vi.useRealTimers();
      vi.doUnmock(CLIENT);
      vi.resetModules();
      vi.unstubAllGlobals();
    }
  },
);

// Why: no test environment here has a `Worker`, as a browser that refuses one.
it("goes to the page by itself where there is no Worker", async () => {
  vi.stubGlobal("Worker", undefined);
  const onPage = vi.fn(() => Promise.resolve(made(small)));
  expect(await smallerPicture(picture, { onPage })).toBe(small);
  vi.unstubAllGlobals();
});

// Why: a GIF would lose its movement, and a file that hardly shrinks only
// loses quality.
it.each([
  ["it is kept as it is", kept],
  ["it would hardly shrink", made(new Blob(["x".repeat(91)]))],
])("answers null when %s, and does not try again", async (_what, answer) => {
  const onPage = vi.fn();
  const inWorker = () => Promise.resolve(answer);
  expect(await smallerPicture(picture, { inWorker, onPage })).toBeNull();
  expect(onPage).not.toHaveBeenCalled();
});

it("fails when the page cannot read it either", async () => {
  const fails = () => Promise.reject(new Error("no picture"));
  await expect(
    smallerPicture(picture, { inWorker: fails, onPage: fails }),
  ).rejects.toThrow("no picture");
});
