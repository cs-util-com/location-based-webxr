/**
 * Why these tests matter: this slice decides which takes are in the scene. A
 * take that leaves it without a word is a recording a person has lost.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  binToOffer,
  freeFrom,
  keptTakes,
  lastDropped,
  NEW_SCENE,
  parseTheaterScene,
  takesReplacedBy,
  theaterDocumentActions as act,
  theaterDocumentReducer as reduce,
  type ActorBase,
  type NewTake,
  type Pin,
  type TheaterDocumentState,
} from "./theater-document";

type Action = Parameters<typeof reduce>[1];

/** Every action has to change something, or the test tests nothing. */
function run(
  actions: readonly Action[],
  from: TheaterDocumentState = reduce(undefined, { type: "start" }),
): TheaterDocumentState {
  let state = from;
  for (const action of actions) {
    const next = reduce(state, action);
    if (next === state) throw new Error(`${action.type} changed nothing`);
    state = next;
  }
  return state;
}

/** A take of ten seconds unless told otherwise. */
const take = (takeId: string, more: Partial<NewTake> = {}): NewTake => ({
  takeId,
  actorId: "king",
  startS: 0,
  lengthS: 10,
  againId: null,
  ...more,
});
const kept = (t: NewTake): Action[] => [
  act.takeRecorded(t),
  act.takeKept({ takeId: t.takeId }),
];
const dropped = (t: NewTake): Action[] => [
  act.takeRecorded(t),
  act.takeDropped(),
];
const statuses = ({ scene }: TheaterDocumentState): Record<string, string> =>
  Object.fromEntries(scene.takes.map((t) => [t.takeId, t.status]));

describe("a new scene", () => {
  it("has the three figures the app draws itself, and no take", () => {
    const { scene, draft } = run([]);
    expect(scene.actors.map((a) => a.libraryId)).toEqual([
      "builtin:king",
      "builtin:jester",
      "builtin:squirrel",
    ]);
    expect(scene.takes).toEqual([]);
    expect(draft).toBeNull();
    expect(parseTheaterScene(NEW_SCENE)).toEqual(NEW_SCENE);
  });
});

describe("keeping a take", () => {
  // Why this test matters: a new take never replaces an old one silently. The
  // old one is told as replaced, and an undo brings it back.
  it("replaces what it overlaps, until that is undone", () => {
    const state = run([
      ...kept(take("a")),
      ...kept(take("b", { startS: 10 })),
      ...kept(take("jester", { actorId: "jester" })),
      ...kept(take("c", { startS: 5 })),
    ]);
    expect(statuses(state)).toEqual({
      a: "replaced",
      b: "replaced",
      jester: "kept",
      c: "kept",
    });
    const undone = run([act.undone()], state);
    expect(statuses(undone)).toEqual({
      a: "kept",
      b: "kept",
      jester: "kept",
      c: "deleted",
    });
    expect(statuses(run([act.redone()], undone))).toEqual(statuses(state));
  });

  // Why this test matters: a person who retakes the king and starts later
  // would otherwise have him twice in the scene.
  it("replaces the take it was made again for, also without overlap", () => {
    const again = take("b", { startS: 30, againId: "a" });
    const before = run(kept(take("a")));
    expect(takesReplacedBy(before.scene, again).map((t) => t.takeId)).toEqual([
      "a",
    ]);
    const state = run(kept(again), before);
    expect(statuses(state)).toEqual({ a: "replaced", b: "kept" });
    expect(statuses(run([act.undone()], state))["a"]).toBe("kept");
  });

  // Why this test matters: a person who goes on right where a take ended would
  // otherwise take it out of the scene.
  it("leaves takes that only touch it", () => {
    const state = run([
      ...kept(take("a")),
      ...kept(take("c", { startS: 20 })),
      ...kept(take("b", { startS: 10 })),
    ]);
    expect(keptTakes(state.scene).map((t) => t.takeId)).toEqual([
      "a",
      "c",
      "b",
    ]);
  });

  // Why this test matters: an answer of the storage can come after the person
  // has gone on; it must not keep a take nobody decided about.
  it("keeps the take it names and no other", () => {
    const state = run([act.takeRecorded(take("a"))]);
    expect(reduce(state, act.takeKept({ takeId: "b" }))).toBe(state);
    const none = run(kept(take("a")));
    expect(reduce(none, act.takeKept({ takeId: "a" }))).toBe(none);
  });
});

