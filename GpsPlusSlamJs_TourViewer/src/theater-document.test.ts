/**
 * Why these tests matter: this slice decides which takes are in the scene. A
 * take that leaves it without a word is a recording a person has lost.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  actedAfter,
  binToOffer,
  castInUse,
  cleanName,
  cutBy,
  freeFrom,
  fullOf,
  keptTakes,
  lastDropped,
  MOST_ACTORS,
  NEW_SCENE,
  parseTheaterScene,
  sceneToStore,
  takesReplacedBy,
  theaterDocumentActions as act,
  theaterDocumentReducer as reduce,
  type ActorBase,
  type NewTake,
  type Pin,
  type TheaterDocumentState,
} from "./theater-document";
import {
  libraryIdOf,
  MOST_FIGURES,
  type OwnFigure,
} from "./theater/own-figure";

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
    ["a length of more than an hour", { lengthS: 3601 }],
    ["a start that is not a number", { startS: Number.NaN }],
    ["a start before the scene", { startS: -1 }],
    ["a start after more than an hour", { startS: 3601 }],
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

describe("leaving the scene", () => {
  // Why this test matters: the steps of one scene name its takes. An undo that
  // still knew them would change another scene, or bring in a take whose files
  // are in another folder.
  it("takes the history and the take that waits along", () => {
    const state = run([...kept(take("a")), act.takeRecorded(take("b"))]);
    const after = reduce(state, act.sceneLeft());
    expect(after).toEqual(reduce(undefined, { type: "" }));
    expect(reduce(after, act.undone())).toBe(after);
  });
});

describe("the name of a scene", () => {
  // Why this test matters: the name comes from a keyboard or from the file of
  // somebody else, and is shown between other words. A turned direction or a
  // line break would tear those apart.
  it.each([
    ["  The   king\n\tsleeps ", "The king sleeps"],
    ["Cafe\u0301", "Caf\u00e9"],
    ["a\u202Eb\u2066c\u200Fd", "abcd"],
    ["a\u0000b\u0007\u0085c", "a b c"],
    ["a \u202E b", "a b"],
    ["\u{1F451}".repeat(50), "\u{1F451}".repeat(40)],
    [`${"a".repeat(39)} b`, "a".repeat(39)],
    ["\uD83D", null],
    ["\u200B\u2060 \n", null],
    ["", null],
  ])("%j becomes %j", (text, name) => {
    expect(cleanName(text)).toBe(name);
    // Cleaned again it stays the same.
    expect(cleanName(name ?? "")).toBe(name);
  });

  // Why this test matters: a name out of a file may be of any length.
  it("is not looked at for longer than a name can be", () => {
    expect(cleanName("a".repeat(1e8))).toBe("a".repeat(40));
    expect(cleanName(" ".repeat(1e8) + "a")).toBeNull();
  });

  // Why this test matters: an undo is about the takes. One that changed the
  // name instead would look as if nothing had happened.
  it("is set, changed and taken away without a step", () => {
    const named = run([...kept(take("a")), act.sceneNamed(" A  play ")]);
    expect(named.scene.name).toBe("A play");
    expect(named.past).toHaveLength(1);
    const undone = run([act.undone()], named);
    expect(undone.scene.name).toBe("A play");
    const none = run([act.sceneNamed(" ")], undone);
    expect("name" in none.scene).toBe(false);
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
  act.pinSet({ takeId, pin: one, around: [1, 0, 2] });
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
    expect(baseOf(state)).toEqual({
      ...pin(3),
      takeId: "a",
      around: [1, 0, 2],
    });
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

  // Why this test matters: with two pins at one moment the older one would
  // still be shown behind it, and changed next: the last drag would be lost.
  it("changes the pin that is there, also once the base is gone", () => {
    const state = run([
      ...kept(take("a")),
      pinned("a", pin(2)),
      pinned("a", pin(5)),
      act.pinRemoved({ takeId: "a", atS: 2 }),
      pinned("a", pin(5, { size: 2 })),
    ]);
    expect(pinsOf(state, "a")).toEqual([pin(5, { size: 2 })]);
    expect(baseOf(state)).toBeUndefined();
    const base = { ...pin(5), takeId: "a", around: [0, 0, 0] as const };
    const set = act.baseSet({ actorId: "king", base });
    expect(reduce(state, set)).toBe(state);
  });

  it("keeps its moment as the base beside a pin that is close to it", () => {
    const state = run([
      ...kept(take("a")),
      pinned("a", pin(2)),
      pinned("a", pin(2.06)),
      pinned("a", pin(2.03, { size: 2 })),
    ]);
    expect(baseOf(state)).toMatchObject({ atS: 2, size: 2 });
    expect(pinsOf(state, "a")).toEqual([pin(2.06)]);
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
      around: [0, 0, 0],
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

/** A take that goes on from second `cutS` of `older`, a take from second 0. */
const goingOn = (takeId: string, older: string, cutS: number, more = {}) =>
  take(takeId, { startS: cutS, continuesId: older, ...more });
const lengths = ({ scene }: TheaterDocumentState): Record<string, number> =>
  Object.fromEntries(scene.takes.map((t) => [t.takeId, t.lengthS]));
const joint = { shift: [1, 0, 2], turn: 0.5, around: [3, 4] } as const;

