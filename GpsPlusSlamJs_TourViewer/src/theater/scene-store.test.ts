/**
 * Why these tests matter: this code holds a person's voice and movement,
 * acted once. Whatever ends the page, what was recorded has to come back,
 * and what was deleted has to stay away.
 */
import { describe, expect, it } from "vitest";
import {
  NEW_SCENE,
  theaterDocumentActions as act,
  theaterDocumentReducer as reduce,
  type TheaterDocumentState,
  type TheaterScene,
} from "../theater-document";
import { playText } from "./play-file";
import {
  bytesOf,
  logged,
  openLast,
  playedOf,
  record,
  sliceOf,
  startOf,
  storedScene,
  theaterBed,
  trackOf,
  voiceOf,
  withTake,
} from "../test-support/theater-bed";

const NO_CLOCKS = { voiceS: null, poseMs: null };
const EMPTY: TheaterDocumentState = reduce(undefined, { type: "" });
const documentOf = (
  scene: TheaterDocumentState["scene"],
): TheaterDocumentState => ({ ...EMPTY, scene });

/** Lets every write that can go on go on. */
const settle = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 0));

/** The steps without the scene's own folder in their paths. */
const within = (sceneId: string, steps: readonly string[]): string[] =>
  steps.map((step) => step.replace(`${sceneId}/`, ""));

describe("a take", () => {
  // Why this test matters: this is what a person comes back for.
  it("is read back as it was recorded, on another day", async () => {
    const bed = theaterBed();
    const first = bed.page();
    const scene = await openLast(first);
    const take = await record(scene, 3);
    await scene.save(take.takeId);
    await scene.saveScene(withTake(scene.scene, take));
    first.die();

    const again = await openLast(bed.page());
    expect(again.scene.takes).toEqual([{ ...take, status: "kept" }]);
    expect(again.found).toEqual([]);
    const stored = await again.read(take.takeId);
    expect(stored).toMatchObject({ isWhole: true, recordedS: 3 });
    expect(stored?.start).toEqual(startOf());
    expect(stored?.track).toEqual(trackOf(3));
    expect(stored?.voice.type).toBe("audio/webm;codecs=opus");
    expect(await bytesOf(stored!.voice)).toEqual(voiceOf(3));
  });

  // Why this test matters: a slice of voice without its movement, or an end
  // before the last slice, would be taken for a whole take after a crash.
  it("is written in order: its start, each movement and voice, its end", async () => {
    const page = theaterBed().page();
    const scene = await openLast(page);
    page.steps.length = 0;
    const { takeId } = await record(scene, 2);
    await scene.save(takeId);
    const written = within(scene.sceneId, page.steps)
      .filter((step) => step.startsWith("write"))
      .map((step) => step.replace(`write ${takeId}/`, ""));
    expect(written).toEqual([
      "take-start.json",
      "pose-0.f32",
      "voice-0.webm",
      "pose-1.f32",
      "voice-1.webm",
      "take.json",
    ]);
  });

  // Why this test matters: without its start on the disk a take that is cut
  // off belongs to nobody.
  it("does not begin before its start is written", async () => {
    const page = theaterBed().page();
    const scene = await openLast(page);
    page.holdOf = /write .*take-start/;
    let hasBegun = false;
    const beginning = scene.begin(startOf()).then(() => (hasBegun = true));
    await settle();
    expect(hasBegun).toBe(false);
    page.release();
    await beginning;
    expect(hasBegun).toBe(true);
  });

  // Why this test matters: a person who acts for a full disk acts in vain,
  // and the empty folder would be a take without a voice next time.
  it("does not begin on a full disk, and leaves nothing behind", async () => {
    const bed = theaterBed();
    const page = bed.page();
    const scene = await openLast(page);
    page.failOf = /write .*take-start/;
    await expect(scene.begin(startOf())).rejects.toThrow("the disk is full");
    expect(page.troubles).toEqual(["the disk is full", null]);
    expect((await bed.disk.list(scene.sceneId)).folders).toEqual([]);
    await scene.leave();
  });

  // Why this test matters: the review plays the take right after the stop,
  // when its files are still on their way.
  it("can be played before it is on the disk", async () => {
    const page = theaterBed().page();
    const scene = await openLast(page);
    page.holdOf = /create .*pose-0/;
    const { takeId } = await record(scene, 2);
    const played = { isWhole: true, lengthS: 2, voice: voiceOf(2), frames: 9 };
    expect(await playedOf(await scene.read(takeId))).toEqual(played);
    page.release();
    await scene.save(takeId);
    expect(await playedOf(await scene.read(takeId))).toEqual(played);
  });

  // Why this test matters: a recorder gives an empty slice when it stops. As
  // a file it would be a hole, and the voice after it would be lost.
  it("has no file for a slice without a sound, and keeps its movement", async () => {
    const bed = theaterBed();
    const page = bed.page();
    const scene = await openLast(page);
    const live = await scene.begin(startOf());
    live.add(sliceOf(0), trackOf(1));
    live.add(new Blob([]), trackOf(2));
    live.add(sliceOf(1), trackOf(3));
    await settle();
    page.die();
    const { found, read } = await openLast(bed.page());
    expect(found).toMatchObject([{ takeId: live.takeId, lengthS: 3 }]);
    expect(await playedOf(await read(live.takeId))).toMatchObject({
      voice: voiceOf(2),
      frames: 13,
    });
  });

  // Why this test matters: a page that is closed hears of the end before the
  // recorder has given its last second.
  it("takes a slice that comes after its end", async () => {
    const page = theaterBed().page();
    const scene = await openLast(page);
    const live = await scene.begin(startOf());
    live.add(sliceOf(0), trackOf(1));
    live.end(2, NO_CLOCKS, trackOf(1));
    await settle();
    live.add(sliceOf(1), trackOf(2));
    await scene.save(live.takeId);
    expect(await playedOf(await scene.read(live.takeId))).toEqual({
      isWhole: true,
      lengthS: 2,
      voice: voiceOf(2),
      frames: 9,
    });
  });

  // Why this test matters: a take whose length is no number cannot be stored
  // in a scene, and the log has to say what the clock did.
  it.each([NaN, Infinity, -2])(
    "has the length of its track when the clock says %s, and it is logged",
    async (lengthS) => {
      const page = theaterBed().page();
      const scene = await openLast(page);
      const live = await scene.begin(startOf());
      live.add(sliceOf(0), trackOf(1));
      expect(live.end(lengthS, NO_CLOCKS, trackOf(3))).toBe(3);
      await scene.save(live.takeId);
      expect((await scene.read(live.takeId))?.recordedS).toBe(3);
      expect(logged(page, "clock broken")).toEqual([
        {
          kind: "clock broken",
          takeId: live.takeId,
          lengthS: String(lengthS),
        },
      ]);
    },
  );

  // Why this test matters: a phone call stops the clock of the sound and not
  // the recorder. A minute of acting would play for 0.3 seconds, for ever.
  // Any limit from half a second to five tells these two groups apart.
  it.each([0.5, 1, 5])(
    "has the length of its track when the clock stood still, with slices of %s s",
    async (sliceS) => {
      const page = theaterBed().page();
      const scene = await openLast(page);
      const lengthOf = async (clockS: number, trackS: number) => {
        const live = await scene.begin(startOf({ sliceS }));
        live.add(sliceOf(0), trackOf(trackS));
        return live.end(clockS, NO_CLOCKS, trackOf(trackS));
      };
      for (const stoodAtS of [0, 1, 20]) {
        expect(await lengthOf(stoodAtS, 60)).toBe(60);
      }
      expect(logged(page, "clock broken")).toHaveLength(3);
      // The last frame and the last sound are never at the same moment, and
      // the phone may be lost for as long as it likes.
      expect(await lengthOf(59.7, 60)).toBe(59.7);
      expect(await lengthOf(60.3, 60)).toBe(60.3);
      expect(await lengthOf(60, 2)).toBe(60);
      expect(logged(page, "clock broken")).toHaveLength(3);
    },
  );

  // Why this test matters: a slice is what the recorder and the track may be
  // apart at the end. One frame more is a clock that stood still.
  it("may be shorter than its track by one slice and no more", async () => {
    const scene = await openLast(theaterBed().page());
    for (const [clockS, lengthS] of [
      [7, 7],
      [6.99, 8],
    ] as const) {
      const live = await scene.begin(startOf());
      live.add(sliceOf(0), trackOf(8));
      expect(live.end(clockS, NO_CLOCKS, trackOf(8))).toBe(lengthS);
    }
  });

  // Why this test matters: a stop and the end of AR come together. The second
  // must not change the take or write it again.
  it("ends once", async () => {
    const page = theaterBed().page();
    const scene = await openLast(page);
    const live = await scene.begin(startOf());
    live.add(sliceOf(0), trackOf(1));
    expect(live.end(1, NO_CLOCKS, trackOf(1))).toBe(1);
    expect(live.end(7, NO_CLOCKS, trackOf(1))).toBe(1);
    await scene.save(live.takeId);
    expect((await scene.read(live.takeId))?.recordedS).toBe(1);
    expect(logged(page, "take stopped")).toHaveLength(1);
  });

  // Why this test matters: the drift between the clocks is what the log is
  // read for when a voice does not fit its figure.
  it("logs its start and its stop on both clocks", async () => {
    const page = theaterBed().page();
    const scene = await openLast(page);
    const live = await scene.begin(startOf());
    live.add(sliceOf(0), trackOf(2));
    live.end(2, { voiceS: 14.75, poseMs: 62_000 }, trackOf(2));
    expect(logged(page, "take started")).toMatchObject([
      { takeId: live.takeId, voiceS: 12.5, poseMs: 60_000, sliceS: 1 },
    ]);
    expect(logged(page, "take stopped")).toMatchObject([
      { voiceS: 14.75, poseMs: 62_000, clockDriftS: 0.25, poseSpanS: 2 },
    ]);
  });
});

