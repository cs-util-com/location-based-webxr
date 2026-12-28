/**
 * Why this test matters: a scene goes from phone to phone as a file, again and
 * again. Whatever was done to it before, it must arrive as it left, and the
 * tenth copy must be as good as the first.
 */
import fc from "fast-check";
import { expect, it } from "vitest";
import {
  bytesOf,
  openLast,
  sliceOf,
  startOf,
  theaterBed,
  trackOf,
} from "../test-support/theater-bed";
import { pngBlob } from "../test-support/png-blob";
import {
  castInUse,
  keptTakes,
  NEW_SCENE,
  theaterDocumentActions as act,
  theaterDocumentReducer as reduce,
  withoutBin,
  type NewTake,
  type TheaterDocumentState,
} from "../theater-document";
import { exportScene } from "./scene-export";
import type { HeldScene } from "./scene-store";

const NOW = new Date(2026, 0, 2, 3, 4);

type Edit =
  | {
      readonly do: "record";
      readonly actorId: string;
      readonly startS: number;
      readonly slices: number;
      readonly fate: "kept" | "dropped" | "waits" | "cut off";
      /** The kept take that it goes on from, one second into it. */
      readonly after: number | null;
    }
  | { readonly do: "pin"; readonly pick: number; readonly atS: number }
  | { readonly do: "tune"; readonly actorId: string; readonly to: number }
  | { readonly do: "delete"; readonly pick: number }
  | { readonly do: "name"; readonly text: string }
  /** Somebody new, drawn, who may act and may go again. */
  | {
      readonly do: "draw";
      readonly acts: "never" | "kept" | "deleted";
      readonly isRemoved: boolean;
    }
  | { readonly do: "undo" };

const actorId = fc.constantFrom("king", "jester", "squirrel");
const recording: fc.Arbitrary<Edit> = fc.record({
  do: fc.constant("record" as const),
  actorId,
  startS: fc.double({ min: 0, max: 20, noNaN: true }),
  slices: fc.integer({ min: 1, max: 3 }),
  fate: fc.constantFrom("kept", "kept", "kept", "dropped", "waits", "cut off"),
  after: fc.option(fc.nat({ max: 3 }), { nil: null }),
});
const edits = fc.array(
  fc.oneof(
    recording,
    recording,
    fc.record({
      do: fc.constant("pin" as const),
      pick: fc.nat({ max: 3 }),
      atS: fc.constantFrom(-1, 0, 0.5, 1),
    }),
    fc.record({
      do: fc.constant("tune" as const),
      actorId,
      to: fc.nat({ max: 3 }),
    }),
    fc.record({ do: fc.constant("delete" as const), pick: fc.nat({ max: 3 }) }),
    fc.record({
      do: fc.constant("name" as const),
      text: fc.string({ unit: "grapheme", maxLength: 50 }),
    }),
    fc.record({
      do: fc.constant("draw" as const),
      acts: fc.constantFrom("never", "kept", "deleted"),
      isRemoved: fc.boolean(),
    }),
    fc.constant({ do: "undo" as const }),
  ),
  { minLength: 1, maxLength: 12, size: "max" },
);

const king = { do: "record", actorId: "king", startS: 0, slices: 3 } as const;
/** Everything that is special at once, so that no run is without it. */
const EVERYTHING: Edit[] = [
  { ...king, fate: "kept", after: null },
  { ...king, fate: "kept", after: 0 },
  { ...king, startS: 40, fate: "kept", after: null },
  { do: "pin", pick: 0, atS: 0.5 },
  { do: "pin", pick: 1, atS: 0.5 },
  { do: "tune", actorId: "king", to: 2 },
  { ...king, actorId: "jester", fate: "waits", after: null },
  { ...king, actorId: "jester", fate: "cut off", after: null },
  { ...king, actorId: "squirrel", fate: "dropped", after: null },
  { do: "delete", pick: 2 },
  { do: "draw", acts: "kept", isRemoved: false },
  { do: "draw", acts: "deleted", isRemoved: true },
  { do: "draw", acts: "never", isRemoved: true },
  { do: "name", text: "A play" },
];

/** Two undos take out somebody who was drawn and of whom a take waits: only
 *  that take still needs the picture. */
