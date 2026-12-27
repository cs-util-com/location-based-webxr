/**
 * Why these tests matter: a play with own figures has more files, and one of
 * them is deleted when a scene is opened. A play that names a picture that is
 * not there has lost a drawing, and a page that ends or a disk that is full on
 * the way must cost neither that nor a recording.
 */
import { describe, expect, it } from "vitest";
import {
  bytesOf,
  logged,
  openLast,
  playedOf,
  record,
  refusing,
  startOf,
  theaterBed,
  trackOf,
  sliceOf,
  voiceOf,
  type TheaterPage,
} from "../test-support/theater-bed";
import {
  isKnownActor,
  theaterDocumentActions as act,
  theaterDocumentReducer as reduce,
  type NewTake,
  type TheaterDocumentState,
} from "../theater-document";
import { figureFile } from "./own-figure";
import type { HeldScene } from "./scene-store";

type Action = Parameters<typeof reduce>[1];
type Bed = ReturnType<typeof theaterBed>;

const figureOf = (figureId: string) => ({
  ...{ figureId, heightM: 1.2, crownTop: 0.1, neck: 0.3 },
});
/** The picture of a figure: bytes that nobody else has. */
const pictureOf = (figureId: string): Blob => new Blob([`drawn ${figureId}`]);

const undecidedIn = (found: HeldScene["found"], s: TheaterDocumentState) =>
  found.filter((take) => !s.scene.takes.some((o) => o.takeId === take.takeId));

/** A page at work on its scene: it stores the play with each change, and goes
 *  on when the disk does not take that. */
async function atWork(page: TheaterPage) {
  const scene = await openLast(page);
  let state = reduce(undefined, act.sceneOpened(scene.scene));
  const saved = (): Promise<void> =>
    scene
      .saveScene(state.scene, [
        ...(state.draft ? [state.draft] : []),
        ...undecidedIn(scene.found, state),
      ])
      .catch(() => undefined);
  return {
    scene,
    state: () => state,
    async does(...actions: Action[]): Promise<void> {
      for (const action of actions) {
        const next = reduce(state, action);
        if (next === state) throw new Error(`${action.type} did nothing`);
        state = next;
        await saved();
      }
    },
    /** Adds an actor drawn as a new figure; `false` when the disk has no room
     *  for its picture. */
    async adds(actorId: string): Promise<boolean> {
      try {
        await scene.savePicture(actorId, pictureOf(actorId));
      } catch {
        return false;
      }
      await this.does(
        act.actorAdded({ actorId, name: actorId, figure: figureOf(actorId) }),
      );
      return true;
    },
    /** A take of two seconds, in the scene and on the disk. */
    async acts(actorId: string, startS = 0): Promise<NewTake> {
      const take = await record(scene, 2, { actorId, startS });
      await this.does(
        act.takeRecorded(take),
        act.takeKept({ takeId: take.takeId }),
      );
      await scene.save(take.takeId).catch(() => undefined);
      return take;
    },
  };
}

const filesIn = async ({ disk }: Bed, sceneId: string) =>
  (await disk.list(sceneId)).files;

/** Every figure that the play names has its picture, every take its actor and
 *  its recording. */
async function expectWhole(
  bed: Bed,
  scene: HeldScene,
  takes: readonly string[],
): Promise<void> {
  const known = [...scene.scene.takes, ...scene.found];
  expect(known.map((take) => take.takeId)).toEqual(
    expect.arrayContaining([...takes]),
  );
  expect(scene.unusable.filter((one) => one.reason !== "empty")).toEqual([]);
  for (const { actorId } of known) {
    expect(isKnownActor(scene.scene, actorId)).toBe(true);
  }
  for (const takeId of takes) {
    const stored = await scene.read(takeId);
    expect(await playedOf(stored)).toMatchObject({ voice: voiceOf(2) });
  }
  const { actors, removed = [], figures = [] } = scene.scene;
  for (const { libraryId } of [...actors, ...removed]) {
    if (!libraryId.startsWith("own:")) continue;
    expect(figures.map((one) => `own:${one.figureId}`)).toContain(libraryId);
  }
  for (const { figureId } of figures) {
    const picture = await scene.readPicture(figureId);
    expect(picture, figureId).not.toBeNull();
    expect(await picture!.text()).toBe(`drawn ${figureId}`);
  }
  expect(scene.refused).toBe(0);
  // Every file is whole and none is left over.
  const pictures = (await filesIn(bed, scene.sceneId)).filter((name) =>
    name.startsWith("figure-"),
  );
  expect([...pictures].sort()).toEqual(
    figures.map((o) => figureFile(o.figureId)).sort(),
  );
}

