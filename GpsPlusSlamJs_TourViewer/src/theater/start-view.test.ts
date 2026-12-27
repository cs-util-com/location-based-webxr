/**
 * Why these tests matter: before and after AR a person decides what to go on
 * with, what to give away and what to delete for good. They have to see which
 * scene it is about, what is in it and whether there is a copy, and nothing
 * that is of no use at the moment.
 */
import { describe, expect, it } from "vitest";
import { pageOf, PIN, RECORDED, takeOf } from "../test-support/page-state";
import {
  NEW_SCENE,
  theaterDocumentActions,
  theaterDocumentReducer,
  type NewTake,
} from "../theater-document";
import { markNow } from "./last-copy";
import { pageActions, type PageRootState } from "./page-slice";
import { nameAfter } from "./scene-folder";
import {
  lanesOf,
  listed,
  type ListedScene,
  type SceneContent,
} from "./scene-list";
import { playIn } from "./play-file";
import { startView } from "./start-view";

// Why this test matters: a word was taken out because nobody should hear it.
// Whoever gives the file away has to know that it is still in there.
it("says that cropped words are in the file, only when there are any", () => {
  const pauses = [{ fromS: 1, toS: 2, lengthS: 1 }];
  const note = (
    take: Partial<NewTake>,
    ...steps: Parameters<typeof pageOf>[0]
  ) => startView(pageOf(steps, [takeOf("a", take)])).cropNote;
  expect(note({ pauses })).toBe(
    "Cropped words stay in the saved file, so that the crop can be taken back.",
  );
  expect(note({})).toBe("");
  const longer = { pauses: [{ fromS: 1, toS: 2, lengthS: 3 }] };
  expect(note(longer)).toBe("");
  // Once the take was heard that is known, too.
  const read = pageActions.takeRead({
    ...{ takeId: "a", status: "ready" },
    speeches: [{ fromS: 0.5, toS: 1.6 }],
  });
  expect(note(longer, read)).not.toBe("");
  // One that waits behind the take asked about is in the file as well.
  const waits = pageActions.sceneChanged({
    ...{ scene: { is: "open" }, unusable: [] },
    waiting: [takeOf("b"), takeOf("c", { pauses })],
  });
  expect(note({}, waits)).not.toBe("");
});