const UNDONE_UNDER_A_TAKE: Edit[] = [
  { do: "draw", acts: "kept", isRemoved: false },
  { ...king, fate: "waits", after: 0 },
  { do: "undo" },
  { do: "undo" },
];

/** Records a take and decides about it. */
async function recorded(
  store: HeldScene,
  s: TheaterDocumentState,
  edit: Extract<Edit, { do: "record" }>,
): Promise<TheaterDocumentState> {
  const older = keptTakes(s.scene)[edit.after ?? Infinity];
  const start = startOf({
    actorId: older?.actorId ?? edit.actorId,
    startS: older === undefined ? edit.startS : older.startS + 1,
    ...(older === undefined
      ? {}
      : {
          continuesId: older.takeId,
          joint: { shift: [1, 0, 2], turn: 0.5, around: [0, 1] },
        }),
  });
  const live = await store.begin(start);
  const { slices, fate } = edit;
  for (let n = 0; n < slices; n++) live.add(sliceOf(n), trackOf(n + 1));
  if (fate === "cut off") {
    // Its slices are on their way to the disk by themselves.
    await new Promise((resolve) => setTimeout(resolve, 0));
    return s;
  }
  live.end(slices, { voiceS: 10 + slices, poseMs: 70_000 }, trackOf(slices));
  await store.save(live.takeId);
  if (fate === "waits") return s;
  const { stand: _stand, ...rest } = start;
  const take: NewTake = {
    takeId: live.takeId,
    actorId: rest.actorId,
    startS: rest.startS,
    lengthS: slices,
    againId: rest.againId,
    ...(rest.continuesId === undefined
      ? {}
      : { continuesId: rest.continuesId }),
    ...(rest.joint === undefined ? {} : { joint: rest.joint }),
  };
  const offered = reduce(s, act.takeRecorded(take));
  return fate === "kept"
    ? reduce(offered, act.takeKept(take))
    : reduce(offered, act.takeDropped());
}

let drawings = 0;
/** Puts somebody drawn into the play. */
async function drawn(
  store: HeldScene,
  s: TheaterDocumentState,
  { acts, isRemoved }: Extract<Edit, { do: "draw" }>,
): Promise<TheaterDocumentState> {
  const actorId = `drawn${drawings++}`;
  await store.savePicture(actorId, pngBlob(drawings, 9));
  const figure = {
    ...{ figureId: actorId, heightM: 1.1, crownTop: 0.1, neck: 0.4 },
  };
  let now = reduce(s, act.actorAdded({ actorId, name: "Ada", figure }));
  if (acts !== "never") {
    const edit = { ...king, actorId, fate: "kept", after: null } as const;
    now = await recorded(store, now, edit);
    const { takeId } = keptTakes(now.scene).at(-1)!;
    if (acts === "deleted") now = reduce(now, act.takeDeleted({ takeId }));
  }
  return isRemoved ? reduce(now, act.actorRemoved({ actorId })) : now;
}

function done(
  s: TheaterDocumentState,
  edit: Exclude<Edit, { do: "record" | "draw" }>,
): TheaterDocumentState {
  const picked = (pick: number): string =>
    keptTakes(s.scene)[pick]?.takeId ?? "none";
  switch (edit.do) {
    case "pin": {
      const { atS } = edit;
      const pin = {
        atS,
        shift: [1, 2, 3],
        turn: 1,
        size: 2,
        nod: 0.1,
      } as const;
      return reduce(
        s,
        act.pinSet({
          takeId: picked(edit.pick),
          pin: { ...pin, roll: 0, lookAt: "jester" },
          around: [0, 1, 2],
        }),
      );
    }
    case "tune": {
      const settings = edit.to === 0 ? null : { amount: edit.to, isOn: true };
      const tuning = { actorId: edit.actorId, of: "voice", settings } as const;
      return reduce(s, act.settingsSet(tuning));
    }
    case "delete":
      return reduce(s, act.takeDeleted({ takeId: picked(edit.pick) }));
    case "name":
      return reduce(s, act.sceneNamed(edit.text));
    case "undo":
      return reduce(s, act.undone());
  }
}

