/**
 * Why these tests matter: a phone can be switched off between any two writes
 * of a recording. These run a made-up evening once for every such moment,
 * end it there, and ask what another page finds.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  NEW_SCENE,
  theaterDocumentReducer as reduce,
  type NewTake,
  type TheaterScene,
} from "../theater-document";
import {
  bytesOf,
  openLast,
  sliceOf,
  startOf,
  theaterBed,
  trackOf,
  voiceOf,
  withTake,
  type TheaterPage,
} from "../test-support/theater-bed";

/** What becomes of a take: nobody decides, it is thrown away with its files,
 *  or it comes into the scene and stays, or is taken out, or is purged. Or it
 *  stays, and then the scene's file is spoilt and the scene opened again. */
type Fate = "waits" | "thrown away" | "kept" | "deleted" | "purged" | "spoilt";

interface Act {
  readonly slices: number;
  readonly fate: Fate;
}

/** What the page was told is done, by the take. */
interface Told {
  readonly takes: NewTake[];
  readonly acts: Map<string, Act>;
  readonly kept: Set<string>;
  readonly deleted: Set<string>;
  readonly purged: Set<string>;
  /** What the scene's file was spoilt with. */
  readonly spoilt: string[];
}

const EVERY_FATE: readonly Fate[] = [
  "waits",
  "thrown away",
  "kept",
  "deleted",
  "purged",
  "spoilt",
  "waits",
];
const twoSlices = (fate: Fate): Act => ({ slices: 2, fate });

const act: fc.Arbitrary<Act> = fc.record({
  slices: fc.integer({ min: 1, max: 3 }),
  fate: fc.constantFrom(...EVERY_FATE),
});