/** An evening: two drawn actors, a take of each, one of them taken out, and
 *  another that comes and goes. `kept` hears of every recording that is on the
 *  disk. */
async function evening(
  page: TheaterPage,
  kept: (takeId: string) => void,
): Promise<void> {
  const work = await atWork(page);
  const isThere = await work.adds("ada");
  if (isThere) kept((await work.acts("ada")).takeId);
  kept((await work.acts("king", 5)).takeId);
  if (await work.adds("bob")) {
    kept((await work.acts("bob")).takeId);
    await work.does(act.actorRemoved({ actorId: "bob" }));
  }
  if (await work.adds("eve")) await work.does(act.undone());
  if (isThere) {
    await work.does(
      act.figureChanged({ actorId: "ada", change: { heightM: 2 } }),
    );
  }
  await work.scene.flush();
  await work.scene.leave();
}

describe("the picture of a figure", () => {
  // Why this test matters: a play that names a picture before it is on the
  // disk has none when the page ends in between.
  it("is on the disk before the play can name it, and is read back", async () => {
    const bed = theaterBed();
    const page = bed.page();
    const { scene } = await atWork(page);
    page.holdOf = /figure-/;
    let isSaved = false;
    const saving = scene
      .savePicture("ada", pictureOf("ada"))
      .then(() => (isSaved = true));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(isSaved).toBe(false);
    page.release();
    await saving;
    expect(await scene.readPicture("ada").then((o) => o?.text())).toBe(
      "drawn ada",
    );
    expect(await scene.readPicture("bob")).toBeNull();
    const { files, lacking } = await scene.pictureFiles([
      ...[figureOf("ada"), figureOf("bob")],
    ]);
    expect(lacking).toBe(1);
    expect(files.map((file) => file.path)).toEqual(["figure-ada.png"]);
    expect(await bytesOf(files[0]!.data)).toEqual(
      await bytesOf(pictureOf("ada")),
    );
  });

  // Why this test matters: another play that was given away has the same
  // picture under this name.
  it("never changes, and has no name but that of a figure", async () => {
    const { scene } = await atWork(theaterBed().page());
    await scene.savePicture("ada", pictureOf("ada"));
    const again = scene.savePicture("ada", pictureOf("bob"));
    await expect(again).rejects.toThrow("has a picture");
    const elsewhere = scene.savePicture("../ada", pictureOf("ada"));
    await expect(elsewhere).rejects.toThrow("no name");
    expect(await (await scene.readPicture("ada"))?.text()).toBe("drawn ada");
  });

  // Why this test matters: a full disk must cost the drawing and nothing
  // else, and half of a picture would be drawn as a broken one.
  it("leaves nothing when the disk is full, and the page goes on", async () => {
    const bed = theaterBed();
    const page = bed.page();
    const work = await atWork(page);
    page.failOf = /figure-/;
    expect(await work.adds("ada")).toBe(false);
    expect(await filesIn(bed, work.scene.sceneId)).toEqual(["play.json"]);
    expect(page.troubles).toEqual(["the disk is full", null]);
    page.failOf = null;
    await work.acts("king");
    await work.scene.leave();
  });

  it("is not written into a scene that is closed", async () => {
    const { scene } = await atWork(theaterBed().page());
    await scene.leave();
    const late = scene.savePicture("ada", pictureOf("ada"));
    await expect(late).rejects.toThrow("closed");
  });
});