describe("a take that goes on from another", () => {
  // Why this test matters: it is the one step that shortens a recording. All
  // that leaves the scene with it has to come back with one undo.
  it("cuts that one when it is kept, and takes the place of all later ones", () => {
    const before = run([
      ...kept(take("a")),
      ...kept(take("later", { startS: 12 })),
      ...kept(take("last", { startS: 40 })),
      ...kept(take("j", { actorId: "jester", startS: 5 })),
    ]);
    const waiting = run([act.takeRecorded(goingOn("b", "a", 6))], before);
    // Nothing of it before the person has decided.
    expect(waiting.scene).toBe(before.scene);
    const now = waiting.scene;
    expect(cutBy(now, waiting.draft!)).toEqual({
      takeId: "a",
      from: 10,
      to: 6,
    });
    expect(takesReplacedBy(now, waiting.draft!).map((t) => t.takeId)).toEqual([
      "later",
      "last",
    ]);
    const state = run([act.takeKept({ takeId: "b" })], waiting);
    expect(statuses(state)).toEqual({
      a: "kept",
      later: "replaced",
      last: "replaced",
      j: "kept",
      b: "kept",
    });
    expect(lengths(state)).toMatchObject({ a: 6, b: 10 });
    expect(state.past).toHaveLength(before.past.length + 1);
    const undone = run([act.undone()], state);
    expect(undone.scene.takes.slice(0, 4)).toEqual(before.scene.takes);
    expect(statuses(undone)["b"]).toBe("deleted");
    expect(run([act.redone()], undone).scene).toEqual(state.scene);
  });

  // Why this test matters: seconds are fractions, and a sum of them may lie a
  // hair behind the cut. Two takes that overlap by that much make the scene
  // file one that is refused.
  it("never overlaps the one it cuts", () => {
    for (let i = 0; i < 200; i++) {
      const startS = i * 0.1 + 0.1;
      const cutS = startS + 0.3 + i / 7;
      const state = run([
        ...kept(take("a", { startS, lengthS: 60 })),
        ...kept(goingOn("b", "a", cutS)),
      ]);
      expect(statuses(state)).toEqual({ a: "kept", b: "kept" });
      expect(lengths(state)["a"]).toBeCloseTo(cutS - startS, 6);
      expect(() => parseTheaterScene(state.scene)).not.toThrow();
    }
  });

  it("cuts nothing at the very end of a take", () => {
    const state = run([...kept(take("a")), ...kept(goingOn("b", "a", 10))]);
    expect(state.past.at(-1)!.cut).toBeUndefined();
    expect(lengths(state)["a"]).toBe(10);
  });

  // Why this test matters: a second try at the end of the scene must not cost
  // what was acted after it.
  it("replaces only the one it is made again for and what it meets", () => {
    const state = run([
      ...kept(take("a")),
      ...kept(goingOn("b", "a", 6)),
      ...kept(take("later", { startS: 40 })),
      ...kept(goingOn("again", "a", 6, { againId: "b", lengthS: 5 })),
    ]);
    expect(statuses(state)).toEqual({
      a: "kept",
      b: "replaced",
      later: "kept",
      again: "kept",
    });
  });

  // Why this test matters: it was acted to go on from that very moment. Left
  // shorter, the older one would stand still up to there.
  it("brings the older one back up to the cut", () => {
    const { scene } = run([
      ...kept(take("a")),
      act.takeRecorded(goingOn("late", "a", 8)),
      act.takeDropped(),
      ...kept(goingOn("b", "a", 4)),
    ]);
    const again = run([
      act.sceneOpened(scene),
      act.binOffered(),
      act.takeBroughtBack(),
      act.takeKept({ takeId: "late" }),
    ]);
    expect(statuses(again)).toEqual({ a: "kept", b: "replaced", late: "kept" });
    expect(lengths(again)["a"]).toBe(8);
    const undone = run([act.undone()], again);
    expect(statuses(undone)).toMatchObject({ a: "kept", b: "kept" });
    expect(lengths(undone)["a"]).toBe(4);
  });

  it("is kept like any other when the older one is not in the scene", () => {
    const state = run([
      ...kept(take("a")),
      ...kept(take("later", { startS: 40 })),
      act.takeDeleted({ takeId: "a" }),
      ...kept(goingOn("b", "a", 6)),
    ]);
    expect(statuses(state)).toEqual({ a: "deleted", later: "kept", b: "kept" });
    expect(lengths(state)["a"]).toBe(10);
    // Undone later, the older one is there to go on from again.
    expect(state.scene.takes.at(-1)).toMatchObject({ continuesId: "a" });
  });

  // Why this test matters: a figure that only blinks is no take, and could
  // not be tapped any more.
  it("replaces a take of which nothing would be left", () => {
    const state = run([...kept(take("a")), ...kept(goingOn("b", "a", 0.2))]);
    expect(statuses(state)).toEqual({ a: "replaced", b: "kept" });
  });

  it("goes without the one it went on from, and brings no rest back", () => {
    const state = run([
      ...kept(take("a")),
      ...kept(goingOn("b", "a", 6)),
      act.takeDeleted({ takeId: "b" }),
    ]);
    expect(lengths(state)["a"]).toBe(6);
    expect(statuses(run([act.undone()], state))["b"]).toBe("kept");
  });

  // Why this test matters: after a purge no list names the older take. What is
  // known of its place has to stay, or the figure stands elsewhere.
  it("keeps its joint when the older one is purged", () => {
    const state = run([
      ...kept(take("a")),
      ...kept(goingOn("b", "a", 6, { joint })),
      act.takeDeleted({ takeId: "a" }),
      act.takesPurged({ takeIds: ["a"] }),
    ]);
    const [b] = state.scene.takes;
    expect(b).toEqual({ ...take("b", { startS: 6, joint }), status: "kept" });
    // The undo knows nothing of the cut any more.
    expect(run([act.undone()], state).scene.takes).toEqual([
      { ...b, status: "deleted" },
    ]);
  });

  it("gives the older one its rest back also after its own purge", () => {
    const state = run([
      ...kept(take("a")),
      ...kept(goingOn("b", "a", 6)),
      act.takeDeleted({ takeId: "b" }),
      act.takesPurged({ takeIds: ["b"] }),
      act.undone(),
    ]);
    expect(lengths(state)).toEqual({ a: 10 });
  });

  // Why this test matters: the folder a crash left behind may name a take the
  // scene never got, and hold anything.
  it("forgets what it cannot go on from, and keeps the recording", () => {
    const state = run([
      ...kept(take("a")),
      ...kept(take("j", { actorId: "jester" })),
    ]);
    for (const older of ["nobody", "j", "b", "../a"]) {
      const { draft } = run([act.takeRecorded(goingOn("b", older, 6))], state);
      expect(draft).toEqual(take("b", { startS: 6 }));
    }
    const wrong = { ...joint, turn: NaN };
    const { draft } = run(
      [act.takeRecorded(goingOn("b", "a", 6, { joint: wrong }))],
      state,
    );
    expect(draft).toEqual({ ...goingOn("b", "a", 6), leftAtS: 6 });
  });

  // Why this test matters: the second of the older recording is what the new
  // one was acted to go on from. Worked out anew from where the two lie, it
  // would be another one as soon as either gets another time.
  it("keeps the second at which it left the older one until that is purged", () => {
    const paused = { fromS: 1, toS: 2, lengthS: 4 };
    const older = take("a", { fromS: 0.5, pauses: [paused] });
    const drafted = run([
      ...kept(older),
      act.takeRecorded(goingOn("b", "a", 6)),
    ]);
    expect(drafted.draft).toMatchObject({ leftAtS: 3.5 });
    const said = act.takeRecorded(goingOn("b", "a", 6, { leftAtS: 4 }));
    expect(run([...kept(older), said]).draft).toMatchObject({ leftAtS: 4 });

    const gone = run(
      [
        act.takeKept({ takeId: "b" }),
        act.takeDeleted({ takeId: "a" }),
        act.takesPurged({ takeIds: ["a"] }),
      ],
      drafted,
    );
    expect(gone.scene.takes).toHaveLength(1);
    expect(gone.scene.takes[0]).not.toHaveProperty("continuesId");
    expect(gone.scene.takes[0]).not.toHaveProperty("leftAtS");
  });
});

describe("the take that another one was acted after", () => {
  // Why this test matters: without it a figure stands where its phone was
  // held, somewhere else in the room, and its pins do not hold any more.
  it("stays the same when the later one is pulled before it", () => {
    const blocks = { b: [{ fromS: 1, toS: 3 }] };
    const pulled = run([
      ...kept(take("a", { startS: 5 })),
      ...kept(goingOn("b", "a", 11)),
      act.takeDeleted({ takeId: "a" }),
      act.speechMoved({ speech: { takeId: "b", index: 0 }, byS: -9, blocks }),
    ]);
    const [a, b] = pulled.scene.takes;
    expect(b).toMatchObject({ startS: 2, continuesId: "a", leftAtS: 6 });
    expect(actedAfter(pulled.scene, b!)).toBe(a);
  });

  // Why this test matters: whoever follows a ring never comes to its end, and
  // the page stands still for good.
  it("is none in a ring, and before it as ever", () => {
    const of = (takeId: string, continuesId: string, more = {}) => ({
      ...take(takeId, { continuesId, leftAtS: 1, startS: 20, ...more }),
      status: "deleted" as const,
    });
    const takes = [of("a", "b"), of("b", "c"), of("c", "b"), of("d", "d")];
    const scene = parseTheaterScene({ ...NEW_SCENE, takes });
    const olderOf = (n: number) =>
      actedAfter(scene, scene.takes[n]!)?.takeId ?? null;
    expect([0, 1, 2, 3].map(olderOf)).toEqual(["b", null, null, null]);
    // One that does not say where it left began after the other one.
    const { leftAtS: _leftAtS, ...asked } = of("e", "a");
    expect(actedAfter(scene, { ...asked, startS: 21 })?.takeId).toBe("a");
    expect(actedAfter(scene, asked)).toBeUndefined();
  });
});