/** Lets what is on its way to the disk end. */
async function over(): Promise<void> {
  for (let i = 0; i < 20; i++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

/** An evening, up to its end or the page's. */
async function playedBy(
  { disk }: Pick<ReturnType<typeof theaterBed>, "disk">,
  page: TheaterPage,
  acts: readonly Act[],
): Promise<Told> {
  const told: Told = {
    takes: [],
    acts: new Map(),
    kept: new Set(),
    deleted: new Set(),
    purged: new Set(),
    spoilt: [],
  };
  try {
    let store = await openLast(page);
    let scene: TheaterScene = store.scene;
    for (const [i, { slices, fate }] of acts.entries()) {
      const start = startOf({ startS: i * 10 });
      const live = await store.begin(start);
      const { takeId } = live;
      const { actorId, startS, againId } = start;
      const take = { takeId, actorId, startS, lengthS: slices, againId };
      told.takes.push(take);
      told.acts.set(takeId, { slices, fate });
      for (let n = 0; n < slices; n++) live.add(sliceOf(n), trackOf(n + 1));
      live.end(slices, { voiceS: null, poseMs: null }, trackOf(slices));
      await store.save(takeId);
      const purge = async (): Promise<void> => {
        const document = { ...reduce(undefined, { type: "" }), scene };
        const { gone } = await store.purge(() => document, [takeId]);
        for (const id of gone) told.purged.add(id);
      };
      if (fate === "waits") continue;
      if (fate === "thrown away") {
        await purge();
        continue;
      }
      await store.saveScene(withTake(scene, take));
      if (fate === "kept" || fate === "spoilt") {
        scene = withTake(scene, take);
        told.kept.add(takeId);
        if (fate === "kept") continue;
        await store.leave();
        const text = `no scene ${i}`;
        await disk.write(`${store.sceneId}/play.json`, text);
        // No scene says any more what was kept or deleted.
        told.kept.clear();
        told.deleted.clear();
        told.spoilt.push(text);
        store = await openLast(page);
        scene = store.scene;
        continue;
      }
      const deleted = withTake(scene, take, "deleted");
      await store.saveScene(deleted);
      told.deleted.add(takeId);
      if (fate === "deleted") {
        scene = deleted;
        continue;
      }
      await purge();
      await store.saveScene(scene);
    }
  } catch (e) {
    expect(String(e)).toContain("the page is gone");
  }
  await over();
  return told;
}

/** How many slices of `takeId` are on the disk after `steps`; none when it has
 *  no start there or its deletion had begun. */
function slicesAfter(steps: readonly string[], takeId: string): number {
  const ofTake = steps.filter((step) => step.includes(takeId));
  const isStarted = ofTake.some((s) => /^write .*take-start\.json$/.test(s));
  const isGoing = ofTake.some((s) => s.startsWith("remove"));
  if (!isStarted || isGoing) return 0;
  return ofTake.filter((s) => /^write .*voice-\d+/.test(s)).length;
}

/** What the next page has to find of an evening that was cut off. */
async function expectNothingLost(
  { disk }: Pick<ReturnType<typeof theaterBed>, "disk">,
  page: TheaterPage,
  told: Told,
  steps: readonly string[],
): Promise<void> {
  const next = await openLast(page);
  const named = new Map(next.scene.takes.map((t) => [t.takeId, t.status]));
  for (const takeId of told.kept) expect(named.get(takeId)).toBe("kept");
  for (const takeId of [...told.deleted, ...told.purged]) {
    expect(named.get(takeId)).not.toBe("kept");
  }
  const { files } = await disk.list(next.sceneId);
  const aside = files.filter((name) => name.startsWith("scene-refused-"));
  const texts = await Promise.all(
    aside.map(async (name) =>
      (await disk.read(`${next.sceneId}/${name}`))?.text(),
    ),
  );
  for (const text of told.spoilt) expect(texts).toContain(text);
  // Of what the page wrote itself nothing is put aside, whatever was purged.
  expect(["", ...told.spoilt]).toEqual(expect.arrayContaining(texts));
  for (const [takeId, status] of named) {
    if (status !== "kept") continue;
    const { slices } = told.acts.get(takeId)!;
    const stored = await next.read(takeId);
    expect(stored).toMatchObject({ isWhole: true, track: trackOf(slices) });
    expect(await bytesOf(stored!.voice)).toEqual(voiceOf(slices));
  }
  // Exactly those that have a voice, no scene and no deletion. One whose
  // start was written as the page died has no voice yet.
  const offered = told.takes
    .filter(({ takeId }) => !named.has(takeId))
    .map((take) => ({ ...take, lengthS: slicesAfter(steps, take.takeId) }))
    .filter(({ lengthS }) => lengthS > 0);
  expect(next.found).toEqual(offered);
  for (const { takeId, lengthS } of next.found) {
    const stored = await next.read(takeId);
    expect(await bytesOf(stored!.voice)).toEqual(voiceOf(lengthS));
    // The movement is written first, so there can be more of it.
    const { times } = stored!.track;
    expect(times.length).toBeGreaterThanOrEqual(trackOf(lengthS).times.length);
  }
  for (const takeId of told.purged) expect(await next.read(takeId)).toBeNull();
}

describe("a page that is gone at any moment", () => {
  it("leaves every kept take whole and offers the rest as far as it was written", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(act, { minLength: 1, maxLength: 3, size: "max" }),
        async (acts) => {
          const complete = theaterBed();
          const whole = complete.page();
          await playedBy(complete, whole, acts);
          for (let dieAt = 0; dieAt <= whole.steps.length; dieAt++) {
            const bed = theaterBed();
            const page = bed.page();
            page.dieAt = dieAt;
            const told = await playedBy(bed, page, acts);
            page.die();

            expect(page.steps).toHaveLength(dieAt);
            await expectNothingLost(bed, bed.page(), told, page.steps);
          }
        },
      ),
      // First an evening in which each of them happens.
      { numRuns: 12, examples: [[EVERY_FATE.map(twoSlices)]] },
    );
  }, 60_000);

  // Why this test matters: the second page can be gone as well, while it
  // closes what the first one left.
  it("loses nothing more when the next page is gone too", async () => {
    for (let dieAt = 0; dieAt <= 6; dieAt++) {
      const bed = theaterBed();
      const first = bed.page();
      const scene = await openLast(first);
      const live = await scene.begin(startOf());
      for (let n = 0; n < 2; n++) live.add(sliceOf(n), trackOf(n + 1));
      await over();
      first.die();

      const second = bed.page();
      second.dieAt = dieAt;
      const again = await openLast(second);
      const [take] = again.found;
      const isKept = await again
        .save(take!.takeId)
        .then(() => again.saveScene(withTake(again.scene, take!)))
        .then(
          () => true,
          () => false,
        );
      // Two steps for the end of the take, one for the scene's file.
      expect(isKept).toBe(dieAt >= 3);
      second.die();

      const third = await openLast(bed.page());
      expect(third.scene.takes.length + third.found.length).toBe(1);
      const stored = await third.read(take!.takeId);
      expect(await bytesOf(stored!.voice)).toEqual(voiceOf(2));
      expect(stored?.recordedS).toBe(2);
    }
  });
});

const takes = fc.array(
  fc.record({
    actorId: fc.constantFrom(...NEW_SCENE.actors.map((a) => a.actorId)),
    // Each in its own hundred seconds: kept takes do not overlap.
    startS: fc.double({ min: 0, max: 50, noNaN: true }),
    lengthS: fc.double({ min: 0.3, max: 50, noNaN: true }),
    againId: fc.option(fc.stringMatching(/^[a-z0-9_-]{1,12}$/)),
    status: fc.constantFrom("kept", "dropped", "replaced", "deleted"),
  }),
  { maxLength: 8, size: "max" },
);

describe("a scene", () => {
  // Why this test matters: the choices of an evening are in this one file.
  it("is read back as it was written last", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(takes, { minLength: 1, maxLength: 4 }),
        async (versions) => {
          const bed = theaterBed();
          const page = bed.page();
          const store = await openLast(page);
          const scenes = versions.map((some): TheaterScene => ({
            ...NEW_SCENE,
            takes: some.map((take, i) => ({
              ...take,
              takeId: `take-${i}`,
              startS: take.startS + i * 100,
            })),
          }));
          await Promise.all(scenes.map((scene) => store.saveScene(scene)));
          page.die();
          const { scene } = await openLast(bed.page());
          expect(scene).toEqual(JSON.parse(JSON.stringify(scenes.at(-1))));
        },
      ),
      { numRuns: 50 },
    );
  });
});
