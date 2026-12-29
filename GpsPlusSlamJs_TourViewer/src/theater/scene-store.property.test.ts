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
import { ledRecording, ledStart, upTo } from "../test-support/led-takes";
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
import type { StoredTake } from "./take-files";

/** What becomes of a take: nobody decides, it is thrown away with its files,
 *  or it comes into the scene and stays, or is taken out, or is purged. Or it
 *  stays, and then the scene's file is spoilt and the scene opened again. */
type Fate = "waits" | "thrown away" | "kept" | "deleted" | "purged" | "spoilt";

interface Act {
  readonly slices: number;
  /** The figure is led: each slice has its way as well. */
  readonly isLed: boolean;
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
const twoSlices =
  (isLed: boolean) =>
  (fate: Fate): Act => ({
    ...{ slices: 2, fate, isLed },
  });
/** The way of the squirrel, a slice for each second. */
const WAY = ledRecording(30).led;
const wayOf = ({ isLed }: Pick<Act, "isLed">, slices: number) =>
  isLed ? upTo(WAY, slices) : undefined;

const act: fc.Arbitrary<Act> = fc.record({
  slices: fc.integer({ min: 1, max: 3 }),
  isLed: fc.boolean(),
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
    for (const [i, one] of acts.entries()) {
      const { slices, fate, isLed } = one;
      const from = { startS: i * 10 };
      const start = isLed ? ledStart(from) : startOf(from);
      const live = await store.begin(start);
      const { takeId } = live;
      const { actorId, startS, againId } = start;
      const take = {
        ...{ takeId, actorId, startS, lengthS: slices, againId },
        ...(isLed && { isLed: true as const }),
      };
      told.takes.push(take);
      told.acts.set(takeId, one);
      for (let n = 0; n < slices; n++) {
        live.add(sliceOf(n), trackOf(n + 1), wayOf(one, n + 1));
      }
      const clocks = { voiceS: null, poseMs: null };
      const way = wayOf(one, slices);
      live.end(slices, clocks, trackOf(slices), undefined, way);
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

/** Each second of voice that is there has the way of its figure, but for the
 *  last one of a take that was cut off, and then that is told. `null`: it was
 *  not led. */
function expectWay(stored: StoredTake | null, seconds: number | null): void {
  if (seconds === null) return expect(stored).not.toHaveProperty("led");
  const { track, isShort } = stored!.led!;
  const framesOf = (s: number): number =>
    s > 0 ? upTo(WAY, s).times.length : 0;
  expect(isShort).toBe(track.times.length < framesOf(seconds));
  const least = framesOf(seconds - (stored!.isWhole ? 0 : 1));
  expect(track.times.length).toBeGreaterThanOrEqual(least);
  track.times.forEach((t, i) => expect(t).toBeCloseTo(WAY.times[i]!, 5));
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
    const { slices, isLed } = told.acts.get(takeId)!;
    const stored = await next.read(takeId);
    expectWay(stored, isLed ? slices : null);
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
    expectWay(stored, told.acts.get(takeId)!.isLed ? lengthS : null);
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
      {
        numRuns: 12,
        examples: [true, false].map((isLed) => [
          EVERY_FATE.map(twoSlices(isLed)),
        ]),
      },
    );
  }, 60_000);

  // Why this test matters: a disk can refuse one file and take the next. The
  // way of a figure must not keep back what was said, at whatever step.
  it("keeps the voice of a led take whose way the disk refuses", async () => {
    const act: Act = { slices: 3, fate: "waits", isLed: true };
    for (const n of [0, 1, 2]) {
      const bed = theaterBed();
      const page = bed.page();
      const scene = await openLast(page);
      const live = await scene.begin(ledStart());
      page.failOf = new RegExp(`write .*led-${n}`);
      for (let i = 0; i < 3; i++) {
        live.add(sliceOf(i), trackOf(i + 1), wayOf(act, i + 1));
        await over();
      }
      const none = { voiceS: null, poseMs: null };
      live.end(3, none, trackOf(3), undefined, wayOf(act, 3));
      // It can be kept, and the person was told.
      await scene.save(live.takeId);
      expect(page.troubles).toEqual(["the disk is full"]);
      await expect(scene.flush()).rejects.toThrow("the disk is full");
      // Here all of it can still be seen.
      expect((await scene.read(live.takeId))!.led!.isShort).toBe(false);
      page.die();

      const next = await openLast(bed.page());
      const stored = (await next.read(live.takeId))!;
      expect(stored).toMatchObject({ isWhole: true, recordedS: 3 });
      expect(await bytesOf(stored.voice)).toEqual(voiceOf(3));
      expect(stored.track).toEqual(trackOf(3));
      const { track, isShort } = stored.led!;
      expect(isShort).toBe(true);
      expect(track.times).toHaveLength(n === 0 ? 0 : upTo(WAY, n).times.length);
    }
  });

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