describe("undo and redo", () => {
  // Why this test matters: Delete asks no question, so undo is the only way
  // back to the take.
  it("brings a deleted take back, and takes the undo back too", () => {
    const state = run([...kept(take("a")), act.takeDeleted({ takeId: "a" })]);
    expect(statuses(state)).toEqual({ a: "deleted" });
    const undone = run([act.undone()], state);
    expect(statuses(undone)).toEqual({ a: "kept" });
    expect(statuses(run([act.redone()], undone))).toEqual({ a: "deleted" });
  });

  // Why this test matters: a redo of a step that no longer fits would put a
  // second king over the one just kept.
  it("has nothing to redo once a new take is kept", () => {
    const state = run([
      ...kept(take("a")),
      act.undone(),
      act.redone(),
      act.undone(),
      ...kept(take("b")),
    ]);
    expect(state.future).toEqual([]);
    expect(reduce(state, act.redone())).toBe(state);
    expect(statuses(state)).toEqual({ a: "deleted", b: "kept" });
    expect(statuses(run([act.undone()], state))).toEqual({
      a: "deleted",
      b: "deleted",
    });
  });

  // Why this test matters: the buttons name the step. A wrong name leads a
  // person to undo what they wanted to keep.
  it("says what it would undo and redo", () => {
    const state = run([
      ...kept(take("a")),
      act.takeDeleted({ takeId: "a" }),
      act.undone(),
    ]);
    expect(state.past.at(-1)).toMatchObject({ kind: "keep", actorId: "king" });
    expect(state.future.at(-1)).toMatchObject({
      kind: "delete",
      actorId: "king",
    });
  });

  // Why this test matters: a second tap on Undo comes after the last step.
  it("does nothing at either end", () => {
    const state = run([]);
    expect(reduce(state, act.undone())).toBe(state);
    expect(reduce(state, act.redone())).toBe(state);
  });
});