describe("the page before AR", () => {
  it("counts what is there, what waits and what cannot be read", () => {
    const s = pageOf(
      [
        pageActions.sceneChanged({
          scene: { is: "open" },
          waiting: [takeOf("a"), takeOf("b")],
          unusable: ["lost"],
        }),
      ],
      [takeOf("kept")],
    );
    expect(startView(s).text).toBe(
      "The scene has 1 take. 2 takes wait for your decision. 1 recording cannot be read here. The saved file holds what is there.",
    );
    expect(startView(s).zipNote).toBe(
      "It holds 1 take of the scene, 2 takes you have not decided about, and 1 recording that cannot be read here, with voice and movement. Takes you dropped or replaced are not in it.",
    );
  });

  /** A scene with a kept take and two in the bin, one take that waits, and
   *  two folders that cannot be read. */
  const FULL = [
    pageActions.sceneChanged({
      scene: { is: "open" },
      waiting: [takeOf("waits")],
      unusable: ["lost-1", "lost-2"],
    }),
  ];
  const fullOf = (...more: Parameters<typeof pageOf>[0]) => {
    const s = pageOf(
      [...FULL, ...more],
      [takeOf("a"), takeOf("b"), takeOf("c")],
    );
    const { document } = s.theater;
    const takes = document.scene.takes.map((take, i) =>
      i === 0 ? take : { ...take, status: "deleted" as const },
    );
    const scene = { ...document.scene, takes };
    return {
      ...s,
      theater: { ...s.theater, document: { ...document, scene } },
    };
  };

  it("offers to delete only what there is", () => {
    // Why this test matters: a button that has nothing to delete makes a
    // person wonder what they are about to lose.
    const labels = (s: PageRootState) =>
      startView(s).deletes.map(({ asks }) => asks);
    expect(labels(pageOf([]))).toEqual([]);
    expect(labels(pageOf([], [takeOf("a")]))).toEqual(["scene"]);
    expect(labels(fullOf())).toEqual(["bin", "lost", "scene"]);
    const closed = pageActions.sceneChanged({ scene: { is: "busy" } });
    expect(labels(pageOf([closed], [takeOf("a")]))).toEqual([]);
  });

  it.each([
    [
      "bin",
      "This deletes 2 takes that you dropped, replaced or deleted, with voice and movement. The file you can save here does not hold them. This cannot be undone.",
      false,
    ],
    [
      "lost",
      "This deletes 2 recordings that cannot be read here, with whatever voice and movement is in there. First try to close this page and open it again: it may be able to read them then. The file does not hold the takes that you dropped, replaced or deleted. This cannot be undone.",
      true,
    ],
    [
      "scene",
      "This deletes the whole scene: 1 take of the scene, 1 take you have not decided about, 2 takes that you dropped, replaced or deleted, and 2 recordings that cannot be read here, with voice and movement. The file does not hold the takes that you dropped, replaced or deleted. This cannot be undone.",
      true,
    ],
  ] as const)(
    "says what goes before it empties the %s, and offers the file first",
    (asks, words, hasZip) => {
      // Why this test matters: nothing brings a voice back. A person has to
      // know what it is about, and to be able to take it along.
      const view = startView(fullOf(pageActions.asked(asks)));
      expect(view.question?.text).toBe(words);
      expect(view.question?.yes).toMatchObject({
        label: "Delete for good",
        isDisabled: false,
      });
      const zip = view.question?.zip ?? null;
      expect(zip?.label ?? null).toBe(hasZip ? "Save a copy first" : null);
      // One thing at a time.
      expect(view.deletes).toEqual([]);
    },
  );

  it.each<[string, Partial<NewTake>[], boolean]>([
    ["had a pin", [{ pins: [PIN] }, {}], true],
    ["had none", [{}, {}], false],
    ["held to a pin of one before it", [{ pins: [PIN] }, {}, {}], true],
    ["was moved behind it", [{ pins: [PIN], startS: 9 }, { leftAtS: 3 }], true],
  ])(
    "says that a figure may stand differently without a take that %s",
    (_name, older, isSaid) => {
      // Why this test matters: a take that goes on from a deleted one is held
      // by its pins. Emptying the bin looks as if it changed nothing.
      const chain = older.map((more, i) =>
        takeOf(`t${i}`, {
          startS: 5 * i,
          ...more,
          ...(i > 0 && { continuesId: `t${i - 1}` }),
        }),
      );
      const s = pageOf([pageActions.asked("bin")], chain);
      const { document } = s.theater;
      const takes = chain.map((take, i) => ({
        ...take,
        status: i === chain.length - 1 ? ("kept" as const) : "deleted",
      }));
      const scene = { ...document.scene, takes } as typeof document.scene;
      const text = startView({
        ...s,
        theater: { ...s.theater, document: { ...document, scene } },
      }).question!.text;
      const words =
        "1 take goes on from there: its figure may stand differently afterwards.";
      expect(text.includes(words)).toBe(isSaid);
      expect(text.includes("differently")).toBe(isSaid);
    },
  );

  it("speaks of the bin in a question only when something is in it", () => {
    // Why this test matters: a sentence about takes that nobody dropped makes
    // a person look for them.
    const textOf = (s: PageRootState) => startView(s).question?.text;
    const scene = pageOf([pageActions.asked("scene")], [takeOf("a")]);
    expect(textOf(scene)).toBe(
      "This deletes the whole scene: 1 take of the scene, with voice and movement. This cannot be undone.",
    );
    const lost = pageActions.sceneChanged({
      scene: { is: "open" },
      unusable: ["lost-1"],
    });
    expect(textOf(pageOf([lost, pageActions.asked("lost")]))).toBe(
      "This deletes 1 recording that cannot be read here, with whatever voice and movement is in there. First try to close this page and open it again: it may be able to read it then. This cannot be undone.",
    );
  });

  it.each([
    ["1 take", { a: 20, b: 12 }],
    ["2 takes", { a: 20, b: 13 }],
  ])("says that what was cut off is not in the file: %s", (cut, lengths) => {
    // Why this test matters: the words behind a cut are on this phone alone.
    // Whoever saves the file and deletes the scene would never miss them
    // until it is too late.
    const pageWith = (known: Readonly<Record<string, number>>) =>
      startView(
        pageOf(
          [pageActions.lengthsRead(known), pageActions.asked("scene")],
          [takeOf("a"), takeOf("b")],
        ),
      );
    const said = `What was recorded behind the end of ${cut} is not in`;
    const view = pageWith(lengths);
    expect(view.zipNote).toContain(`${said} it either.`);
    expect(view.question?.text).toContain(`${said} the file.`);
    for (const whole of [{}, { a: 12, b: 12.04 }]) {
      const { zipNote, question } = pageWith(whole);
      expect(`${zipNote} ${question?.text}`).not.toContain("behind the end");
    }
  });

  it("says it of any cut until the recordings are read", () => {
    // Why this test matters: reading them takes a while on a phone. Who is
    // quick would be told of nothing that is missing.
    const s = pageOf([pageActions.asked("scene")], [takeOf("a"), takeOf("b")]);
    const known = { a: 12 };
    for (const lengths of [{}, known]) {
      const view = startView({ ...s, page: { ...s.page, lengths } });
      const said =
        "If a take was cut shorter, the rest of its recording is not in";
      expect(view.zipNote).toContain(`${said} it either.`);
      expect(view.question?.text).toContain(`${said} the file.`);
    }
    expect(startView(s).zipNote).not.toContain("If a take");
  });

  it("keeps the question while the file is written and while it deletes", () => {
    // Why this test matters: the file is the last chance. A question that went
    // away with it would have to be looked for again.
    const { asked, begun, ended } = pageActions;
    const saved = fullOf(asked("scene"), begun("zip"), ended({ said: "Ok" }));
    expect(startView(saved).question?.yes.isDisabled).toBe(false);
    const saving = startView(fullOf(asked("scene"), begun("zip")));
    expect(saving.question?.zip).toMatchObject({ isBusy: true });
    expect(saving.question?.yes).toMatchObject({ isDisabled: true });
    const deleting = startView(fullOf(asked("scene"), begun("scene")));
    expect(deleting.question).toMatchObject({
      yes: { label: "Deleting", isBusy: true, isDisabled: true },
      no: { label: "Keep it", isDisabled: true },
    });
  });

  it("starts AR only with an open scene and a phone that has it", () => {
    expect(startView(pageOf([])).start.isDisabled).toBe(false);
    const without = startView(pageOf([pageActions.arProbed(false)]));
    expect(without.start.isDisabled).toBe(true);
    expect(without.text).toContain("no AR here");
    const opening = pageOf([
      pageActions.sceneChanged({ scene: { is: "opening" } }),
    ]);
    expect(startView(opening).start.isDisabled).toBe(true);
  });

  it.each([
    ["busy", { is: "busy" }, "another tab"],
    ["failed", { is: "failed", why: "No storage here." }, "No storage here."],
  ] as const)("offers another try when the scene is %s", (_, scene, words) => {
    const view = startView(pageOf([pageActions.sceneChanged({ scene })]));
    expect(view).toMatchObject({ does: "retry", isBad: true });
    expect(view.start).toMatchObject({ label: "Try again", isDisabled: false });
    expect(view.text).toContain(words);
    expect(view.card.copy).toBeNull();
  });

  it("does one thing at a time and says which", () => {
    const view = startView(pageOf([pageActions.begun("log")], [takeOf("a")]));
    expect(view.log).toMatchObject({ label: "Writing the log", isBusy: true });
    expect(view.start).toMatchObject({ isBusy: false, isDisabled: true });
    expect(view.card.copy?.zip.isDisabled).toBe(true);
  });

  it("has nothing to save in a new scene", () => {
    expect(startView(pageOf([]))).toMatchObject({
      card: { copy: null },
      zipNote: "",
    });
    expect(startView(pageOf([], [takeOf("a")]))).toMatchObject({
      card: { copy: { zip: { isDisabled: false } } },
      zipNote:
        "It holds 1 take of the scene, with voice and movement. Takes you dropped or replaced are not in it.",
    });
  });

  it("offers no file when every take was dropped", () => {
    // Why this test matters: a file without a recording in it, saved as "the
    // recordings", is found out only when the phone is empty.
    const dropped = pageOf([...RECORDED, { type: "retake" }]);
    expect(dropped.theater.document.scene.takes).toHaveLength(1);
    expect(startView(dropped)).toMatchObject({
      card: { copy: null },
      zipNote: "",
    });
  });
});