describe("a take that nobody acts", () => {
  // Why this test matters: AR can end while the start is written. A take
  // that nobody holds would keep the scene from ever being closed, and the next
  // page would find an empty folder.
  it("is called off and leaves nothing behind", async () => {
    const bed = theaterBed();
    const page = bed.page();
    const scene = await openLast(page);
    const live = await scene.begin(startOf());
    await expect(scene.leave()).rejects.toThrow("still runs");
    await live.cancel();
    expect((await bed.disk.list(scene.sceneId)).folders).toEqual([]);
    // What the recorder still gives makes no folder anew.
    live.add(sliceOf(0), trackOf(1));
    live.end(1, NO_CLOCKS, trackOf(1));
    await settle();
    expect((await bed.disk.list(scene.sceneId)).folders).toEqual([]);
    expect(await scene.read(live.takeId)).toBeNull();
    expect(logged(page, "take cancelled")).toEqual([
      { kind: "take cancelled", takeId: live.takeId },
    ]);
    expect(logged(page, "take stopped")).toEqual([]);
    await scene.leave();
  });

  // Why this test matters: calling off deletes. A voice is only ever deleted
  // by a person.
  it("is not called off once it has a voice", async () => {
    const scene = await openLast(theaterBed().page());
    const live = await scene.begin(startOf());
    live.add(sliceOf(0), trackOf(1));
    await expect(live.cancel()).rejects.toThrow("has a voice");
    live.end(1, NO_CLOCKS, trackOf(1));
    await scene.save(live.takeId);
    expect(await playedOf(await scene.read(live.takeId))).toMatchObject({
      voice: voiceOf(1),
    });
  });

  // Why this test matters: the page has nothing to do about it, and the scene
  // must not stay open for an empty folder.
  it("is no reason to keep the scene open when its folder stays", async () => {
    const bed = theaterBed();
    const page = bed.page();
    const scene = await openLast(page);
    const live = await scene.begin(startOf());
    page.failOf = /^remove/;
    await live.cancel();
    await scene.leave();
    const { found, unusable } = await openLast(bed.page());
    expect(found).toEqual([]);
    expect(unusable).toEqual([{ takeId: live.takeId, reason: "empty" }]);
  });
});

describe("saving a take", () => {
  // Why this test matters: a second tap on Keep, or an answer that came too
  // late, asks again. It must not write the take twice or fail.
  it("joins a save that runs, and is done at once after it", async () => {
    const page = theaterBed().page();
    const scene = await openLast(page);
    page.holdOf = /write .*take\.json/;
    const { takeId } = await record(scene, 1);
    const saves = [scene.save(takeId), scene.save(takeId)];
    await settle();
    page.release();
    await Promise.all(saves);
    await scene.save(takeId);
    const ends = page.steps.filter((step) => /write .*take\.json/.test(step));
    expect(ends).toHaveLength(1);
  });

  // Why this test matters: a take that is not there, or that still runs, is
  // not saved, and the person must not read that it is.
  it("is refused for a take that is not there or still runs", async () => {
    const scene = await openLast(theaterBed().page());
    await expect(scene.save("nobody")).rejects.toThrow("no such take");
    const live = await scene.begin(startOf());
    await expect(scene.save(live.takeId)).rejects.toThrow("still runs");
  });

  // Why this test matters: a take that is offered after a crash is kept like
  // any other, and must not be offered once more.
  it("closes a take that was cut off", async () => {
    const bed = theaterBed();
    const first = bed.page();
    const live = await (await openLast(first)).begin(startOf());
    live.add(sliceOf(0), trackOf(1));
    await settle();
    first.die();

    const second = bed.page();
    const scene = await openLast(second);
    expect((await scene.read(live.takeId))?.isWhole).toBe(false);
    await Promise.all([scene.save(live.takeId), scene.save(live.takeId)]);
    await scene.save(live.takeId);
    const ends = second.steps.filter((step) => /write .*take\.json/.test(step));
    expect(ends).toHaveLength(1);
    expect((await scene.read(live.takeId))?.isWhole).toBe(true);
    second.die();
    const third = await openLast(bed.page());
    expect(third.found).toMatchObject([{ takeId: live.takeId, lengthS: 1 }]);
    // Whole now, but no scene has it: it is offered until it is decided.
    await third.save(live.takeId);
  });
});

