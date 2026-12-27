/**
 * Why these tests matter: moving and cropping speeches only says when what is
 * recorded plays. Whatever goes wrong on the way to the disk or to another
 * phone, no recording may be lost or changed by it, and nothing may shift.
 */
import { configureStore, isAnyOf, type UnknownAction } from "@reduxjs/toolkit";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { madePlays } from "../test-support/made-plays";
import {
  openLast,
  record,
  refusing,
  storedScene,
  theaterBed,
  type TheaterPage,
} from "../test-support/theater-bed";
import { theaterPhone } from "../test-support/theater-phone";
import {
  takesReplacedBy,
  takesToEdit,
  theaterDocumentActions as act,
  theaterDocumentReducer as reduce,
  type TheaterDocumentState,
  type TheaterScene,
} from "../theater-document";
import { endSecond } from "./clip-time";
import { pageReducer } from "./page-slice";
import { playIn, playText } from "./play-file";
import { exportScene } from "./scene-export";
import { createSceneKeeper } from "./scene-keeper";
import type { HeldScene } from "./scene-store";
import { lanesOf, type SpeechBlocks } from "./speech-lanes";
import { createTheaterLog } from "./theater-log";
import { theaterReducer } from "./theater-session-slice";

const NOW = new Date(2026, 0, 2, 3, 4);

/** Every number of a scene, as exact as a sum of seconds is. */
const rounded = (scene: TheaterScene): unknown =>
  JSON.parse(
    JSON.stringify(scene, (_, v: unknown) =>
      typeof v === "number" ? Number(v.toFixed(6)) : v,
    ),
  );

const again = (scene: TheaterScene): TheaterScene => {
  const text = playText(scene, { playId: "p", recorded: new Map() });
  return playIn(JSON.parse(text), (where) => {
    throw new Error(where);
  }).scene;
};

describe("a play with moved and cropped speeches", () => {
  const edits = fc.array(
    fc.record({
      nth: fc.nat(40),
      byS: fc.double({ min: -5, max: 5, noNaN: true }),
      crop: fc.option(fc.constantFrom("start" as const, "end" as const)),
    }),
    { minLength: 1, maxLength: 8 },
  );

  // Why this test matters: it is stored after every edit. A speech that moved
  // a little each time would drift away from the others.
  it("is the same however often it is stored and read", () => {
    let cropped = 0;
    fc.assert(
      fc.property(madePlays(), edits, ({ state, blocks }, all) => {
        let now = state;
        for (const { nth, byS, crop } of all) {
          const lanes = lanesOf(takesToEdit(now), blocks);
          const speeches = lanes.flatMap((lane) => lane.speeches);
          if (speeches.length === 0) return;
          const speech = speeches[nth % speeches.length]!;
          const by = { speech, byS, blocks };
          now = reduce(
            now,
            crop
              ? act.speechCropped({ ...by, end: crop })
              : act.speechMoved(by),
          );
          if (crop && now !== state) cropped += 1;
        }
        let { scene } = now;
        for (let n = 0; n < 5; n++) scene = again(scene);
        expect(rounded(scene)).toEqual(rounded(now.scene));
        // It is as good to work with as it was.
        const next = reduce(undefined, act.sceneOpened(scene));
        const lanes = lanesOf(takesToEdit(now), blocks);
        const after = lanesOf(takesToEdit(next), blocks);
        expect(after.map((lane) => lane.speeches.length)).toEqual(
          lanes.map((lane) => lane.speeches.length),
        );
      }),
      { numRuns: 300 },
    );
    expect(cropped).toBeGreaterThan(50);
  });
});

/** Everything on the disk but the play itself. */
async function recordings(
  { disk }: ReturnType<typeof theaterBed>,
  sceneId: string,
): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  for (const folder of (await disk.list(sceneId)).folders) {
    for (const name of (await disk.list(`${sceneId}/${folder}`)).files) {
      const file = await disk.read(`${sceneId}/${folder}/${name}`);
      const bytes = new Uint8Array(await file!.arrayBuffer());
      files[`${folder}/${name}`] = bytes.join(" ");
    }
  }
  return files;
}

/** The king speaks from 1 to 2 and from 3 to 4 of his 5 s, and the jester the
 *  same behind him. All of it is stored. */