describe("a dropped take", () => {
  // Why this test matters: Retake is one tap away from Keep.
  it("can be brought back, the last one first", () => {
    const again = take("b", { againId: "a", startS: 3 });
    const state = run([
      ...dropped(take("a")),
      ...dropped(again),
      act.takeBroughtBack(),
    ]);
    expect(state.draft).toEqual(again);
    expect(statuses(state)).toEqual({ a: "dropped" });
  });

  // Why this test matters: a person compares two tries by going back and
  // forth, and neither may be lost on the way.
  it("changes places with the one that waits", () => {
    let state = run([
      ...dropped(take("a")),
      ...dropped(take("b")),
      act.takeRecorded(take("c")),
    ]);
    const seen: (string | undefined)[] = [];
    for (let i = 0; i < 4; i++) {
      seen.push(state.draft?.takeId);
      state = run([act.takeBroughtBack()], state);
    }
    expect(seen).toEqual(["c", "b", "a", "c"]);
    expect(Object.keys(statuses(state)).sort()).toEqual(["a", "c"]);
  });

  // Why this test matters: the person has decided. Offering the old try again
  // at a later start would ask the same question for ever.
  it("is deleted when a take is kept, and is not offered again later", () => {
    const state = run([...dropped(take("a")), ...kept(take("b"))]);
    expect(statuses(state)).toEqual({ a: "deleted", b: "kept" });
    const later = run([act.sceneOpened(parseTheaterScene(state.scene))]);
    expect(lastDropped(later.scene)).toBeUndefined();
    expect(reduce(later, act.takeBroughtBack())).toBe(later);
    // An undo is about the scene, not about what was offered.
    expect(statuses(run([act.undone()], state))["a"]).toBe("deleted");
  });

  it("is still offered after a restart when no take was kept since", () => {
    const state = run(dropped(take("a")));
    const later = run([
      act.sceneOpened(parseTheaterScene(state.scene)),
      act.takeBroughtBack(),
    ]);
    expect(later.draft).toEqual(take("a"));
  });

  // Why this test matters: the undo list ends with the page. Without another
  // way back, a take that was replaced or deleted before a reload could only
  // be deleted for good.
  it("is offered again from the bin after a restart, with all others in it", () => {
    const state = run([
      ...kept(take("a")),
      ...kept(take("b")),
      ...kept(take("c", { actorId: "jester" })),
      act.takeDeleted({ takeId: "c" }),
      ...dropped(take("d")),
      ...kept(take("e", { startS: 50 })),
    ]);
    const bin = { a: "replaced", c: "deleted", d: "deleted" };
    expect(statuses(state)).toEqual({ ...bin, b: "kept", e: "kept" });
    let later = run([
      act.sceneOpened(parseTheaterScene(state.scene)),
      act.binOffered(),
      act.takeBroughtBack(),
    ]);
    const seen: (string | undefined)[] = [];
    for (let i = 0; i < 4; i++) {
      seen.push(later.draft?.takeId);
      later = run([act.takeBroughtBack()], later);
    }
    expect(seen).toEqual(["d", "c", "a", "d"]);
    // Kept, it takes its place again, and an undo leads back.
    const back = run([act.takeBroughtBack()], later);
    expect(back.draft?.takeId).toBe("a");
    const again = run([act.takeKept({ takeId: "a" })], back);
    expect(statuses(again)).toMatchObject({ a: "kept", b: "replaced" });
    expect(statuses(run([act.undone()], again))).toMatchObject({
      a: "deleted",
      b: "kept",
    });
  });

  // Why this test matters: an undo or a redo sets the take of its step. One
  // that waits for its decision meanwhile is in no list, and the step would
  // fail on it.
  it("is not offered from the bin while an undo or a redo leads to it", () => {
    const deleted = run([...kept(take("a")), act.takeDeleted({ takeId: "a" })]);
    expect(binToOffer(deleted)).toEqual([]);
    expect(reduce(deleted, act.binOffered())).toBe(deleted);
    const undone = run([...kept(take("a")), act.undone()]);
    expect(reduce(undone, act.binOffered())).toBe(undone);
    // Another step ends the redo: now nothing else leads back.
    const later = run(kept(take("b", { startS: 50 })), undone);
    expect(binToOffer(later).map((t) => t.takeId)).toEqual(["a"]);
    expect(statuses(run([act.binOffered()], later))).toEqual({
      a: "dropped",
      b: "kept",
    });
  });

  // Why this test matters: whoever plays the king is offered the king's take,
  // not the one another character dropped later.
  it("is told per actor", () => {
    const { scene } = run([
      ...dropped(take("a")),
      ...dropped(take("b", { actorId: "jester" })),
    ]);
    expect(lastDropped(scene)?.takeId).toBe("b");
    expect(lastDropped(scene, "king")?.takeId).toBe("a");
    expect(lastDropped(scene, "squirrel")).toBeUndefined();
  });
});

describe("a take that waits", () => {
  // Why this test matters: a second recording that took its place would leave
  // the first one with nothing that points to it.
  it("is not pushed out by another", () => {
    const state = run([act.takeRecorded(take("a"))]);
    expect(reduce(state, act.takeRecorded(take("b")))).toBe(state);
  });

  // Why these tests matter: each of these, once in the scene, makes its file
  // unreadable, and with it every other take.
  it.each([
    ["an id that is there already", { takeId: "old" }],
    ["an id that is no folder name", { takeId: "../old" }],
    ["an actor nobody knows", { actorId: "queen" }],
    ["no length", { lengthS: 0 }],
    ["a start that is not a number", { startS: Number.NaN }],
    ["a start before the scene", { startS: -1 }],
    ["a path as the take before it", { againId: "../x" }],
    ["an empty name as the take before it", { againId: "" }],
    [
      "a number as the take before it",
      { againId: 3 as unknown as NewTake["againId"] },
    ],
  ])("is not taken with %s", (_name, wrong) => {
    const state = run(kept(take("old")));
    expect(reduce(state, act.takeRecorded(take("new", wrong)))).toBe(state);
  });
});