describe("what is not on the disk", () => {
  it("is said with a way to write it, also while that runs", () => {
    expect(startView(pageOf([])).trouble).toBe(null);
    const full = pageActions.troubled("No room.");
    expect(startView(pageOf([full])).trouble).toEqual({
      text: "No room.",
      again: { label: "Write it again", isBusy: false, isDisabled: false },
    });
    const writing = pageOf([full, pageActions.begun("writes")]);
    expect(startView(writing).trouble?.again).toEqual({
      label: "Writing",
      isBusy: true,
      isDisabled: true,
    });
  });
});

describe("the scenes of the phone", () => {
  const NOW = new Date(2026, 11, 25, 20, 30).getTime();
  const TODAY = new Date(2026, 11, 25, 18, 10).getTime();
  const MONDAY = new Date(2026, 11, 21, 19, 20).getTime();
  const idAt = (ms: number): string => nameAfter([], ms, 0);
  const [HERE, OLD] = [idAt(TODAY), idAt(MONDAY)];
  const KING = NEW_SCENE.actors[0]!;
  const content = (more: Partial<SceneContent> = {}): SceneContent => ({
    name: null,
    importedFrom: null,
    lanes: lanesOf(NEW_SCENE, [takeOf("o", { lengthS: 21 })], []),
    lengthS: 21,
    ...{ waiting: 0, unusable: 0, refused: 0 },
    ...more,
  });
  const other = (id = OLD, more: Partial<SceneContent> = {}): ListedScene =>
    listed(id, content(more), "no");
  type Steps = Parameters<typeof pageOf>[0];
  type Changed = Parameters<typeof pageActions.sceneChanged>[0];
  /** The page with the scene of today open, and `others` on the phone. */
  const withOthers = (
    others: readonly ListedScene[],
    kept: readonly NewTake[] = [takeOf("a")],
    { steps = [], more = {} }: { steps?: Steps; more?: Partial<Changed> } = {},
  ): PageRootState =>
    pageOf(
      [
        pageActions.sceneChanged({
          ...{ scene: { is: "open" }, sceneId: HERE },
          ...more,
        }),
        pageActions.scenesListed(others),
        ...steps,
      ],
      kept,
    );
  const view = (s: PageRootState) => startView(s, NOW);

  it("greets who comes for the first time, with nothing but a start and a file", () => {
    // Why this test matters: an empty list and a card of an empty scene
    // explain nothing to somebody who has never seen the page.
    const first = view(withOthers([], []));
    expect(first.card).toMatchObject({ is: "welcome", copy: null, notes: [] });
    expect(first.card.play?.parts).toHaveLength(3);
    expect(first).toMatchObject({ others: [], hint: "" });
    expect(first.openFile.isDisabled).toBe(false);
    // From the first other scene or the first take on there is something to
    // choose from.
    expect(view(withOthers([other()], [])).card.is).toBe("scene");
    expect(view(withOthers([])).card.is).toBe("scene");
  });

  it("puts the open scene on the card and the others on tiles", () => {
    const { card, others, begin } = view(
      withOthers([other(OLD, { name: "The nut" }), other(HERE)]),
    );
    expect(card).toMatchObject({
      sceneId: HERE,
      title: "Today, 18:10",
      facts: "0:12",
      play: { label: "King" },
      notes: [],
    });
    // The list was made before: the open one is not shown twice.
    expect(others).toHaveLength(1);
    expect(others[0]).toMatchObject({
      sceneId: OLD,
      title: "The nut",
      day: "Monday, 19:20",
      length: "0:21",
      marks: [],
      isDisabled: false,
    });
    expect(begin).toMatchObject({ label: "New play", isDisabled: false });
  });

  it("offers a new play beside an empty one, and on the first visit", () => {
    // Why this test matters: it is the only way to a play with figures of
    // one's own, and leads to its empty stage also where nothing is yet.
    expect(view(withOthers([], [])).begin.isDisabled).toBe(false);
    const empty = view(withOthers([other()], []));
    expect(empty.begin.isDisabled).toBe(false);
    expect(empty.card.cast?.names).toBe("King, Jester, and Squirrel");
    expect(empty.card).toMatchObject({
      title: "New play",
      notes: ["Nothing is recorded yet."],
      copy: null,
    });
  });

  /** Somebody in the open scene sounds different, and nobody acted. */
  const withSettings = (s: PageRootState): PageRootState => {
    const { document } = s.theater;
    const [first, ...rest] = document.scene.actors;
    const tuned = { ...first!, movement: { upright: false, smooth: 0 } };
    const scene = { ...document.scene, actors: [tuned, ...rest] };
    return {
      ...s,
      theater: { ...s.theater, document: { ...document, scene } },
    };
  };

  it("offers a new scene beside one that has a name or settings", () => {
    // Why this test matters: such a scene stays in the list. Without the
    // button there is no way from it to an empty one.
    const steps = [theaterDocumentActions.sceneNamed("Later")];
    const goes = pageActions.wentFor({ is: "new" });
    for (const others of [[], [other()]]) {
      const named = view(withOthers(others, [], { steps }));
      expect(named.begin).toMatchObject({ isDisabled: false });
      expect(named.card).toMatchObject({ is: "scene", title: "Later" });
      const tuned = view(withSettings(withOthers(others, [])));
      expect(tuned.begin).toMatchObject({ isDisabled: false });
      expect(tuned.card.is).toBe("scene");
      expect(tuned.deletes.map(({ asks }) => asks)).toEqual(["scene"]);
    }
    // Somebody else may have prepared it: who plays, and what they say.
    const play = { version: 2, playId: "talk", takes: [], clips: [] };
    const cast = [{ actorId: "ada", name: "Ada" }];
    const { scene } = playIn({ ...play, cast }, () => undefined);
    const prepared = withOthers([], []);
    const { theater } = prepared;
    const document = { ...theater.document, scene };
    const ready = view({ ...prepared, theater: { ...theater, document } });
    expect(ready.begin).toMatchObject({ isDisabled: false });
    expect(ready.card.is).toBe("scene");
    expect(ready.card).not.toMatchObject({ title: "New play" });
    expect(ready.deletes.map(({ asks }) => asks)).toEqual(["scene"]);
    const left = view(withOthers([], [], { steps: [...steps, goes] }));
    expect(left.others.map((one) => one.sceneId)).toEqual([HERE]);
  });

  it("greets nobody before it is known what is on the phone", () => {
    // Why this test matters: who has fifteen scenes and is told that nothing
    // is there yet believes that they are gone.
    const unknown = pageActions.sceneChanged({
      scene: { is: "open" },
      sceneId: HERE,
    });
    const s = pageOf([unknown]);
    const before = { ...s, page: { ...s.page, scenes: null } };
    expect(view(before).card.is).toBe("opening");
    expect(view(before).text).toBe("Opening your scene.");
    expect(view(before).unlisted).toBeNull();

    const { listFailed, listing } = pageActions;
    const withoutList = (...steps: Steps): PageRootState => {
      const state = pageOf([unknown, listFailed(), ...steps]);
      return { ...state, page: { ...state.page, scenes: null } };
    };
    const failed = view(withoutList());
    expect(failed.card).toMatchObject({ is: "scene", title: "New play" });
    expect(failed.unlisted).toEqual({
      text: "The scenes on this phone cannot be read.",
      again: { label: "Try again", isBusy: false, isDisabled: false },
    });
    expect(failed.wantsLog).toBe(true);
    expect(failed.start.isDisabled).toBe(false);
    expect(view(withoutList(listing())).unlisted?.again).toEqual({
      ...{ label: "Trying again", isBusy: true, isDisabled: true },
    });
    // The main button tries all of it again then.
    const stuck = pageActions.sceneChanged({ scene: { is: "busy" } });
    expect(view(withoutList(stuck)).unlisted).toBeNull();
    expect(view(pageOf([unknown, listFailed()])).card.is).toBe("scene");
    const listed = pageActions.scenesListed([]);
    const again = view(pageOf([unknown, listFailed(), listed]));
    expect(again).toMatchObject({ card: { is: "welcome" }, unlisted: null });
  });

  it("draws who plays when, in the colour of their lane in AR", () => {
    const kept = [
      takeOf("s", { actorId: "squirrel", startS: 5, lengthS: 5 }),
      takeOf("k", { lengthS: 5 }),
    ];
    const waiting = [takeOf("w", { startS: 15, lengthS: 5 })];
    const { card } = view(withOthers([], kept, { more: { waiting } }));
    expect(card.play).toEqual({
      label: "King and Squirrel",
      parts: [
        {
          ...{ libraryId: KING.libraryId, place: 0, tall: 0.8 },
          blocks: [
            { left: 0, width: 0.25, isWaiting: false },
            { left: 0.75, width: 0.25, isWaiting: true },
          ],
        },
        {
          ...{ libraryId: "builtin:squirrel", place: 2, tall: 0.5 },
          blocks: [{ left: 0.25, width: 0.25, isWaiting: false }],
        },
      ],
    });
    expect(card).toMatchObject({
      facts: "0:20",
      notes: ["1 take is not kept yet. Decide in AR."],
    });
  });

  // Why this test matters: a card is drawn without opening its scene. A
  // picture that is asked for in another scene is not there, or another one.
  it("says of an own figure in which scene its picture is, and how tall", () => {
    const giant = { figureId: "g", heightM: 9, crownTop: 0, neck: 0.3 };
    const { actorAdded, takeRecorded, takeKept } = theaterDocumentActions;
    const kept = takeOf("g", { actorId: "giant" });
    const steps = [
      actorAdded({ actorId: "giant", name: "Giant", figure: giant }),
      takeRecorded(kept),
      takeKept({ takeId: kept.takeId }),
    ];
    const { sceneChanged } = pageActions;
    const s = pageOf([sceneChanged({ scene: { is: "open" }, sceneId: "x" })]);
    const document = steps.reduce(theaterDocumentReducer, s.theater.document);
    const [part] = view({ ...s, theater: { ...s.theater, document } }).card
      .play!.parts;
    expect(part).toMatchObject({
      libraryId: "own:g",
      own: { sceneId: "x", name: "Giant", figure: giant },
      tall: 0.9,
    });
  });

  it("says on the card what cannot be read, and that there is no AR", () => {
    // Why this test matters: what can be done about it lies behind the dots.
    // Nobody looks there for a take they do not know to be broken.
    const s = withOthers([], undefined, {
      more: { unusable: ["lost"] },
      steps: [pageActions.arProbed(false)],
    });
    expect(view(s).card.notes).toEqual([
      "1 recording cannot be read here. The saved file holds what is there.",
      "There is no AR here. Open this page in Chrome on an Android phone.",
    ]);
    // It can still be saved there.
    expect(view(s).start.isDisabled).toBe(true);
    expect(view(s).card.copy?.zip.isDisabled).toBe(false);
  });

  it("says whether there is a copy and whether it is one of the scene as it is", () => {
    const s = withOthers([]);
    expect(view(s).card.copy).toMatchObject({
      words: "No copy saved yet",
      zip: { label: "Save a copy" },
    });
    const atMs = new Date(2026, 11, 25, 20, 1).getTime();
    const saved = pageActions.copySaved({ atMs, of: markNow(s) });
    const wordsOf = (kept: readonly NewTake[]) =>
      view(withOthers([], kept, { steps: [saved] })).card.copy?.words;
    expect(wordsOf([takeOf("a")])).toBe("Last copy: today, 20:01");
    expect(wordsOf([takeOf("a", { lengthS: 11 })])).toBe(
      "Last copy: today, 20:01. Changed since",
    );
  });

  it("asks to save first only while there is no copy of it as it is", () => {
    const s = withOthers([]);
    const saved = pageActions.copySaved({ atMs: NOW, of: markNow(s) });
    const asked = pageActions.asked("scene");
    const before = view(withOthers([], undefined, { steps: [asked] }));
    expect(before.question).toMatchObject({
      title: 'Delete "Today, 18:10"?',
      copied: "No copy saved yet",
      zip: { label: "Save a copy first" },
    });
    const after = view(withOthers([], undefined, { steps: [saved, asked] }));
    expect(after.question).toMatchObject({
      copied: "Last copy: today, 20:30",
      zip: null,
    });
    // No copy holds what is in the bin.
    const bin = view(
      withOthers([], undefined, { steps: [pageActions.asked("bin")] }),
    );
    expect(bin.question).toMatchObject({ title: "Empty the bin?", copied: "" });
  });

  it("marks the second of two that are the same scene, and only that", () => {
    const taken = other(idAt(TODAY + 1), { importedFrom: HERE });
    const { card, others } = view(withOthers([taken]));
    expect(card).toMatchObject({ title: "Today, 18:10", origin: "" });
    expect(others[0]).toMatchObject({
      title: "Today, 18:10 (2)",
      marks: ["Second copy"],
    });
    const open = view(
      withOthers([other(HERE)], undefined, {
        more: { sceneId: taken.sceneId },
      }),
    );
    // The scene in the document says itself where it came from.
    expect(open.others[0]).toMatchObject({ marks: [] });
  });

  it("says on a tile what sets it apart", () => {
    const [waiting] = view(withOthers([other(OLD, { waiting: 2 })])).others;
    expect(waiting?.marks).toEqual(["2 takes are not kept"]);
    const lost = other(OLD, { lanes: [], unusable: 1 });
    expect(view(withOthers([lost])).others[0]).toMatchObject({
      length: "",
      play: null,
      marks: ["1 recording cannot be read"],
    });
    const spoilt = other(OLD, { lanes: [], unusable: 3, refused: 1 });
    expect(view(withOthers([spoilt])).others[0]?.marks).toEqual([
      "2 recordings cannot be read",
      "1 scene file cannot be read",
    ]);
    // Why: the one may be there again with the next look, the other stays so.
    const away = listed(OLD, null, "elsewhere");
    expect(view(withOthers([away])).others[0]?.marks).toEqual([
      "Open in another tab",
      "Cannot be read right now",
    ]);
    const foreign = { ...listed(OLD, null, "no"), isOtherVersion: true };
    expect(view(withOthers([foreign])).others[0]?.marks).toEqual([
      "Made by another version of this page",
    ]);
  });

  // Why this test matters: it cannot be opened, and so not deleted there. It
  // would stand in the list for good.
  it("can be deleted there only when this page can never open them", () => {
    const foreign = { ...listed(OLD, null, "no"), isOtherVersion: true };
    const all = [foreign, listed(HERE, null, "no")];
    const { others } = view(withOthers([foreign]));
    expect(others[0]?.deletes).toMatch(/^Delete ./);
    const away = view(withOthers([listed(OLD, null, "no")]));
    expect(away.others[0]?.deletes).toBeNull();
    const steps = [pageActions.askedOfListed(OLD)];
    const { question } = view(withOthers(all, undefined, { steps }));
    expect(question).toMatchObject({
      title: `Delete "${others[0]!.title}"?`,
      copied: "",
      zip: null,
      yes: { label: "Delete for good", isDisabled: false },
      no: { label: "Keep it" },
    });
    expect(question!.text).toMatch(/cannot show what is in it/);
    const after = [...steps, pageActions.asked(null)];
    expect(view(withOthers(all, undefined, { steps: after })).question).toBe(
      null,
    );
  });

  it("shows the scene that was tapped at once, and the one that was left among the others", () => {
    // Why this test matters: reading a scene takes a while on a phone. A tap
    // that changes nothing is made again.
    const goes = pageActions.wentFor({ is: "scene", sceneId: OLD });
    const opening = pageActions.sceneChanged({ scene: { is: "opening" } });
    for (const steps of [[goes], [goes, opening]]) {
      const all = [other(HERE), other(OLD, { name: "The nut" })];
      const s = view(withOthers(all, undefined, { steps }));
      expect(s.card).toMatchObject({
        ...{ is: "opening", sceneId: OLD, title: "The nut", copy: null },
        notes: ["Opening"],
      });
      expect(s.others.map((one) => one.sceneId)).toEqual([HERE]);
      expect(s.others[0]?.isDisabled).toBe(true);
      expect(s.start.isDisabled).toBe(true);
      expect(s.openFile.isDisabled).toBe(true);
      expect(s.text).toBe("Opening your scene.");
      expect(s.isSaid).toBe(false);
    }
  });

  it("lets no scene be tapped while the page opens one by itself", () => {
    // Why this test matters: a tile that looks alive and does nothing is
    // tapped again and again.
    const opening = pageActions.sceneChanged({ scene: { is: "opening" } });
    const [tile] = view(
      withOthers([other()], undefined, { steps: [opening] }),
    ).others;
    expect(tile?.isDisabled).toBe(true);
    // Out of a scene that another tab has a tap leads.
    const busy = pageActions.sceneChanged({ scene: { is: "busy" } });
    const [way] = view(
      withOthers([other()], undefined, { steps: [busy] }),
    ).others;
    expect(way?.isDisabled).toBe(false);
  });

  it("says that a new one is on its way", () => {
    const steps = [pageActions.wentFor({ is: "new" })];
    const s = view(withOthers([other()], undefined, { steps }));
    expect(s.card).toMatchObject({ is: "opening", title: "New play" });
    expect(s.begin).toMatchObject({ isBusy: true, isDisabled: true });
    expect(s.others.map((one) => one.sceneId)).toEqual([HERE, OLD]);
  });

  it("opens a file with a way out, and lets nothing else be tapped", () => {
    const steps = (isCalledOff: boolean) => [
      pageActions.wentFor({ is: "file", isCalledOff }),
    ];
    const s = view(withOthers([other()], undefined, { steps: steps(false) }));
    expect(s.card).toMatchObject({ is: "file", title: "Opening the file" });
    expect(s.callOff).toEqual({
      ...{ label: "Cancel", isBusy: false, isDisabled: false },
    });
    expect(s.start.isDisabled).toBe(true);
    const off = view(withOthers([other()], undefined, { steps: steps(true) }));
    expect(off.callOff).toMatchObject({ label: "Stopping", isDisabled: true });
    expect(view(withOthers([])).callOff).toBeNull();
  });

  it("asks for headphones once somebody plays", () => {
    // Why this test matters: without them the first voice is in the take of
    // the second one as well, and nothing takes it out again.
    const hint = (kept: readonly NewTake[]) => view(withOthers([], kept)).hint;
    expect(hint([])).toBe("");
    expect(hint([takeOf("a")])).toBe(
      "Wear headphones: the microphone hears the King too.",
    );
    expect(hint([takeOf("a"), takeOf("b", { actorId: "jester" })])).toBe(
      "Wear headphones: the microphone hears the others too.",
    );
    // Not of an AR that cannot be started now.
    for (const step of [
      pageActions.arProbed(false),
      pageActions.wentFor({ is: "file", isCalledOff: false }),
    ]) {
      expect(view(withOthers([], undefined, { steps: [step] })).hint).toBe("");
    }
  });

  it("offers the log beside whatever failed", () => {
    const wants = (...steps: Steps) =>
      view(withOthers([], undefined, { steps })).wantsLog;
    expect(wants()).toBe(false);
    expect(wants(pageActions.told("Saved."))).toBe(false);
    expect(wants(pageActions.warned("No."))).toBe(true);
    for (const scene of [
      { is: "busy" },
      { is: "opening" },
      { is: "failed", why: "No storage here." },
    ] as const) {
      expect(wants(pageActions.sceneChanged({ scene }))).toBe(true);
    }
  });

  it("has the name, and what it is called without one, behind the dots", () => {
    const steps = [pageActions.moreShown(true)];
    expect(view(withOthers([])).more).toBeNull();
    expect(view(withOthers([], undefined, { steps })).more).toEqual({
      title: "Today, 18:10",
      name: "",
      unnamed: "Today, 18:10",
    });
    const written = [...steps, pageActions.nameWritten("The n")];
    const s = view(withOthers([], undefined, { steps: written }));
    expect(s.more?.name).toBe("The n");
  });

  it("can delete a scene that has nothing but a name", () => {
    // Why this test matters: it stays in the list for good otherwise.
    const s = withOthers([other(HERE, { lanes: [], name: "Later" })], [], {
      steps: [pageActions.moreShown(true)],
    });
    expect(view(s).deletes.map(({ asks }) => asks)).toEqual(["scene"]);
    const asked = withOthers([other(HERE, { lanes: [] })], [], {
      steps: [pageActions.asked("scene")],
    });
    expect(view(asked).question).toMatchObject({
      text: "This deletes the scene. Nothing is recorded in it. This cannot be undone.",
      zip: null,
    });
  });

  it("tells once that the browser may clear scenes, when there are any", () => {
    const steps = [pageActions.persistAnswered(false)];
    const tells = (others: ListedScene[], kept: NewTake[]) =>
      view(withOthers(others, kept, { steps })).mayBeCleared;
    expect(tells([], [])).toBe(false);
    expect(tells([], [takeOf("a")])).toBe(true);
    expect(tells([other()], [])).toBe(true);
    expect(view(withOthers([])).mayBeCleared).toBe(false);
  });
});