describe("a disk that is full during a take", () => {
  async function filled() {
    const bed = theaterBed();
    const page = bed.page();
    const scene = await openLast(page);
    const live = await scene.begin(startOf());
    live.add(sliceOf(0), trackOf(1));
    await settle();
    page.failOf = /write .*(pose|voice|take)/;
    live.add(sliceOf(1), trackOf(2));
    await settle();
    live.add(sliceOf(2), trackOf(3));
    await settle();
    return { bed, page, scene, live };
  }

  // Why this test matters: the person has to know while there is still time,
  // but once, not every second.
  it("is told and logged once, and the take goes on", async () => {
    const { page, scene, live } = await filled();
    expect(page.troubles).toEqual(["the disk is full"]);
    expect(logged(page, "write failed")).toEqual([
      {
        kind: "write failed",
        file: `${scene.sceneId}/${live.takeId}/pose-1.f32`,
        name: "QuotaExceededError",
        message: "the disk is full",
      },
    ]);
    live.end(3, NO_CLOCKS, trackOf(3));
    await expect(scene.save(live.takeId)).rejects.toThrow("the disk is full");
    expect(await playedOf(await scene.read(live.takeId))).toEqual({
      isWhole: true,
      lengthS: 3,
      voice: voiceOf(3),
      frames: 13,
    });
  });

  // Why this test matters: a page that let go of the scene now would lose
  // what only it has.
  it("keeps the scene from being closed", async () => {
    const { bed, scene, live } = await filled();
    await expect(scene.leave()).rejects.toThrow("still runs");
    live.end(3, NO_CLOCKS, trackOf(3));
    await expect(scene.leave()).rejects.toThrow("the disk is full");
    expect(await bed.page().store.openLast()).toBe("busy");
  });

  // Why this test matters: the scene's file is small and holds every choice.
  // It may still fit where a voice no longer does.
  it("keeps nothing else of the scene from being written", async () => {
    const { bed, page, scene, live } = await filled();
    live.end(3, NO_CLOCKS, trackOf(3));
    page.failOf = /write .*(pose|voice|take\.json)/;
    const other = await record(scene, 1, { startS: 20 });
    const wanted = withTake(scene.scene, other);
    await settle();
    page.failOf = /write/;
    await expect(scene.saveScene(wanted)).rejects.toThrow("the disk is full");
    await expect(scene.saveLog("the log")).rejects.toThrow("the disk is full");
    page.steps.length = 0;
    // Room for the small ones and for the other take.
    page.failOf = new RegExp(`write .*${live.takeId}/`);
    await expect(scene.flush()).rejects.toThrow("the disk is full");
    const [first] = page.steps.filter((step) => step.startsWith("write"));
    expect(first).toBe(`write ${scene.sceneId}/play.json`);
    const at = (name: string) => bed.disk.read(`${scene.sceneId}/${name}`);
    expect(await storedScene(bed.disk, scene.sceneId)).toEqual(wanted);
    expect(await (await at("log.json"))?.text()).toBe("the log");
    expect(await at(`${other.takeId}/take.json`)).not.toBeNull();
  });

  // Why this test matters: the recording is still in the page. It is on the
  // disk as soon as there is room, in order and without a hole.
  it("is made up for when there is room again", async () => {
    const { bed, page, scene, live } = await filled();
    page.failOf = null;
    live.add(sliceOf(3), trackOf(4));
    live.end(4, NO_CLOCKS, trackOf(4));
    await scene.save(live.takeId);
    expect(page.troubles).toEqual(["the disk is full", null]);
    await scene.leave();
    const again = await openLast(bed.page());
    expect(await playedOf(await again.read(live.takeId))).toEqual({
      isWhole: true,
      lengthS: 4,
      voice: voiceOf(4),
      frames: 17,
    });
  });

  // Why this test matters: when there is never room again the zip is the only
  // way out for the take.
  it("does not keep the take from being handed over", async () => {
    const { scene, live } = await filled();
    live.end(3, NO_CLOCKS, trackOf(3));
    const files = await scene.takeFiles(new Set());
    const voice = files.filter(({ path }) => path.includes("voice"));
    expect(voice.map(({ path }) => path)).toEqual(
      [0, 1, 2].map((n) => `${live.takeId}/voice-${n}.webm`),
    );
    const bytes = await Promise.all(voice.map(({ data }) => bytesOf(data)));
    expect(bytes.flat()).toEqual(voiceOf(3));
    expect(files.at(-1)?.path).toBe(`${live.takeId}/take.json`);
  });
});