/** All that a scene is for whoever plays it, but for its own id. */
async function heardAndSeen(held: HeldScene) {
  const { scene, found, read, readPicture, unusable } = held;
  const ids = [...keptTakes(scene), ...found].map((take) => take.takeId);
  const takes = ids.map(async (takeId) => {
    const { voice, ...take } = (await read(takeId))!;
    return { ...take, voice: await bytesOf(voice) };
  });
  const pictures = (scene.figures ?? []).map(async ({ figureId }) =>
    bytesOf((await readPicture(figureId))!),
  );
  return {
    ...{ scene, found, unusable, takes: await Promise.all(takes) },
    pictures: await Promise.all(pictures),
  };
}

/** The file of a scene as it was opened. Like the page it names the takes that
 *  wait: somebody who is out of the play may be there for one of them only. */
async function fileOf(held: HeldScene, log: string): Promise<Blob> {
  const undecided = {
    unusable: held.unusable.map((one) => one.takeId),
    waiting: held.found,
  };
  return (await exportScene(held, held.scene, log, NOW, undecided)).blob;
}

/** The scene of `file` on another phone, and the file that this one makes. */
async function passedOn(file: Blob) {
  const page = theaterBed().page();
  const outcome = await page.store.importFile(file);
  if (outcome.is !== "imported") return outcome;
  expect(outcome.skipped).toBe(0);
  const scene = await openLast(page);
  expect(scene.sceneId).toBe(outcome.sceneId);
  const blob = await fileOf(scene, page.log.text());
  return { is: outcome.is, heard: await heardAndSeen(scene), blob };
}

it("is the same scene after any number of files", async () => {
  const seen = { imported: 0, cut: 0, waiting: 0, pinned: 0, drawn: 0 };
  await fc.assert(
    fc.asyncProperty(edits, async (all) => {
      const bed = theaterBed();
      const page = bed.page();
      const store = await openLast(page);
      let s = reduce(undefined, act.sceneOpened(store.scene));
      for (const edit of all) {
        if (edit.do === "record") s = await recorded(store, s, edit);
        else if (edit.do === "draw") s = await drawn(store, s, edit);
        else s = done(s, edit);
      }
      await store.saveScene(s.scene);
      page.die();

      // As the next page finds it, with the takes that wait.
      const next = bed.page();
      const from = await openLast(next);
      const before = await heardAndSeen(from);
      const first = await passedOn(await fileOf(from, ""));
      const kept = keptTakes(from.scene);
      const isEmpty =
        kept.length + from.found.length === 0 &&
        from.scene.name === undefined &&
        from.scene.actors.length === NEW_SCENE.actors.length;
      expect(first.is).toBe(isEmpty ? "refused" : "imported");
      if (!("heard" in first)) return;
      const { heard } = first;
      // The bin stays at home, with what only it is needed for.
      const purged = castInUse(withoutBin(from.scene), from.found);
      const isLeft = new Set(purged.figures);
      const pictures = before.pictures.filter((_, i) =>
        isLeft.has(from.scene.figures![i]!),
      );
      const takes = before.takes.map((take, i) => {
        const isCut = (kept[i]?.lengthS ?? take.recordedS) < take.recordedS;
        if (!isCut) return take;
        seen.cut += 1;
        // The voice behind a cut is not handed on; the end says so.
        const { recordedS, voiceChunks, voice } = heard.takes[i]!;
        const left = take.voice.slice(0, voice.length);
        return { ...take, recordedS, voiceChunks, voice: left };
      });
      expect(heard).toEqual({
        scene: { ...purged, importedFrom: from.sceneId },
        found: before.found,
        unusable: [],
        takes,
        pictures,
      });
      expect(pictures).toHaveLength(isLeft.size);
      const second = await passedOn(first.blob);
      expect(second).toMatchObject({ is: "imported", heard });
      seen.imported += 1;
      seen.waiting += from.found.length;
      seen.drawn += pictures.length;
      seen.pinned += JSON.stringify(heard.scene).includes('"pins"') ? 1 : 0;
    }),
    { numRuns: 60, examples: [[EVERYTHING], [UNDONE_UNDER_A_TAKE]] },
  );
  for (const count of Object.values(seen)) expect(count).toBeGreaterThan(0);
}, 60_000);