async function twoTakes() {
  const bed = theaterBed();
  const page = bed.page();
  const store = await openLast(page);
  let state = reduce(undefined, act.sceneOpened(store.scene));
  const ids: string[] = [];
  for (const [actorId, startS] of [
    ["king", 0],
    ["jester", 5],
  ] as const) {
    const take = await record(store, 5, { actorId, startS });
    await store.save(take.takeId);
    state = reduce(state, act.takeRecorded(take));
    state = reduce(state, act.takeKept(take));
    ids.push(take.takeId);
  }
  await store.saveScene(state.scene);
  const said = [
    { fromS: 1, toS: 2 },
    { fromS: 3, toS: 4 },
  ];
  const [king, jester] = ids as [string, string];
  const blocks: SpeechBlocks = { [king]: said, [jester]: said };
  return { bed, page, store, state, king, jester, blocks };
}
type Two = Awaited<ReturnType<typeof twoTakes>>;

/** The jester cuts in on the king's last word, and loses his own last one but
 *  for its beginning. */
function editedOf({ state, jester, blocks }: Two): TheaterDocumentState {
  const moved = reduce(
    state,
    act.speechMoved({
      speech: { takeId: jester, index: 0 },
      byS: -2.5,
      blocks,
    }),
  );
  const cropped = reduce(
    moved,
    act.speechCropped({
      speech: { takeId: jester, index: 1 },
      end: "end",
      byS: -0.6,
      blocks,
    }),
  );
  expect(cropped.past).toHaveLength(state.past.length + 2);
  return cropped;
}

const speechesIn = (scene: TheaterScene, blocks: SpeechBlocks) => {
  const takes = takesToEdit(reduce(undefined, act.sceneOpened(scene)));
  return lanesOf(takes, blocks).flatMap((lane) =>
    lane.speeches.map(({ at, len }) => [at, len].map((s) => +s.toFixed(3))),
  );
};

async function opened(page: TheaterPage): Promise<HeldScene> {
  const scene = await openLast(page);
  expect(scene.found).toEqual([]);
  return scene;
}

describe("a speech that was pulled into the end of another actor's", () => {
  it("is stored, undone and stored, and no recording is touched", async () => {
    const two = await twoTakes();
    const { bed, page, store, state, blocks } = two;
    const before = await recordings(bed, store.sceneId);
    expect(Object.keys(before).length).toBeGreaterThan(10);
    const after = editedOf(two);
    const steps = page.steps.length;
    await store.saveScene(after.scene);
    expect(
      speechesIn(await storedScene(bed.disk, store.sceneId), blocks),
    ).toEqual([
      [1, 1],
      [3, 1],
      [3.5, 1],
      [5.5, 0.4],
    ]);
    await store.saveScene(reduce(after, act.undone()).scene);
    await store.saveScene(
      reduce(reduce(after, act.undone()), act.undone()).scene,
    );
    // Nothing but the play was written.
    const written = page.steps.slice(steps);
    expect(written.filter((step) => !step.includes("play"))).toEqual([]);
    expect(written.some((step) => step.startsWith("remove"))).toBe(false);
    expect(await recordings(bed, store.sceneId)).toEqual(before);
    page.die();
    expect((await opened(bed.page())).scene).toEqual(state.scene);
  });

  // Why this test matters: a browser may end the page at any moment, also in
  // the middle of a file.
  it("is there or not there when the page dies while it is stored", async () => {
    const found = new Set<string>();
    for (const isFull of [true, false]) {
      for (let step = 0; step < 6; step++) {
        const two = await twoTakes();
        const { bed, page, store, state, blocks } = two;
        const before = await recordings(bed, store.sceneId);
        const { scene } = editedOf(two);
        if (isFull) page.failOf = refusing(step);
        else page.dieAt = page.steps.length + step;
        await store.saveScene(scene).catch(() => undefined);
        page.die();
        const next = await opened(bed.page());
        const isOf = (one: TheaterScene) =>
          JSON.stringify(speechesIn(one, blocks));
        expect([isOf(state.scene), isOf(scene)]).toContain(isOf(next.scene));
        found.add(isOf(next.scene));
        expect(await recordings(bed, store.sceneId)).toEqual(before);
      }
    }
    expect(found.size).toBe(2);
  });

  it("is the same on another phone, whose recordings end where the take does", async () => {
    const two = await twoTakes();
    const { page, store, blocks, jester } = two;
    const { scene } = editedOf(two);
    const { blob } = await exportScene(store, scene, page.log.text(), NOW);
    const other = theaterBed();
    const there = other.page();
    expect(await there.store.importFile(blob)).toMatchObject({
      is: "imported",
      skipped: 0,
    });
    const next = await opened(there);
    expect(rounded(next.scene)).toMatchObject({
      takes: (rounded(scene) as { takes: unknown[] }).takes,
    });
    expect(speechesIn(next.scene, blocks)).toEqual(speechesIn(scene, blocks));
    const take = next.scene.takes.find((one) => one.takeId === jester)!;
    const read = (await next.read(jester))!;
    expect(read.recordedS).toBeGreaterThanOrEqual(endSecond(take) - 1e-6);
    expect(read.isWhole).toBe(true);
    // Cropped back there, it is whole again.
    const back = reduce(
      reduce(undefined, act.sceneOpened(next.scene)),
      act.speechCropped({
        speech: { takeId: jester, index: 1 },
        ...{ end: "end", byS: 0.6, blocks },
      }),
    );
    expect(speechesIn(back.scene, blocks).at(-1)).toEqual([5.5, 1]);
  });

  it("cannot be changed by a second tab", async () => {
    const two = await twoTakes();
    await two.store.saveScene(editedOf(two).scene);
    expect(await two.bed.page().store.openLast()).toBe("busy");
  });
});