describe("a take that was cut off", () => {
  // Why this test matters: its length alone is no use. Without its actor, its
  // start and its place it could not be put back into the scene.
  it("comes back with everything that places it", async () => {
    const bed = theaterBed();
    const page = bed.page();
    const start = startOf({ actorId: "squirrel", startS: 7.5 });
    const live = await (await openLast(page)).begin(start);
    for (let n = 0; n < 4; n++) live.add(sliceOf(n), trackOf(n + 1));
    await settle();
    page.die();

    const next = bed.page();
    const scene = await openLast(next);
    expect(scene.found).toEqual([
      {
        takeId: live.takeId,
        actorId: "squirrel",
        startS: 7.5,
        lengthS: 4,
        againId: null,
      },
    ]);
    const stored = await scene.read(live.takeId);
    expect(stored?.start).toEqual(start);
    expect(stored?.isWhole).toBe(false);
    expect(logged(next, "take found")).toEqual([
      {
        kind: "take found",
        takeId: live.takeId,
        isWhole: false,
        lengthS: 4,
        voiceChunks: 4,
        poseChunks: 4,
      },
    ]);
  });

  // Why this test matters: a page that is closed while a take goes on from
  // another one leaves only this folder. Offered as an ordinary take it would
  // stand elsewhere, and take the older one out of the scene.
  it("still goes on from the one it was made for", async () => {
    const bed = theaterBed();
    const page = bed.page();
    const store = await openLast(page);
    const older = await record(store, 4, { startS: 2 });
    await store.save(older.takeId);
    await store.saveScene(withTake(store.scene, older));
    const start = startOf({ startS: 4, continuesId: older.takeId });
    const live = await store.begin(start);
    const joint = { shift: [1, 0, 2], turn: 0.5, around: [3, 4] } as const;
    live.acted({ stand: start.stand, clocks: start.clocks, joint });
    live.add(sliceOf(0), trackOf(1));
    await settle();
    page.die();
    const { found } = await openLast(bed.page());
    expect(found).toEqual([
      {
        takeId: live.takeId,
        actorId: "king",
        startS: 4,
        lengthS: 1,
        againId: null,
        continuesId: older.takeId,
        joint,
      },
    ]);
  });

  // Why this test matters: a sound file can be cut at the end, but not in the
  // middle. What is after a hole cannot be played, and what is before it can.
  it.each([
    ["whose last slice is empty", "voice-3.webm", "empty", 3],
    ["with a slice missing in the middle", "voice-1.webm", "gone", 1],
    ["with an empty slice in the middle", "voice-2.webm", "empty", 2],
  ])("%s ends there", async (_name, file, how, slices) => {
    const bed = theaterBed();
    const page = bed.page();
    const { sceneId, begin } = await openLast(page);
    const live = await begin(startOf());
    for (let n = 0; n < 4; n++) live.add(sliceOf(n), trackOf(n + 1));
    await settle();
    page.die();
    const path = `${sceneId}/${live.takeId}/${file}`;
    if (how === "gone") await bed.disk.remove(path);
    else await bed.disk.write(path, "");

    const scene = await openLast(bed.page());
    expect(scene.found).toMatchObject([{ lengthS: slices }]);
    const stored = await scene.read(live.takeId);
    expect(await bytesOf(stored!.voice)).toEqual(voiceOf(slices));
    // What is behind the hole stays on the disk.
    const { files } = await bed.disk.list(`${sceneId}/${live.takeId}`);
    expect(files).toContain("voice-3.webm");
  });

  // Why this test matters: a take that can never be played would be asked
  // about at every start.
  it("is not offered without a voice or a start, but stays on the disk", async () => {
    const bed = theaterBed();
    const page = bed.page();
    const first = await openLast(page);
    const mute = await first.begin(startOf());
    mute.add(new Blob([]), trackOf(1));
    const torn = await first.begin(startOf());
    torn.add(sliceOf(0), trackOf(1));
    const stranger = await first.begin(startOf({ actorId: "nobody" }));
    stranger.add(sliceOf(0), trackOf(1));
    await settle();
    page.die();
    const at = `${first.sceneId}/${torn.takeId}/take-start.json`;
    await bed.disk.write(at, '{"version":1,"actorId":"ki');

    const next = bed.page();
    const scene = await openLast(next);
    expect(scene.found).toEqual([]);
    const ids = [stranger.takeId, torn.takeId, mute.takeId];
    expect(scene.unusable).toEqual([
      { takeId: mute.takeId, reason: "empty" },
      { takeId: torn.takeId, reason: "foreign" },
      { takeId: stranger.takeId, reason: "foreign" },
    ]);
    const entries = logged(next, "take unusable");
    expect(entries.map(({ reason, detail }) => [reason, detail])).toEqual([
      ["empty", "no voice"],
      ["foreign", "no start"],
      ["foreign", "not a take of this scene"],
    ]);
    const { folders } = await bed.disk.list(first.sceneId);
    expect([...folders].sort()).toEqual([...ids].sort());
  });

  // Why this test matters: `empty` is what a page may delete without asking.
  // Everything else in a folder may be somebody's voice, also where only a
  // later version of the page can play it.
  it.each<[string, Record<string, string | null>, string]>([
    [
      "nothing in it",
      { "take-start.json": null, "voice-0.webm": null },
      "empty",
    ],
    [
      "a start that was made and never written",
      { "take-start.json": "", "voice-0.webm": null },
      "empty",
    ],
    ["a start and no voice", { "voice-0.webm": null }, "empty"],
    [
      "a start and a slice that was made and never written",
      { "voice-0.webm": "" },
      "empty",
    ],
    [
      "what a browser left of a write",
      { "voice-0.webm": null, "voice-0.webm.crswap": "abc" },
      "empty",
    ],
    // Its start is the first file that is deleted, and nothing else does it.
    ["a deletion that was not finished", { "take-start.json": null }, "empty"],
    [
      "a start that was never written, and a voice",
      { "take-start.json": "" },
      "foreign",
    ],
    [
      "a start of a later version",
      { "take-start.json": '{"version":2}', "voice-0.webm": null },
      "foreign",
    ],
    [
      "a file of a later version",
      { "take-start.json": null, "begin.json": "{}" },
      "foreign",
    ],
    [
      "a voice whose first slice is gone",
      { "voice-0.webm": null, "voice-1.webm": "abc" },
      "foreign",
    ],
  ])("with %s is told apart", async (_name, files, reason) => {
    const bed = theaterBed();
    const page = bed.page();
    const first = await openLast(page);
    const { takeId } = await first.begin(startOf());
    page.die();
    const folder = `${first.sceneId}/${takeId}`;
    for (const [name, text] of Object.entries({
      "voice-0.webm": "abc",
      ...files,
    })) {
      if (text === null) await bed.disk.remove(`${folder}/${name}`);
      else await bed.disk.write(`${folder}/${name}`, text);
    }
    const scene = await openLast(bed.page());
    expect(scene.found).toEqual([]);
    expect(scene.unusable).toEqual([{ takeId, reason }]);
  });

  // Why this test matters: one bad file must not take the others with it. Its
  // own take is not offered as a shorter one: the disk may give it later.
  it("does not keep the next one from being offered when it cannot be read", async () => {
    const bed = theaterBed();
    const page = bed.page();
    const first = await openLast(page);
    const good = await record(first, 1);
    const bad = await record(first, 2);
    await Promise.all([first.save(good.takeId), first.save(bad.takeId)]);
    page.die();
    const next = bed.page();
    next.unreadable = new RegExp(`${bad.takeId}/voice-1`);
    const scene = await openLast(next);
    expect(scene.found.map(({ takeId }) => takeId)).toEqual([good.takeId]);
    expect(scene.unusable).toEqual([
      { takeId: bad.takeId, reason: "unreadable" },
    ]);
    expect(logged(next, "take unusable")).toMatchObject([
      { reason: "unreadable", detail: "bad sector" },
    ]);
  });

  // Why this test matters: a take that goes on from another finds that one only
  // when it was offered before, and a take the scene has needs no question.
  it("is offered oldest first; one the scene names is passed over in silence", async () => {
    const bed = theaterBed();
    const page = bed.page();
    const first = await openLast(page);
    const takes = [];
    for (let i = 0; i < 4; i++) takes.push(await record(first, i + 1));
    for (const { takeId } of takes) await first.save(takeId);
    await first.saveScene(withTake(first.scene, takes[2]!));
    page.die();
    const next = bed.page();
    const { found } = await openLast(next);
    expect(found).toEqual([takes[0], takes[1], takes[3]]);
    expect(logged(next).map(({ takeId }) => takeId)).toEqual(
      found.map(({ takeId }) => takeId),
    );
  });

  // Why this test matters: a take made again replaces the old one. When the
  // file names one the scene does not have, the take is still a take.
  it.each([
    ["a take of the scene", (old: string) => old, true],
    ["one it does not have", () => "000000000-gone", false],
    ["no name at all", () => "../x", false],
  ])("made again for %s", async (_name, againOf, isKnown) => {
    const bed = theaterBed();
    const page = bed.page();
    const first = await openLast(page);
    const old = await record(first, 1);
    await first.save(old.takeId);
    await first.saveScene(withTake(first.scene, old));
    const againId = againOf(old.takeId);
    const { takeId } = await record(first, 1, { startS: 20, againId });
    await first.save(takeId);
    page.die();
    const { found } = await openLast(bed.page());
    expect(found).toMatchObject([
      { takeId, againId: isKnown ? old.takeId : null },
    ]);
  });
});