describe("a take found in its folder after a crash", () => {
  // Why this test matters: the scene file is written after the take, so the
  // folder may name a take the scene never got. Kept like that, the file
  // would name one that does not exist.
  it("forgets the take it was made for when the scene does not know it", () => {
    const found = act.takeRecorded(take("b", { againId: "a" }));
    expect(run([found]).draft?.againId).toBeNull();
    expect(run([...kept(take("a")), found]).draft?.againId).toBe("a");
  });
});

describe("opening another scene", () => {
  const other = { ...NEW_SCENE, actors: NEW_SCENE.actors.slice(0, 1) };

  // Why this test matters: a take that waits is in no scene file yet. Another
  // scene in its place would leave nothing that points to it.
  it("waits until the take that waits is decided", () => {
    const state = run([...kept(take("a")), act.takeRecorded(take("b"))]);
    expect(reduce(state, act.sceneOpened(other))).toBe(state);
    for (const decided of [act.takeKept({ takeId: "b" }), act.takeDropped()]) {
      const opened = run([decided, act.sceneOpened(other)], state);
      expect(opened).toEqual({
        scene: other,
        draft: null,
        past: [],
        future: [],
      });
    }
  });
});

describe("deleting the scene", () => {
  // Why this test matters: everything of it goes, the take that waits too. An
  // undo that still knew one of them would name a voice that is gone.
  it("begins anew, also while a take waits", () => {
    const edits = [...kept(take("a")), act.takeDeleted({ takeId: "a" })];
    const state = run([...edits, act.takeRecorded(take("b"))]);
    const after = reduce(state, act.sceneDeleted());
    expect(after).toEqual(reduce(undefined, { type: "" }));
    expect(reduce(after, act.undone())).toBe(after);
  });
});

describe("deleting", () => {
  // Why this test matters: an undo of a delete makes a take kept. For one that
  // was never in the scene it would put it there.
  it("takes out only a take of the scene", () => {
    const state = run([...kept(take("a")), ...dropped(take("b"))]);
    for (const takeId of ["b", "nobody"]) {
      expect(reduce(state, act.takeDeleted({ takeId }))).toBe(state);
    }
  });
});

describe("purging", () => {
  // Why this test matters: the files go with the entry. A take that is still
  // to be seen in the scene or waits for its decision would be lost.
  it("removes takes for good, but none of the scene and not the waiting one", () => {
    const state = run([
      ...kept(take("a")),
      ...kept(take("b", { againId: "a" })),
      act.takeRecorded(take("c", { againId: "a" })),
    ]);
    const purged = run([act.takesPurged({ takeIds: ["a", "b", "c"] })], state);
    expect(statuses(purged)).toEqual({ b: "kept" });
    expect(purged.scene.takes[0]!.againId).toBeNull();
    expect(purged.draft).toEqual(take("c"));
    expect(reduce(purged, act.takesPurged({ takeIds: ["b", "c", "x"] }))).toBe(
      purged,
    );
  });

  // Why this test matters: the newest king was deleted and purged. The undo
  // of keeping him must still give back the one he had replaced.
  it("leaves an undo what it did to the other takes", () => {
    const state = run([
      ...kept(take("a")),
      ...kept(take("b")),
      act.takeDeleted({ takeId: "b" }),
      act.takesPurged({ takeIds: ["b"] }),
    ]);
    expect(state.past).toHaveLength(2);
    expect(statuses(run([act.undone()], state))).toEqual({ a: "kept" });
  });

  // Why this test matters: a redo without the purged take would take the old
  // king out and put nobody in his place.
  it("ends the redo at the step of a purged take", () => {
    const undone = run([
      ...kept(take("a")),
      ...kept(take("b")),
      ...kept(take("c", { startS: 5 })),
      act.undone(),
      act.undone(),
    ]);
    const state = run([act.takesPurged({ takeIds: ["c"] })], undone);
    expect(state.future).toHaveLength(1);
    const redone = run([act.redone()], state);
    expect(statuses(redone)).toEqual({ a: "replaced", b: "kept" });
    // The step after it goes too: keeping c did not name a, which b had
    // replaced, so that c would now lie over a.
    const none = run([act.takesPurged({ takeIds: ["b"] })], undone);
    expect(none.future).toEqual([]);
    expect(statuses(none)).toEqual({ a: "kept", c: "deleted" });
  });
});