describe("a take with a crop that is replaced", () => {
  const cropped = async () => {
    const two = await twoTakes();
    return { ...two, state: editedOf(two) };
  };
  const statusOf = ({ scene }: TheaterDocumentState, takeId: string) =>
    scene.takes.find((take) => take.takeId === takeId);

  // Why this test matters: the second at which it goes on is one of the scene.
  // Taken for one of the recording, the older take would end elsewhere.
  it("ends where another one goes on from it, before, in and behind the crop", async () => {
    const { store, state, jester, blocks, bed } = await cropped();
    const was = statusOf(state, jester)!;
    for (const atS of [4, 5.7, 6.2, 7]) {
      const take = await record(store, 3, { actorId: "jester", startS: atS });
      await store.save(take.takeId);
      const before = await recordings(bed, store.sceneId);
      const waits = reduce(
        state,
        act.takeRecorded({ ...take, continuesId: jester, leftAtS: atS }),
      );
      const kept = reduce(waits, act.takeKept(take));
      const cut = statusOf(kept, jester)!;
      expect(cut.status).toBe("kept");
      expect(cut.startS + cut.lengthS).toBeCloseTo(atS, 6);
      // What still plays of it is what played there before.
      const all = speechesIn(state.scene, blocks).slice(2);
      const left = speechesIn({ ...kept.scene, takes: [cut] }, blocks);
      left.forEach(([at], i) => expect(at).toBeCloseTo(all[i]![0]!, 3));
      await store.saveScene(kept.scene);
      expect(rounded(await storedScene(bed.disk, store.sceneId))).toEqual(
        rounded(kept.scene),
      );
      // Its rest comes back with the crop in it.
      const gone = [
        act.takeDeleted(take),
        act.restBrought({ takeId: jester, recordedS: 5 }),
      ].reduce(reduce, kept);
      expect(statusOf(gone, jester)!.lengthS).toBeCloseTo(was.lengthS, 6);
      expect(statusOf(gone, jester)!.pauses).toEqual(was.pauses);
      expect(statusOf(reduce(kept, act.undone()), jester)).toEqual(was);
      expect(await recordings(bed, store.sceneId)).toEqual(before);
    }
  });

  it("comes back from the bin as it was, also after a restart", async () => {
    const { store, state, jester, bed, page } = await cropped();
    const was = statusOf(state, jester)!;
    const take = await record(store, 5, {
      ...{ actorId: "jester", startS: 2.5, againId: jester },
    });
    await store.save(take.takeId);
    let next = reduce(state, act.takeRecorded(take));
    next = reduce(next, act.takeKept(take));
    expect(statusOf(next, jester)).toEqual({ ...was, status: "replaced" });
    await store.saveScene(next.scene);
    const before = await recordings(bed, store.sceneId);
    page.die();
    const { scene } = await opened(bed.page());
    next = reduce(undefined, act.sceneOpened(scene));
    next = [act.binOffered(), act.takeBroughtBack()].reduce(reduce, next);
    expect(next.draft?.takeId).toBe(jester);
    next = reduce(next, act.takeKept({ takeId: jester }));
    const is = statusOf(next, jester)!;
    expect(is.status).toBe("kept");
    expect(is.pauses).toEqual(was.pauses);
    expect(is.startS).toBe(was.startS);
    expect(is.lengthS).toBeCloseTo(was.lengthS, 6);
    expect(await recordings(bed, store.sceneId)).toEqual(before);
  });
});

const isEdit = isAnyOf(
  act.speechMoved,
  act.speechCropped,
  act.undone,
  act.takeBroughtBack,
);