describe("the scene's file", () => {
  // Why this test matters: the file may be the only thing that says which
  // takes belong together. It is not for this code to throw it away.
  it("is put aside when it holds no scene, and a new one begins", async () => {
    const bed = theaterBed();
    const page = bed.page();
    const first = await openLast(page);
    const take = await record(first, 2);
    await first.save(take.takeId);
    page.die();
    const twice = '[{"takeId":"x"},{"takeId":"x"}]';
    const broken = `{"version":2,"cast":[],"takes":${twice},"clips":[]}`;
    await bed.disk.write(`${first.sceneId}/play.json`, broken);

    const next = bed.page();
    const scene = await openLast(next);
    expect(scene.scene).toEqual(NEW_SCENE);
    // Its takes are offered again: their folders are still there.
    expect(scene.found.map(({ takeId }) => takeId)).toEqual([take.takeId]);
    const { files } = await bed.disk.list(first.sceneId);
    const aside = files.find((name) => name.startsWith("scene-refused-"));
    expect(await storedScene(bed.disk, first.sceneId)).toEqual(NEW_SCENE);
    const kept = await bed.disk.read(`${first.sceneId}/${aside}`);
    expect(await kept?.text()).toBe(broken);
    expect(logged(next, "scene put aside")).toEqual([
      {
        kind: "scene put aside",
        file: aside,
        reason: "play: two takes have the same takeId",
      },
    ]);
  });

  it("is read without a pin or a voice that is broken, which the log says", async () => {
    // Why this test matters: a figure that stands elsewhere is a small loss,
    // but nobody would know why without a word in the log.
    const bed = theaterBed();
    const page = bed.page();
    const { sceneId } = await openLast(page);
    page.die();
    const [king, ...others] = NEW_SCENE.actors;
    const broken = { base: { atS: "now" }, voice: { pitch: "high", size: 90 } };
    const actors = [{ ...king, ...broken }, ...others];
    const facts = { playId: sceneId, recorded: new Map<string, number>() };
    const text = playText({ ...NEW_SCENE, actors } as TheaterScene, facts);
    await bed.disk.write(`${sceneId}/play.json`, text);

    const next = bed.page();
    expect((await openLast(next)).scene).toEqual(NEW_SCENE);
    expect(logged(next, "value left out")).toEqual([
      { kind: "value left out", where: "base of actor king" },
      { kind: "value left out", where: "voice.pitch of actor king" },
      { kind: "value left out", where: "voice.size of actor king" },
    ]);
    expect(logged(next, "scene put aside")).toEqual([]);
  });

  // Why this test matters: a disk that is slow to answer is not a scene that
  // is broken. A new scene written over it would lose every choice.
  it("is left alone when the disk does not give it", async () => {
    const bed = theaterBed();
    const page = bed.page();
    const first = await openLast(page);
    await first.saveScene(withTake(first.scene, await record(first, 1)));
    page.die();
    const before = await storedScene(bed.disk, first.sceneId);

    const next = bed.page();
    next.unreadable = /play\.json/;
    await expect(next.store.openLast()).rejects.toThrow("bad sector");
    expect(next.steps).toEqual([]);
    // The scene is not held for ever by the page that could not open it.
    const third = await openLast(bed.page());
    expect(third.scene).toEqual(before);
  });

  // Why this test matters: a full disk must not turn the refusal of a file
  // into its loss.
  it("is left alone when it cannot be put aside", async () => {
    const bed = theaterBed();
    const page = bed.page();
    const { sceneId } = await openLast(page);
    page.die();
    await bed.disk.write(`${sceneId}/play.json`, "no scene");
    const next = bed.page();
    next.failOf = /write .*scene-refused/;
    await expect(next.store.openLast()).rejects.toThrow("the disk is full");
    const file = await bed.disk.read(`${sceneId}/play.json`);
    expect(await file?.text()).toBe("no scene");
    expect((await bed.disk.list(sceneId)).files).toEqual(["play.json"]);
    // The copy is given up, so the page is told of the next full disk again.
    expect(next.troubles).toEqual(["the disk is full", null]);
    next.failOf = /write/;
    await expect(next.store.openNew()).rejects.toThrow("the disk is full");
    expect(next.troubles.slice(2)).toEqual(["the disk is full", null]);
  });
});

describe("which scene is opened", () => {
  // Why this test matters: a second tab that took a take that runs for one
  // that was cut off would offer half of it and write into its folder.
  it("is nobody else's: another tab sees it busy until it is closed", async () => {
    const bed = theaterBed();
    const page = bed.page();
    const scene = await openLast(page);
    const other = bed.page();
    const live = await scene.begin(startOf());
    live.add(sliceOf(0), trackOf(1));
    await settle();
    expect(await other.store.openLast()).toBe("busy");
    expect(logged(other)).toEqual([]);
    live.end(1, NO_CLOCKS, trackOf(1));
    await scene.leave();
    const opened = await openLast(other);
    expect(opened.found.map(({ takeId }) => takeId)).toEqual([live.takeId]);
  });

  // Why this test matters: without locks nobody can tell a take that runs
  // from one that was cut off.
  it("is none in a browser that cannot say whether another tab has it", async () => {
    const { createTheaterStore } = await import("./scene-store");
    const bed = theaterBed();
    const store = createTheaterStore({
      files: bed.disk,
      locks: undefined,
      log: bed.page().log,
      persist: () => Promise.resolve(true),
      onPersisted: () => undefined,
      onTrouble: () => undefined,
    });
    await expect(store.openLast()).rejects.toThrow("another tab");
  });

  // Why this test matters: a person who began a new scene and comes back
  // expects that one, not the one before.
  it("is the one made last, also when the clock was set back", async () => {
    const bed = theaterBed();
    let now = 5_000_000;
    const page = bed.page(() => now);
    const old = await openLast(page);
    now = 1_000_000;
    const made = await page.store.openNew();
    if (made === "busy") throw new Error("a new scene is nobody else's");
    expect(made.sceneId > old.sceneId).toBe(true);
    const takes = [await record(made, 1), await record(made, 1)];
    expect(takes[1]!.takeId > takes[0]!.takeId).toBe(true);
    page.die();
    expect((await openLast(bed.page())).sceneId).toBe(made.sceneId);
  });

  // Why this test matters: an empty scene that could not be written would
  // stand in front of the last one, and its takes would seem lost.
  it("stays the old one when a new one cannot be written", async () => {
    const bed = theaterBed();
    const page = bed.page();
    const old = await openLast(page);
    page.failOf = /write .*play\.json/;
    await expect(page.store.openNew()).rejects.toThrow("the disk is full");
    page.die();
    expect((await openLast(bed.page())).sceneId).toBe(old.sceneId);
  });
});

