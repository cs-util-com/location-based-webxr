/**
 * Why this test matters: a "no" here means that the page never looks again. A
 * splat of a quarter of an hour would lie in the browser and nobody hear of it.
 */
import { expect, it } from "vitest";

import { keptBed } from "../test-support/kept-stretches-bed.js";
import { settled, visit } from "../test-support/live-visit-bed.js";
import { hasStoredRun, RUN_NAMESPACE } from "./stored-run.js";

it("sees a run that is stored, and nothing once it was saved", async () => {
  const bed = keptBed(RUN_NAMESPACE);
  const has = () => hasStoredRun(bed.tab().nav);
  expect(await has()).toBe(false);
  const v = await settled(visit(bed));
  await v.open("walk.zip");
  await v.splat(500);
  expect(await has()).toBe(true);
  await v.end();
  v.run.saved();
  await v.dies();
  expect(await has()).toBe(false);
});

it("says yes where the storage does not answer, no where there is none", async () => {
  const { nav } = keptBed(RUN_NAMESPACE).tab();
  // The folder opens, and then its list fails.
  const folder = {
    getDirectoryHandle: () => Promise.resolve(folder),
    keys: () => {
      throw new Error("busy");
    },
    entries: () => {
      throw new Error("busy");
    },
    values: () => {
      throw new Error("busy");
    },
  } as unknown as FileSystemDirectoryHandle;
  const storage = { getDirectory: () => Promise.resolve(folder) };
  expect(await hasStoredRun({ locks: nav.locks, storage })).toBe(true);
  expect(await hasStoredRun({ locks: nav.locks })).toBe(false);
});