describe("the rest of a take", () => {
  const cut = run([...kept(take("a")), ...kept(goingOn("b", "a", 6))]);

  // Why this test matters: the cut is only a shorter length in the scene; the
  // whole recording is still there, and this is the way back to it.
  it("comes back, and replaces what stands in its way", () => {
    const state = run([act.restBrought({ takeId: "a", recordedS: 10 })], cut);
    expect(statuses(state)).toEqual({ a: "kept", b: "replaced" });
    expect(lengths(state)["a"]).toBe(10);
    expect(state.past.at(-1)).toMatchObject({ kind: "rest", actorId: "king" });
    const undone = run([act.undone()], state);
    expect(undone.scene).toEqual(cut.scene);
    expect(run([act.redone()], undone).scene).toEqual(state.scene);
  });

  // Why this test matters: how long a recording is and how long it is in the
  // scene are two things as soon as something in it rests or its beginning is
  // cut off.
  it("is as long in the scene as the recording with its rests", () => {
    const pauses = [{ fromS: 1, toS: 2, lengthS: 4 }];
    const short = take("a", { lengthS: 3, fromS: 0.5, pauses });
    const state = run(kept(short));
    const back = run([act.restBrought({ takeId: "a", recordedS: 10 })], state);
    expect(lengths(back)["a"]).toBe(12.5);
  });

  it("is only for a take of the scene, and never shortens it", () => {
    for (const [takeId, recordedS] of [
      ["a", 6],
      ["a", 2],
      ["a", NaN],
      ["nobody", 20],
    ] as const) {
      expect(reduce(cut, act.restBrought({ takeId, recordedS }))).toBe(cut);
    }
  });
});