describe("a purge", () => {
  // Why this test matters: the takes of the scene and the one that waits are
  // not in the bin, whatever a page asks for.
  it("deletes the files of what the scene has let go of, and of nothing else", async () => {
    const bed = theaterBed();
    const page = bed.page();
    const scene = await openLast(page);
    const [kept, deleted, waiting] = [
      await record(scene, 1),
      await record(scene, 1),
      await record(scene, 1),
    ];
    const live = await scene.begin(startOf());
    let document = documentOf(
      withTake(withTake(scene.scene, kept), deleted, "deleted"),
    );
    document = reduce(document, act.takeRecorded(waiting));
    const all = [kept, deleted, waiting, live, { takeId: "../x" }];
    const purged = await scene.purge(
      () => document,
      all.map(({ takeId }) => takeId),
    );
    expect(purged).toEqual({ gone: [deleted.takeId], failed: [] });
    const { folders } = await bed.disk.list(scene.sceneId);
    expect([...folders].sort()).toEqual(
      [kept, waiting, live].map(({ takeId }) => takeId).sort(),
    );
    await expect(scene.save(deleted.takeId)).rejects.toThrow("no such take");
  });

  // Why this test matters: a write that is still on its way would make the
  // folder anew, with a voice in it the person has deleted.
  it("stops a take that is still being written", async () => {
    const bed = theaterBed();
    const page = bed.page();
    const scene = await openLast(page);
    page.holdOf = /write .*voice-0/;
    const { takeId } = await record(scene, 3);
    await settle();
    const saving = scene.save(takeId);
    const purging = scene.purge(() => documentOf(scene.scene), [takeId]);
    page.release();
    // Not all of it is there, and nobody may think so.
    await expect(saving).rejects.toThrow("deleted");
    expect(await purging).toEqual({ gone: [takeId], failed: [] });
    await settle();
    expect((await bed.disk.list(scene.sceneId)).folders).toEqual([]);
    await scene.leave();
  });

  // Why this test matters: folders that hold no take that can be offered are
  // somebody's voice too.
  it("deletes what could not be offered", async () => {
    const bed = theaterBed();
    const page = bed.page();
    await (await openLast(page)).begin(startOf());
    page.die();
    const scene = await openLast(bed.page());
    const ids = scene.unusable.map(({ takeId }) => takeId);
    expect(ids).toHaveLength(1);
    const document = documentOf(scene.scene);
    expect(await scene.purge(() => document, ids)).toEqual({
      gone: ids,
      failed: [],
    });
    expect((await bed.disk.list(scene.sceneId)).folders).toEqual([]);
  });

  /** A scene with three deleted takes. */
  async function binned() {
    const bed = theaterBed();
    const page = bed.page();
    const scene = await openLast(page);
    const takes = [
      await record(scene, 2),
      await record(scene, 2, { startS: 20 }),
      await record(scene, 2, { startS: 40 }),
    ];
    let stored = scene.scene;
    for (const take of takes) {
      await scene.save(take.takeId);
      stored = withTake(stored, take, "deleted");
    }
    const ids = takes.map(({ takeId }) => takeId);
    return { bed, page, scene, ids, document: documentOf(stored) };
  }

  // Why this test matters: an undo while other files are being deleted puts a
  // take back into the scene. Without its files it would stand there mute.
  it("leaves a take that comes back into the scene while it runs", async () => {
    const { page, scene, ids, document: before } = await binned();
    let document = before;
    page.holdOf = new RegExp(`remove .*${ids[0]}`);
    const purging = scene.purge(() => document, ids);
    await settle();
    document = documentOf({
      ...before.scene,
      takes: before.scene.takes.map((take) =>
        take.takeId === ids[1] ? { ...take, status: "kept" } : take,
      ),
    });
    page.release();
    expect(await purging).toEqual({ gone: [ids[0], ids[2]], failed: [] });
    expect(await playedOf(await scene.read(ids[1]!))).toMatchObject({
      isWhole: true,
      voice: voiceOf(2),
    });
  });

  // Why this test matters: the same take can come back while its own last
  // write ends. It then goes on to the disk like any other.
  it("lets a take be written on that comes back before its first file goes", async () => {
    const bed = theaterBed();
    const page = bed.page();
    const scene = await openLast(page);
    page.holdOf = /write .*voice-0/;
    const take = await record(scene, 3);
    await settle();
    let document = documentOf(withTake(scene.scene, take, "deleted"));
    const purging = scene.purge(() => document, [take.takeId]);
    await settle();
    document = documentOf(withTake(scene.scene, take));
    page.release();
    expect(await purging).toEqual({ gone: [], failed: [] });
    await scene.leave();
    const again = await openLast(bed.page());
    expect(await playedOf(await again.read(take.takeId))).toMatchObject({
      isWhole: true,
      voice: voiceOf(3),
    });
  });

  // Why this test matters: the page has to know which takes are gone although
  // the disk refused one, or an undo would bring back a take without a file.
  it("goes on after a take that cannot be deleted, and says which are gone", async () => {
    const { bed, page, scene, ids, document } = await binned();
    page.failOf = new RegExp(`remove .*${ids[1]}/take-start`);
    expect(await scene.purge(() => document, ids)).toEqual({
      gone: [ids[0], ids[2]],
      failed: [ids[1]],
    });
    expect(logged(page, "error")).toMatchObject([
      { where: "purge", message: "the disk is full" },
    ]);
    // Nothing of it was deleted: it can still come back, or be purged later.
    expect((await scene.read(ids[1]!))?.isWhole).toBe(true);
    page.failOf = null;
    expect(await scene.purge(() => document, ids)).toMatchObject({
      failed: [],
    });
    expect((await bed.disk.list(scene.sceneId)).folders).toEqual([]);
  });

  // Why this test matters: a take whose slices never reached the disk must not
  // be called saved because its deletion failed.
  it("does not make a take look saved that it could not delete", async () => {
    const bed = theaterBed();
    const page = bed.page();
    const scene = await openLast(page);
    page.failOf = /write .*voice-1|remove .*take-start/;
    const { takeId } = await record(scene, 2);
    await settle();
    const nothing = documentOf(scene.scene);
    expect(await scene.purge(() => nothing, [takeId])).toEqual({
      gone: [],
      failed: [takeId],
    });
    await expect(scene.save(takeId)).rejects.toThrow("the disk is full");
    await expect(scene.leave()).rejects.toThrow("the disk is full");
    page.failOf = null;
    await scene.save(takeId);
    await scene.leave();
    const again = await openLast(bed.page());
    expect(await playedOf(await again.read(takeId))).toMatchObject({
      isWhole: true,
      voice: voiceOf(2),
    });
  });

  // Why this test matters: half of a take is no take. It must leave the scene,
  // and what is left of the voice must go as soon as the disk lets it.
  it("counts a take as gone once its start is, though the rest stays", async () => {
    const { bed, page, scene, ids, document } = await binned();
    page.failOf = new RegExp(`remove .*${ids[1]}/voice-0`);
    expect(await scene.purge(() => document, ids)).toEqual({
      gone: ids,
      failed: [ids[1]],
    });
    await expect(scene.save(ids[1]!)).rejects.toThrow("no such take");
    await scene.leave();
    const again = await openLast(bed.page());
    expect(again.found).toEqual([]);
    expect(again.unusable).toEqual([{ takeId: ids[1], reason: "empty" }]);
    const nothing = documentOf(again.scene);
    await again.purge(() => nothing, [ids[1]!]);
    expect((await bed.disk.list(again.sceneId)).folders).toEqual([]);
  });
});