/** The scene of a page that opens on `page`, with what it does to the disk. */
async function keeperOn(page: TheaterPage) {
  const store = configureStore({
    reducer: {
      page: pageReducer,
      theater(
        s: ReturnType<typeof theaterReducer> | undefined,
        action: UnknownAction,
      ) {
        const next = theaterReducer(s, action);
        // What a page has only in AR is done here without it.
        return isEdit(action)
          ? { ...next, document: reduce(next.document, action) }
          : next;
      },
    },
  });
  const keeper = createSceneKeeper({
    device: theaterPhone(page).device,
    log: createTheaterLog(NOW, () => 0),
    state: store.getState,
    dispatch: store.dispatch,
    step: () => false,
    finished: () => Promise.resolve(),
    opened: () => undefined,
  });
  await keeper.open();
  await keeper.written();
  return {
    keeper,
    now: () => store.getState().theater.document,
    /** Does all of it, and stores it as the page does after each edit. */
    async edit(...edits: UnknownAction[]) {
      for (const edit of edits) {
        const before = store.getState().theater.document;
        store.dispatch(edit);
        expect(store.getState().theater.document).not.toBe(before);
      }
      keeper.saveScene();
      await keeper.written();
    },
  };
}

describe("a take that nobody decided about and that was moved and cropped", () => {
  /** The king and the jester, and behind them the king again: that one waits
   *  for its decision, and no page has stored it. */
  async function waiting() {
    const two = await twoTakes();
    const { bed, page, store, jester } = two;
    const take = await record(store, 5, { startS: 10 });
    await store.flush();
    page.die();
    const blocks = { ...two.blocks, [take.takeId]: two.blocks[jester]! };
    const speech = { takeId: take.takeId, index: 1 };
    const crop = act.speechCropped({ speech, end: "end", byS: -0.5, blocks });
    // Up to where the jester cuts in on the king, and the last one with him.
    const first = { takeId: jester, index: 0 };
    const pull = act.speechMoved({ speech: first, byS: -2.5, blocks });
    const { sceneId } = store;
    const before = await recordings(bed, sceneId);
    return { bed, sceneId, take, crop, pull, before };
  }
  const partsOf = ({ scene, draft }: TheaterDocumentState) => {
    const times = [...scene.takes, ...(draft === null ? [] : [draft])];
    return times.map(({ startS, lengthS, pauses = [] }) => [
      startS,
      lengthS,
      pauses.length,
    ]);
  };
  const WAS = [
    [0, 5, 0],
    [5, 5, 0],
    [10, 5, 0],
  ];

  // Why this test matters: the others that moved with it are stored where they
  // are now. The take alone at its old second, whole again, would be another
  // play than the one that was shown, and keeping it could replace others.
  it("is found with the others as they all were or as they all are, wherever the page dies", async () => {
    const found = { was: 0, is: 0 };
    let steps = 0;
    for (let step = 0; step <= steps; step++) {
      const { bed, sceneId, take, crop, pull, before } = await waiting();
      const page = bed.page();
      const { edit, now } = await keeperOn(page);
      expect(partsOf(now())).toEqual(WAS);
      expect(now().draft?.takeId).toBe(take.takeId);
      const first = page.steps.length;
      // The first time to the end, to know how many steps there are.
      if (step > 0) page.dieAt = first + step - 1;
      await edit(crop, pull);
      if (step === 0) steps = page.steps.length - first;
      const shown = takesReplacedBy(now().scene, now().draft!);
      const is = partsOf(now());
      // Moved, and with a rest where its last word was cropped.
      expect(is[2]).toEqual([7.5, 5, 1]);
      page.die();

      const next = await keeperOn(bed.page());
      const isInBin = next.now().draft === null;
      found[isInBin ? "is" : "was"] += 1;
      expect(await recordings(bed, sceneId)).toEqual(before);
      expect(partsOf(next.now()), `step ${step}`).toEqual(isInBin ? is : WAS);
      if (isInBin) {
        await next.edit(act.takeBroughtBack({ takeId: take.takeId }));
      }
      expect(next.now().draft?.takeId).toBe(take.takeId);
      expect(takesReplacedBy(next.now().scene, next.now().draft!)).toEqual(
        shown,
      );
    }
    expect(Math.min(...Object.values(found))).toBeGreaterThan(0);
  });

  it("waits again where it was recorded once the edits are undone", async () => {
    const { bed, sceneId, take, crop, pull, before } = await waiting();
    const page = bed.page();
    const { edit, now } = await keeperOn(page);
    await edit(crop, pull);
    await edit(act.undone());
    expect(now().draft).toMatchObject({ takeId: take.takeId, startS: 10 });
    const stored = await storedScene(bed.disk, sceneId);
    expect(stored.takes.map((one) => one.status)).toEqual([
      "kept",
      "kept",
      "dropped",
    ]);
    await edit(act.undone());
    page.die();
    const next = await keeperOn(bed.page());
    expect(partsOf(next.now())).toEqual(WAS);
    expect(next.now().draft?.takeId).toBe(take.takeId);
    expect(await recordings(bed, sceneId)).toEqual(before);
  });
});