/** Where a figure stands that nobody moved, `atS` seconds into its take. */
const pin = (atS: number, more: Partial<Pin> = {}): Pin => ({
  atS,
  shift: [0, 0, 0],
  turn: 0,
  size: 1,
  nod: 0,
  roll: 0,
  lookAt: null,
  ...more,
});
const pinned = (takeId: string, one: Pin): Action =>
  act.pinSet({ takeId, pin: one, around: [1, 2] });
const baseOf = ({ scene }: TheaterDocumentState, actorId = "king") =>
  scene.actors.find((actor) => actor.actorId === actorId)!.base;
const pinsOf = ({ scene }: TheaterDocumentState, takeId: string) =>
  scene.takes.find((t) => t.takeId === takeId)!.pins;

describe("pinning a figure", () => {
  it("makes the first pin the actor's base, the next ones the take's", () => {
    const state = run([
      ...kept(take("a")),
      ...kept(take("j", { actorId: "jester" })),
      pinned("a", pin(3)),
      pinned("a", pin(7)),
      pinned("a", pin(-1)),
    ]);
    expect(baseOf(state)).toEqual({ ...pin(3), takeId: "a", around: [1, 2] });
    expect(pinsOf(state, "a")).toEqual([pin(-1), pin(7)]);
    expect(baseOf(state, "jester")).toBeUndefined();
  });

  it("changes a pin that is there already", () => {
    const [up, right] = [
      { shift: [0, 1, 0] as const },
      { shift: [1, 0, 0] as const },
    ];
    const state = run([
      ...kept(take("a")),
      pinned("a", pin(3)),
      pinned("a", pin(7)),
      pinned("a", pin(3.01, up)),
      pinned("a", pin(6.98, right)),
    ]);
    expect(baseOf(state)!.shift).toEqual(up.shift);
    expect(pinsOf(state, "a")).toEqual([pin(6.98, right)]);
  });

  it("is undone and done again, step by step", () => {
    const states = [run(kept(take("a")))];
    for (const next of [
      pinned("a", pin(3)),
      pinned("a", pin(7)),
      pinned("a", pin(7, { size: 2 })),
      act.pinRemoved({ takeId: "a", atS: 7 }),
      act.pinRemoved({ takeId: "a", atS: 3 }),
    ]) {
      states.push(run([next], states.at(-1)));
    }
    const { past } = states.at(-1)!;
    expect(past.map((step) => step.kind)).toEqual([
      "keep",
      ...Array.from({ length: 5 }, () => "pin"),
    ]);
    // Nothing is left of them in the file.
    expect(states.at(-1)!.scene).toEqual(states[0]!.scene);
    let s = states.at(-1)!;
    for (const { scene } of states.slice(0, -1).reverse()) {
      s = run([act.undone()], s);
      expect(s.scene).toEqual(scene);
    }
    for (const { scene } of states.slice(1)) {
      s = run([act.redone()], s);
      expect(s.scene).toEqual(scene);
    }
  });

  it("outlives a take that is made again", () => {
    // Why this test matters: the squirrel sits on the sofa. Its next take has
    // to begin there too.
    const state = run([
      ...kept(take("a")),
      pinned("a", pin(3)),
      ...kept(take("b", { againId: "a" })),
    ]);
    expect(baseOf(state)!.takeId).toBe("a");
    // The old take is gone from the scene: only the actor leads to its base.
    const base: ActorBase = {
      ...pin(1),
      takeId: "b",
      around: [0, 0],
    };
    expect(
      baseOf(run([act.baseSet({ actorId: "king", base })], state)),
    ).toEqual(base);
    const without = run([act.baseSet({ actorId: "king", base: null })], state);
    expect(baseOf(without)).toBeUndefined();
    expect(baseOf(run([act.undone()], without))!.takeId).toBe("a");
  });

  it.each([
    ["a take that is not in the scene", pinned("b", pin(1))],
    ["nothing", pinned("none", pin(1))],
    ["a value that is no number", pinned("a", pin(NaN))],
    ["a moment no scene has", pinned("a", pin(1e7))],
    ["a figure without a size", pinned("a", pin(1, { size: 0 }))],
    ["an unknown actor", act.baseSet({ actorId: "me", base: null })],
    ["no base away", act.baseSet({ actorId: "king", base: null })],
    ["no pin away", act.pinRemoved({ takeId: "a", atS: 1 })],
  ])("does nothing to %s", (_, action) => {
    const before = run([...dropped(take("b")), ...kept(take("a"))]);
    expect(reduce(before, action)).toBe(before);
  });

  it("is forgotten with a take that is purged, and no other step is", () => {
    const state = run([
      ...kept(take("a")),
      pinned("a", pin(3)),
      pinned("a", pin(7)),
      ...kept(take("b", { againId: "a" })),
      act.takesPurged({ takeIds: ["a"] }),
    ]);
    expect(state.past.map((step) => step.kind)).toEqual(["pin", "keep"]);
    const undone = run([act.undone(), act.undone()], state);
    expect(baseOf(undone)).toBeUndefined();
  });
});