describe("the storage", () => {
  // Why this test matters: in some browsers this asks the person. A question
  // when nothing was recorded yet, or before every take, is one too many.
  it("is asked to be kept at the first take, once", async () => {
    const page = theaterBed().page();
    const scene = await openLast(page);
    expect(page.asked).toBe(0);
    await record(scene, 1);
    await record(scene, 1);
    expect(page.asked).toBe(1);
    expect(logged(page, "storage")).toMatchObject([{ persisted: true }]);
    expect(page.keeps).toEqual([true]);
  });

  // Why this test matters: a person who is not told believes the takes are
  // safe. And whatever this question does, it is no reason not to record.
  it.each<[string, () => Promise<boolean>]>([
    ["says no", () => Promise.resolve(false)],
    ["fails", () => Promise.reject(new Error("no answer"))],
    [
      "breaks",
      () => {
        throw new TypeError("persist is not a function");
      },
    ],
  ])("is said not to be kept when the browser %s", async (_name, persist) => {
    const page = theaterBed().page();
    page.persist = persist;
    const scene = await openLast(page);
    const take = await record(scene, 1);
    await scene.save(take.takeId);
    expect(page.keeps).toEqual([false]);
  });

  // Why this test matters: the page that went wrong is not the one that is
  // asked for its log.
  it("holds the log of the page before", async () => {
    const bed = theaterBed();
    const page = bed.page();
    const scene = await openLast(page);
    await record(scene, 1);
    await scene.saveLog(page.log.text());
    page.die();
    const next = bed.page();
    await openLast(next);
    const { pages } = JSON.parse(next.log.text()) as { pages: unknown[] };
    expect(pages).toHaveLength(2);
    expect(JSON.stringify(pages[0])).toContain("take started");
  });
});