describe("a take that was acted where its actor was put", () => {
  it("says so in the scene, and one that goes on from it does too", () => {
    const state = run([
      act.takeRecorded(take("a")),
      act.takeKept({ takeId: "a", asActed: true }),
      ...kept(goingOn("b", "a", 6)),
      ...kept(take("c", { startS: 40 })),
    ]);
    expect(state.scene.takes.map((t) => t.asActed)).toEqual([
      true,
      true,
      undefined,
    ]);
    expect(parseTheaterScene(JSON.parse(JSON.stringify(state.scene)))).toEqual(
      state.scene,
    );
  });

  // Why this test matters: the figure may have been put elsewhere since the
  // take was in the scene for the first time.
  it("is decided anew when it is kept again", () => {
    const state = run([
      act.takeRecorded(take("a")),
      act.takeKept({ takeId: "a", asActed: true }),
      act.takeDeleted({ takeId: "a" }),
    ]);
    const again = run([
      act.sceneOpened(state.scene),
      act.binOffered(),
      act.takeBroughtBack(),
      act.takeKept({ takeId: "a" }),
    ]);
    expect(again.scene.takes[0]!.asActed).toBeUndefined();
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

describe("the settings of an actor", () => {
  const voice = { pitch: 6, size: 3, sizeTouched: false };
  const set = (
    of: "voice" | "movement",
    settings: Record<string, number | boolean> | null,
    actorId = "king",
  ) => act.settingsSet({ actorId, of, settings });
  const king = ({ scene }: TheaterDocumentState) => scene.actors[0]!;

  // Why this test matters: a voice is tried many times. Each try is one step
  // back, and a scene that is back at its start is the file it was.
  it("are one step each, and gone again without a trace", () => {
    const s = run([set("voice", voice), set("movement", { smooth: 0.5 })]);
    expect(king(s)).toMatchObject({ voice, movement: { smooth: 0.5 } });
    expect(s.past.map((step) => step.kind)).toEqual(["voice", "movement"]);
    expect(run([act.undone()], s).scene.actors[0]).toMatchObject({ voice });
    const back = run([act.undone(), act.undone()], s);
    expect(back.scene).toEqual(NEW_SCENE);
    expect(run([act.redone(), act.redone()], back).scene).toEqual(s.scene);
    expect(run([set("voice", null)], s).scene.actors[0]).not.toHaveProperty(
      "voice",
    );
  });

  it("do nothing when they are the same, or nobody's", () => {
    const s = run([set("voice", voice)]);
    for (const none of [
      set("voice", { sizeTouched: false, size: 3, pitch: 6 }),
      set("movement", null),
      set("voice", voice, "nobody"),
    ]) {
      expect(reduce(s, none)).toBe(s);
    }
  });

  // Why this test matters: a voice that cannot be made is noticed seconds
  // later. Meanwhile something else was changed, which has to stay.
  it("are withdrawn as if they had never been set, and nothing else is", () => {
    const s = run([
      set("voice", voice),
      set("voice", { pitch: -5 }),
      ...kept(take("a")),
      set("movement", { smooth: 1 }),
    ]);
    const withdrawn = act.settingsWithdrawn({ actorId: "king", of: "voice" });
    const once = run([withdrawn], s);
    expect(king(once)).toMatchObject({ voice, movement: { smooth: 1 } });
    expect(once.past.map((step) => step.kind)).toEqual([
      ...["voice", "keep", "movement"],
    ]);
    expect(statuses(once)).toEqual({ a: "kept" });
    const twice = run([withdrawn], once);
    expect(king(twice)).not.toHaveProperty("voice");
    expect(reduce(twice, withdrawn)).toBe(twice);
  });

  it("are withdrawn also from under a step that was undone", () => {
    const s = run([
      set("voice", voice),
      set("voice", { pitch: -5 }),
      act.undone(),
      act.settingsWithdrawn({ actorId: "king", of: "voice" }),
      act.redone(),
    ]);
    expect(king(s)).toMatchObject({ voice: { pitch: -5 } });
    expect(king(run([act.undone()], s))).not.toHaveProperty("voice");
  });

  it("stay when takes are purged, with the way back", () => {
    const s = run([
      ...dropped(take("a")),
      set("voice", voice),
      act.takesPurged({ takeIds: ["a"] }),
    ]);
    expect(king(run([act.undone()], s))).not.toHaveProperty("voice");
  });

  it("are read back from a file, without what is no setting", () => {
    const [actor, ...others] = NEW_SCENE.actors;
    const read = (more: object) => {
      const where: string[] = [];
      const actors = [{ ...actor!, ...more }, ...others];
      const scene = parseTheaterScene({ ...NEW_SCENE, actors }, (at) =>
        where.push(at),
      );
      return { king: scene.actors[0], where };
    };
    const movement = { smooth: 0.5, isUpright: false };
    expect(read({ voice, movement })).toEqual({
      king: { ...actor!, voice, movement },
      where: [],
    });
    expect(read({ voice: { ...voice, size: "x" }, movement: [1] })).toEqual({
      king: { ...actor!, voice: { pitch: 6, sizeTouched: false } },
      where: ["voice.size of actor king", "movement of actor king"],
    });
    expect(read({ voice: null, movement: {} })).toEqual({
      king: actor,
      where: [],
    });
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
  const file = { actors: [king], takes: [first] };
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

  // Why this test matters: what comes after a rest that is left out would play
  // at another second, over the others. Such a file is not to be guessed at.
  it("is refused when it does not say which part of a take plays", () => {
    const pauses = [{ fromS: 1, toS: 2, lengthS: 5 }];
    const good = withTake({ fromS: 0.5, pauses, clipId: "c" });
    expect(parseTheaterScene(JSON.parse(JSON.stringify(good)))).toEqual(good);
    for (const [wrong, what] of [
      [{ fromS: -1 }, "fromS"],
      [{ fromS: "0" }, "fromS"],
      [{ pauses: "none" }, "pauses"],
      [{ pauses: [...pauses, { fromS: 1.5, toS: 3, lengthS: 1 }] }, "pauses"],
      [{ clipId: "../c" }, "clipId"],
    ] as const) {
      expect(() => parseTheaterScene(withTake(wrong))).toThrow(
        `take 2 has no usable ${what}`,
      );
    }
    // It plays from its first second on, without a rest: as if it said nothing.
    expect(parseTheaterScene(withTake({ fromS: 0, pauses: [] }))).toEqual(
      withTake({}),
    );
  });

  // Why this test matters: where a clip ends is worked out from its rests, and
  // the last digit may be off. The whole play must not be refused for that.
  it("may have two takes that overlap by less than a rounding", () => {
    const near = withTake({ startS: 10 - 1e-9 });
    expect(parseTheaterScene(near).takes).toHaveLength(2);
    expect(() => parseTheaterScene(withTake({ startS: 9.9 }))).toThrow(
      "overlap",
    );
  });

  // Why this test matters: the script is a person's work as much as a take,
  // and one broken line of it must cost neither the others nor the takes.
  it("is read back with its script and what was spoken", () => {
    const line = { id: "l1", actorId: "king", text: "Who goes there?" };
    const spoken = { lineId: "l1", fromS: 1, toS: 2, words: "Who?", by: "tap" };
    const lines = [spoken];
    const good = { ...withTake({ lines }), parts: [{ lines: [line] }] };
    expect(parseTheaterScene(JSON.parse(JSON.stringify(good)))).toEqual(good);
    const leftOut: string[] = [];
    const broken = {
      ...withTake({ lines: [spoken, { ...spoken, by: "guess" }] }),
      parts: [{ lines: [line, { ...line, id: "l2", text: null }] }],
    };
    const read = parseTheaterScene(broken, (where) => leftOut.push(where));
    expect(read).toEqual(good);
    expect(leftOut).toEqual([
      "line 2 of part 1 of the script",
      "line 2 of take b",
    ]);
  });

  // Why this test matters: a refused file hides every take of the scene. That
  // one figure stands elsewhere is nothing beside it.
  // Why this test matters: such files were written once. The base is the pin
  // that was set last, so it is what the person saw.
  it("keeps the base of two pins at one moment", () => {
    const { scene } = run([...kept(take("a")), ...kept(take("b"))]);
    const base = { ...pin(5, { size: 2 }), takeId: "b", around: [0, 0, 0] };
    const pins = [pin(1), pin(5.01)];
    const where: string[] = [];
    const read = parseTheaterScene(
      {
        ...scene,
        actors: scene.actors.map((actor, i) =>
          i === 0 ? { ...actor, base } : actor,
        ),
        takes: scene.takes.map((t) => ({ ...t, pins })),
      },
      (at) => where.push(at),
    );
    expect(read.actors[0]!.base).toEqual(base);
    expect(read.takes.map((t) => t.pins)).toEqual([pins, [pin(1)]]);
    expect(where).toEqual(["pin at the base of take b"]);
  });

  it("loses only the pins that are broken, and says which", () => {
    const { scene } = run([
      ...kept(take("a")),
      ...kept(take("b", { startS: 20 })),
    ]);
    const base = { ...pin(1), takeId: "a", around: [0, 0, 0] };
    const broken = {
      ...scene,
      actors: [
        { ...scene.actors[0], base: { ...base, around: [0, 0] } },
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

  // Why this test matters: without what joins two takes one is seen a little
  // beside its place. Without the file all of them are gone.
  it("loses only what is broken of a take that goes on from another", () => {
    const goodOnes = { continuesId: "a", joint, asActed: true, leftAtS: 9 };
    const good = withTake(goodOnes);
    expect(parseTheaterScene(JSON.parse(JSON.stringify(good)))).toEqual(good);
    for (const [wrong, where] of [
      [{ continuesId: 3 }, "continuesId"],
      [{ continuesId: "../a" }, "continuesId"],
      [{ continuesId: "b" }, "continuesId"],
      [{ joint: { ...joint, around: [1] } }, "joint"],
      [{ joint: "a" }, "joint"],
      [{ asActed: 1 }, "asActed"],
      [{ leftAtS: "9" }, "leftAtS"],
    ] as const) {
      const leftOut: string[] = [];
      const read = parseTheaterScene(
        withTake({ ...goodOnes, ...wrong }),
        (what) => leftOut.push(what),
      );
      // Without the take it left the second says nothing.
      const gone = where === "continuesId" ? [where, "leftAtS"] : [where];
      const others = Object.entries(goodOnes).filter(
        ([name]) => !gone.includes(name),
      );
      expect(read).toEqual(withTake(Object.fromEntries(others)));
      expect(leftOut).toEqual(gone.map((name) => `${name} of take b`));
    }
  });

  // Why this test matters: it only says which pauses a person made. Broken it
  // must cost no take, and lost on the way a tidied play has lost them, too.
  it("keeps which pauses were made by hand, and loses only a broken note", () => {
    const good = withTake({ pulledAtS: [1.5, 7] });
    expect(parseTheaterScene(JSON.parse(JSON.stringify(good)))).toEqual(good);
    const tooMany = Array.from({ length: 1001 }, (_, i) => i);
    for (const pulledAtS of [3, ["1"], [null], [7, 1.5], tooMany]) {
      const leftOut: string[] = [];
      const read = parseTheaterScene(withTake({ pulledAtS }), (what) =>
        leftOut.push(what),
      );
      expect(read).toEqual(withTake({}));
      expect(leftOut).toEqual(["pulledAtS of take b"]);
    }
  });

  // Why this test matters: a name and where the scene came from are nothing
  // beside the takes. A wrong one must not hide them.
  it("loses only a name and an origin that are broken", () => {
    const good = { ...file, name: "A play", importedFrom: "0abc-12_X" };
    expect(parseTheaterScene(good)).toEqual(good);
    for (const [wrong, left, where] of [
      [{ name: 3 }, "importedFrom", ["name of the scene"]],
      [{ name: " \n" }, "importedFrom", ["name of the scene"]],
      [{ importedFrom: "../a" }, "name", ["importedFrom of the scene"]],
      [{ importedFrom: ["a"] }, "name", ["importedFrom of the scene"]],
      [{ importedFrom: "a".repeat(65) }, "name", ["importedFrom of the scene"]],
    ] as const) {
      const leftOut: string[] = [];
      const read = parseTheaterScene({ ...good, ...wrong }, (what) =>
        leftOut.push(what),
      );
      expect(read).toEqual({ ...file, [left]: good[left] });
      expect(leftOut).toEqual(where);
    }
    const long = { ...file, name: `${"a ".repeat(40)}` };
    expect(parseTheaterScene(long).name).toBe("a ".repeat(20).trim());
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
    ["a late start", withTake({ startS: 3601 }), /take 2.*startS/],
    ["a start as text", withTake({ startS: "10" }), /take 2.*startS/],
    ["no length", withTake({ lengthS: 0 }), /take 2.*lengthS/],
    ["a long length", withTake({ lengthS: 3601 }), /take 2.*lengthS/],
    ["an unknown status", withTake({ status: "lost" }), /take 2.*status/],
    ["a wrong againId", withTake({ againId: 3 }), /take 2.*againId/],
    ["one actor in two places", withTake({ startS: 9 }), /a and b.*overlap/],
  ])("is refused with %s", (_name, value, words) => {
    expect(() => parseTheaterScene(value)).toThrow(words);
  });
});

describe("moving and cropping a speech", () => {
  const blocks = {
    a: [
      { fromS: 1, toS: 3 },
      { fromS: 6, toS: 9 },
    ],
    j: [{ fromS: 1, toS: 3 }],
    c: [{ fromS: 1, toS: 3 }],
  };
  const played = [
    ...kept(take("a")),
    ...kept(take("j", { actorId: "jester", startS: 3 })),
  ];
  const j0 = { takeId: "j", index: 0 };
  const pull = (byS: number) => act.speechMoved({ speech: j0, byS, blocks });
  const takeIn = (s: TheaterDocumentState, id: string) =>
    [...s.scene.takes, s.draft].find((t) => t?.takeId === id)!;

  // Why this test matters: a pull changes many takes, and one touch of the
  // undo button has to take all of it back.
  it("is one step over all lanes, undone and done again", () => {
    const before = run(played);
    const after = run([pull(-1.5)], before);
    expect(after.past.at(-1)).toMatchObject({
      kind: "move",
      actorId: "jester",
    });
    expect(takeIn(after, "j").startS).toBe(1.5);
    expect(takeIn(after, "a").pauses).toEqual([
      { fromS: 3, toS: 6, lengthS: 1.5 },
    ]);
    const undone = run([act.undone()], after);
    expect(undone.scene).toEqual(before.scene);
    expect(run([act.redone()], undone).scene).toEqual(after.scene);
    const crop = { speech: j0, end: "end" as const, byS: -1, blocks };
    const cropped = run([act.speechCropped(crop)], after);
    expect(cropped.past.at(-1)!.kind).toBe("crop");
    expect(run([act.undone()], cropped).scene).toEqual(after.scene);
  });

  it("is no step where nothing can move", () => {
    const state = run(played);
    const none = { takeId: "nobody", index: 0 };
    expect(reduce(state, pull(0))).toBe(state);
    expect(
      reduce(state, act.speechMoved({ speech: none, byS: 1, blocks })),
    ).toBe(state);
    const more = { speech: j0, end: "end" as const, byS: 1, blocks };
    expect(reduce(state, act.speechCropped(more))).toBe(state);
  });

  it("moves the take that waits, and none in the bin", () => {
    const state = run([
      ...played,
      ...dropped(take("b", { actorId: "squirrel", startS: 8 })),
      act.takeRecorded(take("c", { actorId: "squirrel", startS: 8 })),
      pull(2),
    ]);
    expect(state.draft!.startS).toBe(10);
    expect(takeIn(state, "b").startS).toBe(8);
    // It is kept, and the move still taken back.
    const keep = act.takeKept({ takeId: "c" });
    const undone = run([keep, act.undone(), act.undone()], state);
    expect(takeIn(undone, "c")).toMatchObject({ startS: 8, status: "deleted" });
  });

  // Why this test matters: the older take would come out from under the one
  // that waits, and the actor be in the scene twice.
  it("moves nothing out from under the take that waits", () => {
    const state = run([
      ...kept(take("a", { startS: 1, lengthS: 5 })),
      act.takeRecorded(take("c", { startS: 1 })),
      act.speechMoved({ speech: { takeId: "c", index: 0 }, byS: 8, blocks }),
    ]);
    expect(state.draft!.startS).toBe(9);
    expect(takesReplacedBy(state.scene, state.draft!)).toHaveLength(1);
    const after = run([act.takeKept({ takeId: "c" })], state);
    expect(statuses(after)).toEqual({ a: "replaced", c: "kept" });
    // What only the waiting take has to know is in no file.
    expect(Object.keys(takeIn(after, "c"))).not.toContain("over");
    const binned = run([act.takeDropped()], state);
    expect(Object.keys(takeIn(binned, "c"))).not.toContain("over");
    const undone = run([act.undone()], state);
    expect(undone.draft).toEqual(take("c", { startS: 1 }));
  });

  // Why this test matters: a rest of the older take that is shorter now would
  // let it say the words again with which the new one begins.
  it("cuts the older take where it was left, though a rest in it is shorter", () => {
    const older = {
      ...take("a", { lengthS: 6 }),
      pauses: [{ fromS: 3, toS: 6, lengthS: 1 }],
      status: "kept" as const,
    };
    const scene = parseTheaterScene({ ...NEW_SCENE, takes: [older] });
    const next = take("c", { startS: 6, continuesId: "a", leftAtS: 6 });
    expect(cutBy(scene, next)).toEqual({ takeId: "a", from: 6, to: 4 });
    // Otherwise it goes on up to the new one, to the last bit.
    expect(cutBy(scene, { ...next, leftAtS: 9 })).toBeNull();
  });

  it("brings back the rest behind a crop with the crop", () => {
    const crop = {
      ...{ speech: { takeId: "a", index: 1 }, end: "end" as const, byS: -1 },
      blocks,
    };
    const state = run([
      act.sceneOpened({
        ...NEW_SCENE,
        takes: [{ ...take("a", { lengthS: 8 }), status: "kept" }],
      }),
      act.speechCropped(crop),
      act.restBrought({ takeId: "a", recordedS: 12 }),
    ]);
    expect(takeIn(state, "a")).toMatchObject({
      ...{ startS: 0, lengthS: 12 },
      pauses: [{ fromS: 7, toS: 8, lengthS: 1 }],
    });
  });

  it("is forgotten for a take that is purged, and undone for the others", () => {
    const state = run([
      ...played,
      pull(1),
      act.takeDeleted({ takeId: "j" }),
      act.takesPurged({ takeIds: ["j"] }),
    ]);
    const [step] = state.past.slice(-1);
    expect(step!.times!.map((one) => one.takeId)).toEqual(["a"]);
    const undone = run([act.undone()], state);
    expect(takeIn(undone, "a")).toEqual({ ...take("a"), status: "kept" });
    const alone = run([
      ...kept(take("j")),
      pull(1),
      act.undone(),
      act.undone(),
      act.takesPurged({ takeIds: ["j"] }),
    ]);
    expect(alone.future).toEqual([]);
  });
});

describe("who plays", () => {
  const figure = (figureId: string, more: Partial<OwnFigure> = {}) => ({
    ...{ figureId, heightM: 1.7, crownTop: 0.1, neck: 0.3 },
    ...more,
  });
  const ADA = figure("ada1");
  const added = act.actorAdded({ actorId: "ada", name: "Ada", figure: ADA });
  const idsIn = ({ scene }: TheaterDocumentState): string[] =>
    scene.actors.map((actor) => actor.actorId);
  const refuses = (s: TheaterDocumentState, ...actions: Action[]): void => {
    for (const action of actions) expect(reduce(s, action)).toBe(s);
  };

  // Why this test matters: this is how a drawing of a child gets into its
  // play, and a slip must cost nothing.
  it("grows by an actor with a figure of its own, until that is undone", () => {
    const s = run([added]);
    expect(s.scene.actors.at(-1)).toEqual({
      ...{ actorId: "ada", name: "Ada", libraryId: "own:ada1" },
    });
    expect(s.scene.figures).toEqual([ADA]);
    expect(s.past.at(-1)).toMatchObject({ kind: "add", actorId: "ada" });
    const undone = run([act.undone()], s);
    expect(castInUse(undone.scene)).toEqual(NEW_SCENE);
    expect(run([act.redone()], undone).scene).toEqual(s.scene);
  });

  it("grows by an actor with a figure that is there already", () => {
    const s = run([
      added,
      act.actorAdded({
        ...{ actorId: "twin", name: " Her\ntwin ", libraryId: "own:ada1" },
      }),
      act.actorAdded({
        ...{ actorId: "k2", name: "King", libraryId: "builtin:king" },
      }),
    ]);
    expect(s.scene.actors.slice(-2).map((o) => o.name)).toEqual([
      "Her twin",
      "King",
    ]);
    expect(s.scene.figures).toEqual([ADA]);
  });

  // Why this test matters: each of these would be an actor that cannot be
  // stored, tapped or told from another, or a play too heavy for a phone.
  it("does not grow by what is no actor", () => {
    const s = run([added]);
    const more = { actorId: "bob", name: "Bob" };
    refuses(
      s,
      act.actorAdded({ ...more, actorId: "ada", figure: figure("n") }),
      act.actorAdded({ ...more, actorId: "a/b", figure: figure("n") }),
      act.actorAdded({ ...more, name: " \n ", figure: figure("n") }),
      act.actorAdded({ ...more, figure: ADA }),
      act.actorAdded({ ...more, figure: figure("n", { heightM: 0 }) }),
      act.actorAdded({ ...more, libraryId: "own:nobody" }),
      act.actorAdded({ ...more, libraryId: "" }),
    );
    refuses(
      run([act.undone()], s),
      act.actorAdded({ ...more, actorId: "ada", figure: figure("n") }),
    );
    const adding = (i: number) =>
      act.actorAdded({
        ...{ actorId: `a${i}`, name: "A", figure: figure(`f${i}`) },
      });
    const full = run(Array.from({ length: MOST_FIGURES }, (_, i) => adding(i)));
    refuses(full, adding(99));
    // One that only an undo leads back to costs nothing.
    const other = run([act.actorRemoved({ actorId: "a0" }), adding(99)], full);
    expect(idsIn(other)).toContain("a99");
  });

  // Why this test matters: another picture takes the place of the one before
  // it. A play that counts both cannot change any of its figures once it has
  // as many as it can.
  it("changes a figure while it has as many as it can, unless that is shared", () => {
    const adding = (i: number) =>
      act.actorAdded({
        ...{ actorId: `a${i}`, name: "A", figure: figure(`f${i}`) },
      });
    const full = run(Array.from({ length: MOST_FIGURES }, (_, i) => adding(i)));
    const another = act.actorRecast({ actorId: "a0", figure: figure("n") });
    expect(fullOf(full)).toBe("figures");
    expect(fullOf(full, "a0")).toBeNull();
    const s = run([another], full);
    expect(castInUse(s.scene).figures).toHaveLength(MOST_FIGURES);
    expect(s.scene.actors.find((o) => o.actorId === "a0")?.libraryId).toBe(
      "own:n",
    );
    const twin = { actorId: "twin", name: "Twin", libraryId: "own:f0" };
    const shared = run([act.actorAdded(twin)], full);
    expect(fullOf(shared, "a0")).toBe("figures");
    refuses(shared, another);
  });

  // Why this test matters: in AR each of them is a figure in the memory of the
  // phone, and a take in the bin brings one back who was taken out.
  it("does not grow by more actors than there can be", () => {
    const adding = (i: number) =>
      act.actorAdded({
        ...{ actorId: `a${i}`, name: "A", libraryId: "builtin:king" },
      });
    const all = Array.from({ length: MOST_ACTORS - 3 }, (_, i) => adding(i));
    const full = run(all);
    expect(idsIn(full)).toHaveLength(MOST_ACTORS);
    refuses(full, adding(99));
    const removed = act.actorRemoved({ actorId: "a0" });
    expect(idsIn(run([removed, adding(99)], full))).toContain("a99");
    const binned = dropped(take("a", { actorId: "a0" }));
    refuses(run([...binned, removed], full), adding(99));
  });

  // Why this test matters: the recordings of an actor are worth more than the
  // actor. They go where all takes go that nobody wants, and come back.
  it("loses an actor, whose takes go to the bin, until that is undone", () => {
    const before = run([
      ...kept(take("a")),
      ...kept(take("b", { startS: 20 })),
      ...kept(take("j", { actorId: "jester" })),
      ...dropped(take("c")),
      act.settingsSet({ actorId: "king", of: "voice", settings: { cry: 1 } }),
      act.pinSet({ takeId: "a", pin: pin(1), around: [0, 0, 0] }),
    ]);
    const s = run([act.actorRemoved({ actorId: "king" })], before);
    expect(idsIn(s)).toEqual(["jester", "squirrel"]);
    expect(statuses(s)).toEqual({
      ...{ a: "deleted", b: "deleted", j: "kept", c: "dropped" },
    });
    expect(parseTheaterScene(JSON.parse(JSON.stringify(s.scene)))).toEqual(
      s.scene,
    );
    const undone = run([act.undone()], s);
    expect(undone.scene).toEqual(before.scene);
    expect(run([act.redone()], undone).scene).toEqual(s.scene);
  });

  it("may be nobody at all", () => {
    const ids = idsIn(run([]));
    const s = run(ids.map((actorId) => act.actorRemoved({ actorId })));
    expect(s.scene.actors).toEqual([]);
    expect(parseTheaterScene(JSON.parse(JSON.stringify(s.scene)))).toEqual(
      s.scene,
    );
    expect(castInUse(s.scene)).toEqual({ actors: [], takes: [] });
    expect(run([act.undone(), act.undone(), act.undone()], s).scene).toEqual(
      NEW_SCENE,
    );
  });

  // Why this test matters: a take that waits for its decision has nobody to
  // be decided about once its actor is gone.
  it("keeps the actor of a take that waits", () => {
    const s = run([added, act.takeRecorded(take("a", { actorId: "ada" }))]);
    refuses(s, act.actorRemoved({ actorId: "ada" }), act.undone());
    const out = run([act.takeDropped(), act.undone()], s);
    expect(idsIn(out)).not.toContain("ada");
    // Asked for from the bin, it brings its actor along.
    const back = run([act.takeBroughtBack()], out);
    expect(idsIn(back)).toContain("ada");
    refuses(run([act.redone()], back), act.undone());
    expect(statuses(run([act.takeKept({ takeId: "a" })], back))).toEqual({
      a: "kept",
    });
  });

  // Why this test matters: whoever only looks at a take in the bin has not
  // asked for its actor. Whoever keeps it has, and a take in the scene that
  // nobody plays would make a play that cannot be read any more.
  it("has a removed actor back with a take, for good once that is kept", () => {
    const gone = run([
      ...dropped(take("a")),
      act.actorRemoved({ actorId: "king" }),
    ]);
    const asked = run([act.takeBroughtBack()], gone);
    expect(asked.scene.actors).toEqual(NEW_SCENE.actors);
    expect(run([act.takeDropped()], asked)).toEqual(gone);
    const s = run([act.takeKept({ takeId: "a" })], asked);
    expect(statuses(s)).toEqual({ a: "kept" });
    const out = run([act.undone()], s);
    expect(idsIn(out)).not.toContain("king");
    expect(idsIn(run([act.undone()], out))).toContain("king");
    const redone = run([act.undone(), act.redone(), act.redone()], out);
    expect(redone.scene).toEqual(s.scene);
    // An undo of the removal while the take waits brings the actor for good.
    const back = run([act.undone(), act.takeDropped()], asked);
    expect(back.scene.actors).toEqual(NEW_SCENE.actors);
  });

  // Why this test matters: an undo gives the play of before, and the order of
  // the actors is part of it. Whoever is back only for a take in the bin
  // stands at the end or in the middle of fewer actors, and that was noted as
  // the place they belong to.
  describe("and is back only for a take in the bin", () => {
    const CAST = ["king", "jester", "squirrel"];
    const out = (actorId: string) => act.actorRemoved({ actorId });
    const undos = (n: number) => Array.from({ length: n }, () => act.undone());
    const gone = run([
      ...dropped(take("a", { actorId: "squirrel" })),
      ...[out("squirrel"), out("king")],
    ]);
    const asked = run([act.takeBroughtBack()], gone);

    it("leaves again for the place it had", () => {
      expect(idsIn(asked)).toEqual(["jester", "squirrel"]);
      const s = run([act.takeDropped()], asked);
      expect(s).toEqual(gone);
      expect(idsIn(run(undos(2), s))).toEqual(CAST);
    });

    it("is stored with the place it had", () => {
      expect(sceneToStore(asked)).toEqual({ ...gone.scene, takes: [] });
    });

    it("has that place again when the keep of its take is undone", () => {
      const keep = act.takeKept({ takeId: "a" });
      const s = run([keep, act.undone()], asked);
      expect(s.scene.removed).toEqual(gone.scene.removed);
      expect(idsIn(run(undos(2), s))).toEqual(CAST);
      const again = run([act.redone(), act.undone()], s);
      expect(idsIn(run(undos(2), again))).toEqual(CAST);
    });

    it("counts for nobody who comes or goes in the meantime", () => {
      // The king waits before the jester, who goes, and comes back.
      const first = run([
        ...dropped(take("a")),
        ...[out("king"), out("jester"), act.undone()],
        ...[act.takeBroughtBack(), act.redone()],
      ]);
      expect(idsIn(first)).toEqual(["king", "squirrel"]);
      const s = run([act.takeDropped(), act.undone()], first);
      expect(idsIn(s)).toEqual(["jester", "squirrel"]);
      expect(idsIn(run([act.undone()], s))).toEqual(CAST);
      // The jester comes back while the king waits.
      const other = run([act.undone()], first);
      expect(idsIn(other)).toEqual(CAST);
      expect(idsIn(run([act.takeDropped()], other))).toEqual(idsIn(s));
    });

    describe("while somebody else has the name by now", () => {
      // Why these tests matter: two of one name cannot be told apart in any
      // sentence of the page: "Record Ada" for the one, or for the other. And
      // a name that was only lent must not be left behind by an undo.
      const namesIn = ({ scene }: TheaterDocumentState): string[] =>
        scene.actors.map((actor) => actor.name);
      const before = run(
        [act.actorRenamed({ actorId: "jester", name: "SQUIRREL" })],
        gone,
      );
      const back = run([act.takeBroughtBack()], before);

      it("is called by another one, for as long as it is back", () => {
        expect(namesIn(back)).toEqual(["SQUIRREL", "Squirrel 2"]);
        expect(sceneToStore(back)).toEqual({ ...before.scene, takes: [] });
        expect(run([act.takeDropped()], back)).toEqual(before);
      });

      it("keeps that one with its take, until the keep is undone", () => {
        const kept = run([act.takeKept({ takeId: "a" })], back);
        expect(namesIn(kept)).toEqual(["SQUIRREL", "Squirrel 2"]);
        expect(kept.guestName).toBeUndefined();
        const undone = run([act.undone()], kept);
        expect(undone.scene.removed).toEqual(before.scene.removed);
        expect(run([act.redone()], undone).scene).toEqual(kept.scene);
        expect(run(undos(3), undone).scene.actors).toEqual(NEW_SCENE.actors);
      });

      it("can be renamed, which an undo takes back", () => {
        const rename = act.actorRenamed({ actorId: "squirrel", name: "Eve" });
        const s = run([rename], back);
        expect(namesIn(s)).toEqual(["SQUIRREL", "Eve"]);
        expect(run([act.undone()], s)).toMatchObject({
          ...{ scene: back.scene, guestName: "Squirrel" },
        });
        const left = run([act.takeDropped()], s);
        expect(left.scene.removed!.map((one) => one.name)).toEqual([
          ...["King", "Eve"],
        ]);
        expect(run(undos(1), left).scene).toEqual(before.scene);
      });

      it("has its own again once that is free", () => {
        const s = run([act.undone()], back);
        expect(namesIn(s)).toEqual(["Jester", "Squirrel"]);
      });
    });
  });

  // Why this test matters: a name is stored in the middle of a word when the
  // page is put away. An undo that stops at half a name leads nowhere.
  it("goes on with the last name as one step", () => {
    const named = (name: string | null, actorId = "king") =>
      act.actorRenamed({ actorId, name: name ?? "", goesOn: true });
    const half = run([act.actorRenamed({ actorId: "king", name: "Be" })]);
    const s = run([named("Bea")], half);
    expect(s.past).toHaveLength(1);
    expect(run([act.undone()], s).scene).toEqual(NEW_SCENE);
    const back = run([named("King")], s);
    expect(back).toMatchObject({ scene: NEW_SCENE, past: [], future: [] });
    refuses(s, named(" "), named("Bob", "nobody"));
    // Only with the last step, and only for the same actor.
    expect(run([named("Bob", "jester")], half).past).toHaveLength(2);
    const later = run([act.actorRemoved({ actorId: "jester" })], half);
    expect(run([named("Bea")], later).past).toHaveLength(3);
  });

  it("changes the name and the figure of an actor, each as one step", () => {
    const s = run([
      act.actorRenamed({ actorId: "king", name: " Ada " }),
      act.actorRecast({ actorId: "king", figure: ADA }),
      act.actorRecast({ actorId: "king", libraryId: "builtin:jester" }),
    ]);
    const looks = (one: TheaterDocumentState) => {
      const { name, libraryId } = one.scene.actors[0]!;
      return [name, libraryId];
    };
    expect(s.past.map((o) => o.kind)).toEqual(["rename", "figure", "figure"]);
    expect(looks(s)).toEqual(["Ada", "builtin:jester"]);
    const one = run([act.undone()], s);
    expect(looks(one)).toEqual(["Ada", "own:ada1"]);
    expect(looks(run([act.undone(), act.undone()], one))).toEqual([
      "King",
      "builtin:king",
    ]);
    refuses(
      s,
      act.actorRenamed({ actorId: "king", name: "Ada" }),
      act.actorRenamed({ actorId: "king", name: " " }),
      act.actorRenamed({ actorId: "nobody", name: "Bob" }),
      act.actorRecast({ actorId: "king", libraryId: "builtin:jester" }),
      act.actorRecast({ actorId: "king", libraryId: "own:nobody" }),
      act.actorRecast({ actorId: "nobody", figure: figure("n") }),
    );
  });

  // Why this test matters: the page guesses where the neck is and how tall
  // somebody is. A person who corrects it has to find the way back.
  it("changes the height and the neck of an own figure", () => {
    const change = (one: Partial<OwnFigure>, actorId = "ada") =>
      act.figureChanged({ actorId, change: one });
    const s = run([
      added,
      change({ heightM: 0.4 }),
      change({ neck: 0.5, neckX: 0.1 }),
    ]);
    expect(s.past.map((o) => o.kind)).toEqual(["add", "height", "neck"]);
    expect(s.scene.figures).toEqual([
      figure("ada1", { heightM: 0.4, neck: 0.5, neckX: 0.1 }),
    ]);
    const undone = run([act.undone()], s);
    expect(undone.scene.figures).toEqual([figure("ada1", { heightM: 0.4 })]);
    expect(run([act.redone()], undone).scene).toEqual(s.scene);
    refuses(
      s,
      change({ heightM: 0.4 }),
      change({ heightM: 0 }),
      change({ neck: 0.1 }),
      change({ heightM: 2 }, "king"),
      change({ heightM: 2 }, "nobody"),
    );
  });

  // Why this test matters: a scene is stored with every change. What is
  // stored of a play that is closed must have the actor of every take in the
  // bin, and nothing that nobody can come back to.
  it("has in use whom a take or the script names, with their figures", () => {
    const adding = (actorId: string) =>
      act.actorAdded({ actorId, name: "A", figure: figure(actorId) });
    const ids = ["unused", "binned", "waiting", "says", "hears", "plays"];
    const all = run(ids.map(adding));
    const parts = [
      { lines: [{ id: "l1", actorId: "says", text: "Hi", to: "hears" }] },
    ];
    const s = run(
      [
        ...dropped(take("a", { actorId: "binned" })),
        ...ids.slice(0, -1).map((actorId) => act.actorRemoved({ actorId })),
      ],
      run([act.sceneOpened({ ...all.scene, parts })]),
    );
    const used = castInUse(s.scene, [{ actorId: "waiting" }]);
    expect(used.removed?.map((o) => o.actorId)).toEqual([
      ...["binned", "hears", "says", "waiting"],
    ]);
    expect(used.figures?.map((o) => libraryIdOf(o.figureId))).toEqual([
      ...["own:binned", "own:waiting", "own:says", "own:hears", "own:plays"],
    ]);
    expect(used.actors).toEqual(s.scene.actors);
    expect(used.takes).toEqual(s.scene.takes);
    expect(parseTheaterScene(JSON.parse(JSON.stringify(used)))).toEqual(used);
  });

  // Why this test matters: a purge drops the steps that have nothing left to
  // do. One about an actor still has.
  it("still undoes what was done to the actors after a purge", () => {
    const s = run([
      ...kept(take("a")),
      act.takeDeleted({ takeId: "a" }),
      act.actorRenamed({ actorId: "king", name: "Ada" }),
      act.actorRemoved({ actorId: "jester" }),
      act.takesPurged({ takeIds: ["a"] }),
    ]);
    expect(run([act.undone(), act.undone()], s).scene).toEqual(NEW_SCENE);
  });

  it("is refused in a file that has a take in the scene of one who left", () => {
    const [king, ...actors] = NEW_SCENE.actors;
    const removed = [{ ...king, place: 0 }];
    const takes = [{ ...take("a"), status: "kept" }];
    const file = { actors, removed, takes };
    expect(() => parseTheaterScene(file)).toThrow("take a has no actor");
    const binned = [{ ...take("a"), status: "deleted" }];
    expect(parseTheaterScene({ ...file, takes: binned }).takes).toHaveLength(1);
    for (const wrong of [{}, [{ ...king, place: -1 }], [king], [7]]) {
      expect(() =>
        parseTheaterScene({ actors, removed: wrong, takes: [] }),
      ).toThrow("scene: removed");
    }
    const twice = { ...file, actors: NEW_SCENE.actors, takes: [] };
    expect(() => parseTheaterScene(twice)).toThrow();
  });
});

describe("the stage of a new play", () => {
  // Why these tests matter: an empty stage is made by taking everybody away
  // without a way back. Done to a play in which somebody acted or was
  // prepared, that work would be gone.
  const ada = act.actorAdded({
    ...{ actorId: "ada", name: "Ada", libraryId: "builtin:king" },
  });
  const gone = {
    ...{ actorId: "ada", name: "Ada", libraryId: "builtin:king", place: 0 },
  };
  const figure = { figureId: "f1", heightM: 1.7, crownTop: 0, neck: 0.2 };

  it("is empty, and nothing leads back from it", () => {
    const s = run([act.castEmptied()]);
    expect(s).toMatchObject({ scene: { actors: [] }, past: [], future: [] });
    const added = run([ada, act.undone()], s);
    expect(added.scene.actors).toEqual([]);
    expect(added.future).toHaveLength(1);
  });

  it("is emptied with all that only led back to nothing", () => {
    for (const steps of [
      [ada, act.undone()],
      [act.actorRenamed({ actorId: "king", name: "Ada" }), act.undone()],
      [act.actorRemoved({ actorId: "king" }), act.undone()],
      [act.sceneOpened({ ...NEW_SCENE, removed: [gone], figures: [figure] })],
    ]) {
      const s = run([...steps, act.castEmptied()]);
      expect(s).toEqual(run([act.castEmptied()]));
    }
  });

  it("is not emptied where somebody or something is in it", () => {
    const line = { id: "l1", actorId: "king", text: "Who?" };
    for (const steps of [
      [act.castEmptied(), ada, act.undone()],
      dropped(take("c")),
      [act.sceneOpened({ ...NEW_SCENE, parts: [{ lines: [line] }] })],
      [act.sceneNamed("Later")],
      [act.actorRenamed({ actorId: "king", name: "Ada" })],
      [ada],
      kept(take("a")),
      [act.takeRecorded(take("b"))],
    ]) {
      const s = run(steps);
      expect(reduce(s, act.castEmptied())).toBe(s);
    }
  });

  it("has those who can play in any when it is left empty", () => {
    const s = run([act.castEmptied(), act.castLeft()]);
    expect(s).toMatchObject({ scene: NEW_SCENE, past: [], future: [] });
  });

  it("stays as it is when somebody or something is or was in it", () => {
    const empty = act.castEmptied();
    const nobody = { ...NEW_SCENE, actors: [] };
    for (const steps of [
      [empty, ada],
      // Somebody can be had back by a redo, or by a take that waits.
      [empty, ada, act.undone()],
      [act.sceneOpened({ ...nobody, removed: [gone] })],
      [act.sceneOpened({ ...nobody, figures: [figure] })],
      [empty, act.sceneNamed("Later")],
      [
        ...kept(take("a")),
        ...["king", "jester", "squirrel"].map((actorId) =>
          act.actorRemoved({ actorId }),
        ),
      ],
    ]) {
      const s = run(steps);
      expect(reduce(s, act.castLeft())).toBe(s);
    }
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
  // How a play is stored and its speeches are moved: none of them knows
  // anything but the JSON guards.
  const beside = [
    ...["actor-names", "clip-time", "own-figure", "pause-tidy"],
    ...["play-script", "script-text", "speech-lanes", "speech-moves"],
    ...["script-pace", "script-times", "script-turns", "script-voices"],
    ...["voice-span"],
  ].map((name) =>
    fileURLToPath(new URL(`theater/${name}.ts`, import.meta.url)),
  );
  expect([...seen].sort()).toEqual([start, ...beside].sort());
  expect([...packages].sort()).toEqual([
    "@reduxjs/toolkit",
    "gps-plus-slam-app-framework/utils/json-guards",
  ]);
});