describe("a play with own figures", () => {
  // Why this test matters: a phone can go off at any moment. Whatever was
  // recorded by then can be played, by the actor who acted it, as the figure
  // that was drawn.
  it("is whole whenever the page is gone", async () => {
    const complete = theaterBed();
    const first = complete.page();
    await evening(first, () => undefined);
    const steps = first.steps.length;
    expect(steps).toBeGreaterThan(50);
    for (let dieAt = 0; dieAt <= steps; dieAt++) {
      const bed = theaterBed();
      const page = bed.page();
      page.dieAt = dieAt;
      const kept: string[] = [];
      await evening(page, (takeId) => {
        // What was held only by a page that is gone is no recording.
        if (page.steps.length < dieAt) kept.push(takeId);
      }).catch(() => undefined);
      page.die();
      await expectWhole(bed, await openLast(bed.page()), kept);
    }
  });

  // Why this test matters: the page that opens the scene deletes pictures. It
  // can end there too, and the next one must find the same play.
  it("is whole whenever the page that opens it is gone", async () => {
    const taken: string[] = [];
    const made = async () => {
      const bed = theaterBed();
      taken.length = 0;
      const page = bed.page();
      await evening(page, (takeId) => taken.push(takeId));
      return bed;
    };
    const complete = (await made()).page();
    const { scene } = await openLast(complete);
    expect(complete.steps.join()).toContain("remove");
    for (let dieAt = 0; dieAt <= complete.steps.length; dieAt++) {
      const bed = await made();
      const page = bed.page();
      page.dieAt = dieAt;
      await page.store.openLast().catch(() => undefined);
      page.die();
      const next = await openLast(bed.page());
      await expectWhole(bed, next, taken);
      expect(next.scene).toEqual(scene);
    }
  });

  // Why this test matters: a full disk is the likeliest trouble with pictures
  // on it. The page has to go on, and to write later what is missing.
  it("is whole whichever step the disk refuses", async () => {
    const complete = theaterBed();
    const first = complete.page();
    await evening(first, () => undefined);
    for (const step of first.steps.keys()) {
      const bed = theaterBed();
      const page = bed.page();
      page.failOf = refusing(step);
      const kept: string[] = [];
      // A take that cannot even begin ends this evening.
      await evening(page, (takeId) => kept.push(takeId)).catch(() => undefined);
      page.die();
      const next = await openLast(bed.page());
      expect(next.scene.takes.length).toBeGreaterThanOrEqual(kept.length);
      await expectWhole(bed, next, kept);
    }
  });
});