describe("deleting the scene", () => {
  const MARK = /scene-deleted/;

  /** A scene with a take of every kind: kept, deleted, waiting, and one that
   *  never got a voice. */
  async function filled() {
    const bed = theaterBed();
    const first = bed.page();
    const old = await openLast(first);
    const kept = await record(old, 2);
    const deleted = await record(old, 1, { startS: 20 });
    const waiting = await record(old, 2, { startS: 40 });
    for (const { takeId } of [kept, deleted, waiting]) await old.save(takeId);
    await old.begin(startOf());
    await old.saveScene(
      withTake(withTake(old.scene, kept), deleted, "deleted"),
    );
    first.die();
    const page = bed.page();
    const scene = await openLast(page);
    page.steps.length = 0;
    return { bed, page, scene, kept, waiting };
  }

  /** The scene is as `filled` left it. */
  async function expectWhole(
    scene: Awaited<ReturnType<typeof openLast>>,
    { kept, waiting }: Awaited<ReturnType<typeof filled>>,
  ): Promise<void> {
    expect(scene.scene.takes.map(({ status }) => status)).toEqual([
      "kept",
      "deleted",
    ]);
    expect(scene.found).toEqual([waiting]);
    for (const { takeId } of [kept, waiting]) {
      expect(await playedOf(await scene.read(takeId))).toMatchObject({
        isWhole: true,
        voice: voiceOf(2),
      });
    }
  }

  /** A new scene is open and nothing is left of the old one. An empty folder
   *  of it may have become the new one's. */
  async function expectNew(
    scene: Awaited<ReturnType<typeof openLast>>,
    { bed }: Pick<Awaited<ReturnType<typeof filled>>, "bed">,
  ): Promise<void> {
    expect(scene.scene).toEqual(NEW_SCENE);
    expect(scene.found).toEqual([]);
    expect(scene.unusable).toEqual([]);
    expect((await bed.disk.list("")).folders).toEqual([scene.sceneId]);
  }

  // Why this test matters: this is how a person takes their voice off the
  // phone. What stays is a promise that was broken.
  it("leaves nothing of it and lets another one begin", async () => {
    const all = await filled();
    expect(await all.scene.remove()).toBe("gone");
    expect((await all.bed.disk.list("")).folders).toEqual([]);
    // In the same page and in the next one.
    const next = await openLast(all.page);
    await expectNew(next, all);
    expect(next.sceneId > all.scene.sceneId).toBe(true);
    all.page.die();
    expect((await openLast(all.bed.page())).sceneId).toBe(next.sceneId);
  });

  // Why this test matters: a phone can go off in the middle of it. The next
  // page must not offer the half of a scene that was deleted, nor lose one of
  // which nothing was deleted yet.
  it("is all or nothing for the next page, whenever this one is gone", async () => {
    const complete = await filled();
    await complete.scene.remove();
    const steps = complete.page.steps.length;
    expect(steps).toBeGreaterThan(15);
    const seen = { whole: 0, gone: 0 };
    for (let dieAt = 0; dieAt <= steps; dieAt++) {
      const all = await filled();
      all.page.dieAt = dieAt;
      await all.scene.remove().catch(() => null);
      all.page.die();
      const next = await openLast(all.bed.page());
      if (all.page.steps.some((step) => MARK.test(step))) {
        await expectNew(next, all);
        seen.gone += 1;
      } else {
        await expectWhole(next, all);
        seen.whole += 1;
      }
    }
    expect(seen).toEqual({ whole: 1, gone: steps });
  });

  // Why this test matters: the page that finishes the work can be gone too.
  it("is finished by whichever page gets that far", async () => {
    for (let dieAt = 0; dieAt <= 14; dieAt++) {
      const all = await filled();
      all.page.dieAt = 2;
      await all.scene.remove().catch(() => null);
      const second = all.bed.page();
      second.dieAt = dieAt;
      await openLast(second).catch(() => null);
      second.die();
      const next = await openLast(all.bed.page());
      expect(next.scene).toEqual(NEW_SCENE);
      expect([...next.found, ...next.unusable]).toEqual([]);
      const { folders } = await all.bed.disk.list("");
      expect(folders).not.toContain(all.scene.sceneId);
    }
  });

  // Why this test matters: a disk can refuse any of its steps. Then the scene
  // is either as it was, and goes on, or it is gone and never offered again.
  it("says what came of it when the disk refuses a step", async () => {
    const complete = await filled();
    await complete.scene.remove();
    const outcomes: unknown[] = [];
    for (const step of complete.page.steps.keys()) {
      const all = await filled();
      let taken = 0;
      const fails = { test: () => taken++ === step } as unknown as RegExp;
      all.page.failOf = fails;
      const outcome = await all.scene.remove().catch(() => "refused");
      outcomes.push(outcome);
      all.page.failOf = null;
      if (outcome === "refused") {
        await expectWhole(all.scene, all);
        await all.scene.saveScene(all.scene.scene);
        await all.scene.leave();
        await expectWhole(await openLast(all.bed.page()), all);
      } else {
        await expectNew(await openLast(all.page), all);
      }
    }
    // The mark is made, then written: once it is there the scene is deleted.
    expect(outcomes.slice(0, 2)).toEqual(["refused", "gone"]);
    expect(new Set(outcomes.slice(2))).toEqual(new Set(["left"]));
  });

  describe("on a disk that does not even say whether it is marked", () => {
    /** As `filled`; `steps` fail, and the scene's folder is not listed the
     *  next `times`. */
    async function sick(steps: RegExp, times: number) {
      const all = await filled();
      const { files } = all.page;
      const { list } = files;
      let left = times;
      files.list = (folder) =>
        folder === all.scene.sceneId && left-- > 0
          ? Promise.reject(new Error("bad sector"))
          : list(folder);
      all.page.failOf = steps;
      return all;
    }

    // Why this test matters: a person who reads that the scene could not be
    // deleted records on in it. A mark that stays behind takes the new takes
    // with it when the page opens the next time.
    it("goes on with a deletion that it cannot take back", async () => {
      const all = await sick(/(write|remove) .*scene-deleted/, Infinity);
      expect(await all.scene.remove()).toBe("unsure");
      await expect(all.scene.saveScene(NEW_SCENE)).rejects.toThrow("deleted");
      all.page.die();
      await expectNew(await openLast(all.bed.page()), all);
    });

    // Why this test matters: without a mark the next page opens what is
    // there. That may be the whole scene, and never a half of it. Whoever is
    // told that it is deleted would not look for their voice in it.
    it.each([1, Infinity])(
      "deletes nothing while no mark is there, not listed %s times",
      async (times) => {
        const all = await sick(/(create|remove) .*(scene-del|voice-1)/, times);
        expect(await all.scene.remove()).toBe("unsure");
        all.page.die();
        await expectWhole(await openLast(all.bed.page()), all);
      },
    );

    // Why this test matters: this scene never comes back. Whoever is sent to
    // look whether it is still there finds nothing and wonders.
    it("knows that it is deleted when the mark was written", async () => {
      const all = await sick(/^$/, 1);
      expect(await all.scene.remove()).toBe("left");
      all.page.die();
      await expectNew(await openLast(all.bed.page()), all);
    });

    // Why this test matters: a mark that is surely gone leaves the scene as it
    // was. The person is told so, and records on.
    it("is refused when the mark could be taken away again", async () => {
      const all = await sick(/write .*scene-deleted/, 1);
      await expect(all.scene.remove()).rejects.toThrow("the disk is full");
      await expectWhole(all.scene, all);
      await all.scene.leave();
      await expectWhole(await openLast(all.bed.page()), all);
    });
  });

  // Why this test matters: a write on its way would make the folder anew,
  // with a voice in it.
  it("waits for what is being written, and takes no more", async () => {
    const bed = theaterBed();
    const page = bed.page();
    const scene = await openLast(page);
    page.holdOf = /write .*voice-1/;
    const { takeId } = await record(scene, 3);
    await settle();
    const removing = scene.remove();
    await settle();
    void scene.saveLog("late").catch(() => undefined);
    page.release();
    expect(await removing).toBe("gone");
    await expect(scene.save(takeId)).rejects.toThrow("deleted");
    await expect(scene.saveScene(NEW_SCENE)).rejects.toThrow("deleted");
    await settle();
    expect((await bed.disk.list("")).folders).toEqual([]);
    expect(page.troubles).toEqual([]);
  });

  // Why this test matters: a full disk is a reason to delete a scene. What it
  // could not take of that scene is not missing any more.
  it("ends the word that something is not written", async () => {
    const page = theaterBed().page();
    const scene = await openLast(page);
    page.failOf = /write .*voice/;
    await record(scene, 2);
    await settle();
    expect(page.troubles).toEqual(["the disk is full"]);
    expect(await scene.remove()).toBe("gone");
    expect(page.troubles).toEqual(["the disk is full", null]);
  });

  // Why this test matters: files that stay behind a newer scene would stay for
  // good, and nobody would ever see them.
  it("is finished behind a newer scene, too", async () => {
    const all = await filled();
    all.page.failOf = /remove .*voice/;
    expect(await all.scene.remove()).toBe("left");
    expect(logged(all.page, "error")).not.toEqual([]);
    // The page goes on with a new scene although the files are still there.
    const next = await openLast(all.page);
    expect(next.scene).toEqual(NEW_SCENE);
    expect((await all.bed.disk.list("")).folders).toHaveLength(2);
    all.page.die();
    const later = await openLast(all.bed.page());
    expect(later.sceneId).toBe(next.sceneId);
    await expectNew(later, all);
  });

  // Why this test matters: another tab must not open what this one deletes,
  // nor delete under its hands.
  it("is left alone by another tab while it runs", async () => {
    const all = await filled();
    all.page.holdOf = /remove .*voice/;
    const removing = all.scene.remove();
    await settle();
    const other = await openLast(all.bed.page());
    expect(other.scene).toEqual(NEW_SCENE);
    expect((await all.bed.disk.list("")).folders).toHaveLength(2);
    all.page.release();
    expect(await removing).toBe("gone");
    expect((await all.bed.disk.list("")).folders).toEqual([other.sceneId]);
  });

  describe("while another tab looks for the last scene", () => {
    /** An older scene and the last one, open in `page`; `other` has seen
     *  that the last one is there and waits at the older one. */
    async function overtaken() {
      const bed = theaterBed();
      const page = bed.page();
      const older = await openLast(page);
      await older.saveScene({ ...NEW_SCENE, name: "An older one" });
      await older.leave();
      const last = await page.store.openNew();
      if (last === "busy") throw new Error("the scene is busy");
      await record(last, 2);
      await last.flush();
      const other = bed.page();
      const { list } = other.files;
      let goOn = (): void => undefined;
      const waits = new Promise<void>((resolve) => (goOn = resolve));
      other.files.list = async (folder) => {
        if (folder === older.sceneId) await waits;
        return list(folder);
      };
      const opening = openLast(other);
      await settle();
      return { bed, page, older, last, opening, goOn };
    }

    // Why this test matters: whatever is recorded in a scene with a mark is
    // deleted by the next page, and nobody is asked. In a folder that is made
    // anew under an old name no page would ever look.
    it.each([
      ["left", /remove .*voice/],
      ["gone", null],
    ])("is not opened there with its files %s", async (outcome, failOf) => {
      const { bed, page, older, last, opening, goOn } = await overtaken();
      page.failOf = failOf;
      expect(await last.remove()).toBe(outcome);
      goOn();
      expect((await opening).sceneId).toBe(older.sceneId);
      expect((await bed.disk.list("")).folders).toEqual([older.sceneId]);
    });

    // Why this test matters: a deletion that was refused takes its mark away.
    // Whoever saw the mark before must not delete the scene after that.
    it("is not finished there when it was called off", async () => {
      const all = await filled();
      const mark = `${all.scene.sceneId}/scene-deleted`;
      await all.scene.leave();
      await all.bed.disk.write(mark, "");
      const other = all.bed.page();
      const { list } = other.files;
      other.files.list = async (folder) => {
        const listed = await list(folder);
        if (listed.files.includes("scene-deleted")) {
          await all.bed.disk.remove(mark);
        }
        return listed;
      };
      const opened = await openLast(other);
      expect(opened.sceneId).toBe(all.scene.sceneId);
      await expectWhole(opened, all);
    });
  });

  // Why this test matters: a scene the disk does not give must not be passed
  // over for an older one, as if it had been deleted.
  it("is not assumed of a scene that cannot be looked at", async () => {
    const all = await filled();
    await all.scene.leave();
    const next = all.bed.page();
    const { list } = next.files;
    next.files.list = (folder) =>
      folder === all.scene.sceneId
        ? Promise.reject(new Error("bad sector"))
        : list(folder);
    await expect(next.store.openLast()).rejects.toThrow("bad sector");
    await expectWhole(await openLast(all.bed.page()), all);
  });
});
