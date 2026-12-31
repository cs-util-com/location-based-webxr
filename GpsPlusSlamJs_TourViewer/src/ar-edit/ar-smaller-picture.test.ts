/**
 * Why these tests matter: a phone's picture takes a few hundred megabytes
 * once it is decoded, and decoding it on the page holds up the camera view.
 * It belongs into the Worker; but a phone whose Worker dies or does not start
 * must still get its picture, as it did before there was one.
 */
import { expect, it, vi } from "vitest";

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