describe("a picture that nobody needs", () => {
  /** The figures that have a picture. */
  const picturesIn = async (bed: Bed, sceneId: string): Promise<string[]> =>
    (await filesIn(bed, sceneId))
      .filter((name) => name.includes("figure-"))
      .sort();

  // Why this test matters: an undo brings back an actor whose picture nobody
  // could make again.
  it("stays while the scene is open, and is gone when it is opened next", async () => {
    const bed = theaterBed();
    const work = await atWork(bed.page());
    for (const actorId of ["ada", "bob"]) await work.adds(actorId);
    await work.acts("king");
    await work.scene.savePicture("eve", pictureOf("eve"));
    await work.does(act.undone(), act.undone(), act.undone());
    await work.does(act.redone());
    const { sceneId } = work.scene;
    expect(await picturesIn(bed, sceneId)).toHaveLength(3);
    await work.scene.leave();
    expect(await picturesIn(bed, sceneId)).toHaveLength(3);

    const page = bed.page();
    const next = await openLast(page);
    expect(await picturesIn(bed, sceneId)).toEqual(["figure-ada.png"]);
    expect(next.scene.figures).toEqual([figureOf("ada")]);
    expect(next.scene).not.toHaveProperty("removed");
    expect(logged(page, "picture deleted")).toHaveLength(2);
  });

  // Why this test matters: each of these leads back to an actor, and with it
  // to the figure that it is drawn as.
  it("is not one of a take in the bin, one that waits, or one that was cut off", async () => {
    const bed = theaterBed();
    const page = bed.page();
    const work = await atWork(page);
    for (const actorId of ["bin", "waits", "cut", "none"]) {
      await work.adds(actorId);
    }
    await work.acts("bin");
    await work.does(
      act.actorRemoved({ actorId: "bin" }),
      act.actorRemoved({ actorId: "none" }),
    );
    const live = await work.scene.begin(startOf({ actorId: "cut" }));
    live.add(sliceOf(0), trackOf(1));
    const waits = await record(work.scene, 2, { actorId: "waits" });
    await work.scene.save(waits.takeId);
    await work.does(act.takeRecorded(waits));
    // The play of a page that was gone before it could say so: nobody plays
    // these two any more, but for what is in their takes.
    const { scene, draft } = work.state();
    const cast = scene.actors.filter(
      (o) => !["cut", "waits"].includes(o.actorId),
    );
    const gone = scene.actors.filter((o) =>
      ["cut", "waits"].includes(o.actorId),
    );
    const removed = [
      ...gone.map((o) => ({ ...o, place: 0 })),
      ...(scene.removed ?? []),
    ];
    await work.scene.saveScene({ ...scene, actors: cast, removed }, [draft!]);
    page.die();
    for (let i = 0; i < 2; i++) {
      const next = await openLast(bed.page());
      expect(next.found.map((o) => o.actorId)).toEqual(["waits", "cut"]);
      expect(await picturesIn(bed, next.sceneId)).toEqual([
        ...["figure-bin.png", "figure-cut.png", "figure-waits.png"],
      ]);
      await next.leave();
    }
  });

  // Why this test matters: what cannot be read this time may be read the next
  // time, and what was put aside may be all that names the figure.
  it.each<[string, (bed: Bed, sceneId: string, takeId: string) => unknown]>([
    [
      "a take cannot be used",
      ({ disk }, sceneId, takeId) =>
        disk.write(`${sceneId}/${takeId}/take-start.json`, '{"version":9}'),
    ],
    [
      "a play was put aside",
      ({ disk }, sceneId) => disk.write(`${sceneId}/play.json`, "{"),
    ],
  ])("stays when %s", async (_, spoil) => {
    const bed = theaterBed();
    const work = await atWork(bed.page());
    await work.adds("ada");
    const take = await record(work.scene, 2, { actorId: "ada" });
    await work.scene.save(take.takeId);
    await work.does(act.undone());
    const { sceneId } = work.scene;
    await work.scene.leave();
    await spoil(bed, sceneId, take.takeId);
    for (let i = 0; i < 2; i++) {
      const next = await openLast(bed.page());
      expect(await picturesIn(bed, sceneId)).toEqual(["figure-ada.png"]);
      await next.leave();
    }
  });

  // Why this test matters: a picture that cannot be deleted is in nobody's
  // way. A scene that does not open for it is.
  it("does not keep the scene from being opened when it cannot be deleted", async () => {
    const bed = theaterBed();
    const work = await atWork(bed.page());
    await work.acts("king");
    await work.scene.savePicture("ada", pictureOf("ada"));
    await work.scene.leave();
    await bed.disk.write(`${work.scene.sceneId}/figure-bob.png.crswap`, "half");
    const page = bed.page();
    page.failOf = /remove/;
    const next = await openLast(page);
    expect(next.scene.takes).toHaveLength(1);
    expect(logged(page, "error")).toHaveLength(2);
    expect(page.troubles).toEqual([]);
    await next.leave();
    const { sceneId } = await openLast(bed.page());
    expect(await picturesIn(bed, sceneId)).toEqual([]);
  });

  // Why this test matters: a scene in which nothing is left would stay in the
  // list for its spare picture.
  it("is no reason to keep a scene in which nothing else is", async () => {
    const bed = theaterBed();
    const work = await atWork(bed.page());
    await work.adds("ada");
    await work.does(act.undone());
    await work.scene.leave();
    expect((await bed.disk.list("")).folders).toEqual([]);
  });
});