describe("the first free moment of an actor", () => {
  // Why this test matters: the next take begins there. A moment inside a take
  // of the same character would replace it.
  it("is past takes that touch, in whatever order they were kept", () => {
    const { scene } = run([
      ...kept(take("b", { startS: 10 })),
      ...kept(take("a")),
      ...kept(take("d", { startS: 30 })),
      ...kept(take("j", { actorId: "jester", startS: 20 })),
    ]);
    expect(freeFrom(scene, "king", 0)).toBe(20);
    expect(freeFrom(scene, "king", 20)).toBe(20);
    expect(freeFrom(scene, "king", 35)).toBe(40);
    expect(freeFrom(scene, "squirrel", 3)).toBe(3);
  });
});

describe("a scene file", () => {
  const king = { actorId: "king", libraryId: "builtin:king", name: "King" };
  const first = {
    takeId: "a",
    actorId: "king",
    startS: 0,
    lengthS: 10,
    againId: null,
    status: "kept",
  };
  const file = { version: 1, actors: [king], takes: [first] };
  /** A second take, right after the first one. */
  const withTake = (more: object) => ({
    ...file,
    takes: [first, { ...first, takeId: "b", startS: 10, ...more }],
  });
  const withActor = (more: object) => ({
    ...file,
    actors: [king, { ...king, actorId: "b", ...more }],
  });

  // Why this test matters: a field lost on reading is lost in the file too at
  // the next write.
  it("is read as it is", () => {
    for (const good of [file, withTake({}), withActor({})]) {
      expect(parseTheaterScene(JSON.parse(JSON.stringify(good)))).toEqual(good);
    }
  });

  // Why this test matters: a scene whose figure is not in this library is
  // still the person's recording. The host shows a placeholder.
  it("is read back with its pins", () => {
    const { scene } = run([
      ...kept(take("a")),
      pinned("a", pin(3, { lookAt: "jester" })),
      pinned("a", pin(-2, { shift: [1, 2, 3], turn: 1, size: 2 })),
    ]);
    const leftOut: string[] = [];
    const read = parseTheaterScene(JSON.parse(JSON.stringify(scene)), (where) =>
      leftOut.push(where),
    );
    expect(read).toEqual(scene);
    expect(leftOut).toEqual([]);
  });

  // Why this test matters: a refused file hides every take of the scene. That
  // one figure stands elsewhere is nothing beside it.
  it("loses only the pins that are broken, and says which", () => {
    const { scene } = run([
      ...kept(take("a")),
      ...kept(take("b", { startS: 20 })),
    ]);
    const base = { ...pin(1), takeId: "a", around: [0, 0] };
    const broken = {
      ...scene,
      actors: [
        { ...scene.actors[0], base: { ...base, around: [0] } },
        { ...scene.actors[1], base: { ...base, takeId: "../a" } },
        { ...scene.actors[2], base },
      ],
      takes: [
        {
          ...scene.takes[0],
          pins: [
            pin(5),
            null,
            { ...pin(6), shift: [0, 0] },
            { ...pin(6), shift: [0, "1", 0] },
            { ...pin(6), size: -1 },
            { ...pin(6), roll: null },
            { ...pin(6), lookAt: 7 },
            // The way to such a moment is looked at in steps of 0.1 s.
            pin(1e10),
            pin(-1e7),
            pin(5.01),
            pin(2),
          ],
        },
        { ...scene.takes[1], pins: "none" },
      ],
    };
    const leftOut: string[] = [];
    const read = parseTheaterScene(broken, (where) => leftOut.push(where));
    expect(read.actors.map((actor) => actor.base)).toEqual([
      undefined,
      undefined,
      base,
    ]);
    expect(read.takes.map((t) => t.pins)).toEqual([
      [pin(2), pin(5)],
      undefined,
    ]);
    expect(leftOut).toEqual([
      "base of actor king",
      "base of actor jester",
      ...[2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => `pin ${i} of take a`),
      "pins of take b",
    ]);
  });

  it("may name a figure nobody knows", () => {
    const actor = { libraryId: "somewhere-else:dragon" };
    expect(parseTheaterScene(withActor(actor)).actors[1]).toMatchObject(actor);
  });

  // Why this test matters: most takes replace none, and one missing field must
  // not cost the whole scene.
  it("may lack the take a take was made again for", () => {
    const { againId: _none, ...old } = first;
    const read = parseTheaterScene({ ...file, takes: [old] });
    expect(read.takes[0]!.againId).toBeNull();
  });

  // Why these tests matter: a file is data from outside. A wrong one must be
  // refused with a word about where, not show half a scene or write outside
  // its folder.
  it.each([
    ["nothing", null, /not an object/],
    ["a list", [], /not an object/],
    ["a later version", { ...file, version: 2 }, /version 2/],
    ["no actors", { ...file, actors: {} }, /actors/],
    ["no takes", { ...file, takes: undefined }, /takes/],
    ["an actor that is none", { ...file, actors: [3] }, /actor 1/],
    ["an actor without a name", withActor({ name: 3 }), /actor 2.*name/],
    ["an actor without a figure", withActor({ libraryId: "" }), /2.*libraryId/],
    ["an actor's id with a path", withActor({ actorId: "a/b" }), /2.*actorId/],
    ["one actor twice", withActor({ actorId: "king" }), /actorId king twice/],
    ["a take that is none", { ...file, takes: ["a"] }, /take 1/],
    ["a take's id with a path", withTake({ takeId: ".." }), /take 2.*takeId/],
    ["one take twice", withTake({ takeId: "a" }), /takeId a twice/],
    ["a take of nobody", withTake({ actorId: "x" }), /take b has no actor/],
    ["a start before 0", withTake({ startS: -1 }), /take 2.*startS/],
    ["a start as text", withTake({ startS: "10" }), /take 2.*startS/],
    ["no length", withTake({ lengthS: 0 }), /take 2.*lengthS/],
    ["an unknown status", withTake({ status: "lost" }), /take 2.*status/],
    ["a wrong againId", withTake({ againId: 3 }), /take 2.*againId/],
    ["one actor in two places", withTake({ startS: 9 }), /a and b.*overlap/],
  ])("is refused with %s", (_name, value, words) => {
    expect(() => parseTheaterScene(value)).toThrow(words);
  });
});

// Why this test matters: other hosts load a scene without the tour, AR and
// the page. One import would bring all of it along, and nothing else would
// notice.
it("reaches no module of a tour, of AR or of a page", () => {
  const start = fileURLToPath(new URL("theater-document.ts", import.meta.url));
  const packages = new Set<string>();
  const seen = new Set<string>();
  const visit = (file: string): void => {
    if (seen.has(file)) return;
    seen.add(file);
    const names = readFileSync(file, "utf8").matchAll(
      /(?:^\s*(?:import|export)\s+(?:[^'";]*?\sfrom\s+)?|\bimport\(\s*)["']([^"']+)["']/gm,
    );
    for (const [, name] of names) {
      if (name!.startsWith(".")) visit(resolve(dirname(file), `${name}.ts`));
      else packages.add(name!);
    }
  };
  visit(start);
  expect([...seen]).toEqual([start]);
  expect([...packages].sort()).toEqual([
    "@reduxjs/toolkit",
    "gps-plus-slam-app-framework/utils/json-guards",
  ]);
});
