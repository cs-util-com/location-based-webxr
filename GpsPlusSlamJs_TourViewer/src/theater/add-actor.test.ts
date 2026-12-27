// @vitest-environment jsdom
/**
 * Why these tests matter: a play that names a picture which is not on the disk
 * shows an outline for ever, and an actor that is put into another play than
 * the one it was chosen for changes that without anybody wanting it.
 */
import { Blob as NodeBlob } from "node:buffer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCharacterLibrary } from "../characters/character-library";
import { memoryLibraryStore } from "../characters/test-support/memory-library-store";
import { drawn, person } from "../test-support/figure-pixels";
import { pixelCanvases } from "../test-support/pixel-canvas";
import { openLast, storedScene, theaterBed } from "../test-support/theater-bed";
import {
  MOST_ACTORS,
  NEW_SCENE,
  theaterDocumentActions,
} from "../theater-document";
import { addActor, whyNoFigure } from "./add-actor";
import { figureNamed, MOST_FIGURES, sizeOfFigure } from "./own-figure";
import { readFigure } from "./own-picture";
import { pageReducer, type PageRootState } from "./page-slice";
import type { HeldScene } from "./scene-store";
import {
  purgeBegun,
  theaterReducer,
  theaterStepped,
  type FlowEvent,
} from "./theater-session-slice";

let canvases: ReturnType<typeof pixelCanvases>;
let bed: ReturnType<typeof theaterBed>;
let page: ReturnType<typeof bed.page>;
let scene: HeldScene;
let s: PageRootState;
const changed = vi.fn();
const names = () => s.theater.document.scene.actors.map(({ name }) => name);

const dispatch = (action: Parameters<typeof theaterReducer>[1]): void => {
  s = { ...s, theater: theaterReducer(s.theater, action) };
};
const add = (...[who]: [Parameters<typeof addActor>[1]]) =>
  addActor({ state: () => s, dispatch, scene: () => scene, changed }, who);
const { picture } = person({ headPart: 0.25, wide: 1 });
const drawing = (): Blob => canvases.fileOf(picture);
const picturesOnDisk = async () =>
  (await bed.disk.list(scene.sceneId)).files.filter((file) =>
    file.startsWith("figure-"),
  );

beforeEach(async () => {
  // That of jsdom cannot be read.
  vi.stubGlobal("Blob", NodeBlob);
  canvases = pixelCanvases();
  changed.mockReset();
  bed = theaterBed();
  page = bed.page();
  scene = await openLast(page);
  const begins = theaterDocumentActions.sceneOpened(scene.scene);
  s = {
    theater: theaterReducer(undefined, begins),
    page: pageReducer(undefined, { type: "begin" }),
  };
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("somebody new in the play", () => {
  it("is drawn by the picture that was chosen, as tall as a person", async () => {
    const { actorId, sure } = await add({ name: " Ada ", picture: drawing() });
    expect(sure).toBe("neck");
    const { actors, figures } = s.theater.document.scene;
    const ada = actors.at(-1)!;
    expect(ada).toMatchObject({ actorId, name: "Ada" });
    const figure = figureNamed(figures, ada.libraryId)!;
    expect(sizeOfFigure(figure).sizeM).toBeCloseTo(1.7, 1);
    const file = (await scene.readPicture(figure.figureId))!;
    const { width, height } = canvases.of(
      (await readFigure(file, figure)).idle,
    );
    expect(height).toBeGreaterThan(width);
    expect(changed).toHaveBeenCalledOnce();
  });

  // Why this test matters: the way from the character maker into a play. Its
  // files are what the maker stores, and the play has to keep its own copy.
  it("comes out of the library of the maker, and stays when it is gone there", async () => {
    const library = createCharacterLibrary(memoryLibraryStore());
    const { width: w, height: h, data } = picture;
    const cells = drawn(4 * w, h, [
      (x, y) => data[(y * w + (x % w)) * 4 + 3]! > 0,
    ]);
    const { libraryId } = await library.save({
      ...{ name: "Bob", steady: true, describedAs: "" },
      ...{ frames: canvases.fileOf(cells), image: drawing() },
    });
    const { record, frames } = await library.files(libraryId);
    await add({ name: record.name, frames });
    await library.remove(libraryId);
    expect(names().at(-1)).toBe("Bob");
    const [figure] = s.theater.document.scene.figures!;
    expect(figure!.hasMouths).toBe(true);
    const file = (await scene.readPicture(figure!.figureId))!;
    expect(Object.keys(await readFigure(file, figure!))).toHaveLength(3);
  });

  // Why this test matters: a page can end at any moment. What the play names
  // has to be on the disk before the play says so.
  it("is named only when its picture is on the disk", async () => {
    page.holdOf = /write .*figure-/;
    const adding = add({ name: "Ada", picture: drawing() });
    await vi.waitFor(() =>
      expect(page.steps.some((step) => step.includes("figure-"))).toBe(true),
    );
    expect(names()).not.toContain("Ada");
    page.release();
    await adding;
    await scene.saveScene(s.theater.document.scene);
    const stored = await storedScene(bed.disk, scene.sceneId);
    expect(stored.figures).toHaveLength(1);
    expect(await picturesOnDisk()).toHaveLength(1);
  });

  it("is one step for undo and redo", async () => {
    const before = s.theater.document.scene.actors;
    await add({ name: "Ada", picture: drawing() });
    const after = s.theater.document.scene.actors;
    dispatch(theaterStepped({ type: "undo" }));
    expect(s.theater.document.scene.actors).toEqual(before);
    dispatch(theaterStepped({ type: "redo" }));
    expect(s.theater.document.scene.actors).toEqual(after);
  });
});

describe("somebody who cannot be added", () => {
  function expectUnchanged(): void {
    expect(names()).toEqual(NEW_SCENE.actors.map(({ name }) => name));
    expect(changed).not.toHaveBeenCalled();
  }

  it.each<[string, string, () => Blob]>([
    ["A name needs at least one letter.", " ", drawing],
    [
      "There is nobody in this picture.",
      "Ada",
      () => canvases.fileOf(drawn(20, 40, [])),
    ],
    [
      "This picture could not be opened. PNG, JPEG and WebP work.",
      "Ada",
      () => new Blob(["words"]),
    ],
  ])("is told why, and nothing is stored: %s", async (why, name, file) => {
    await expect(add({ name, picture: file() })).rejects.toThrow(why);
    expect(await picturesOnDisk()).toEqual([]);
    expectUnchanged();
  });

  it("is not in the play when the disk is full", async () => {
    page.failOf = /figure-/;
    const adding = add({ name: "Ada", picture: drawing() });
    await expect(adding).rejects.toThrow();
    page.failOf = null;
    expect(await picturesOnDisk()).toEqual([]);
    expectUnchanged();
  });

  it("does not get into another play that was opened meanwhile", async () => {
    const first = scene;
    let asked = 0;
    const adding = addActor(
      {
        ...{ state: () => s, dispatch, changed },
        scene: () => (asked++ === 0 ? first : ({} as HeldScene)),
      },
      { name: "Ada", picture: drawing() },
    );
    await expect(adding).rejects.toThrow("Another scene was opened");
    expect(await picturesOnDisk()).toEqual([]);
    expectUnchanged();
  });
});

// Why these tests matter: a picture that is written for nobody takes room on a
// phone whose recordings need it, and stays until the scene is opened anew.
// Words about something else send a person to look in the wrong place.
describe("somebody who cannot be added now", () => {
  const steps = (...events: FlowEvent[]): void =>
    events.forEach((event) => dispatch(theaterStepped(event)));
  const RECORDING: FlowEvent[] = [
    ...[{ type: "mic opened" }, { type: "enter ar" }, { type: "place" }],
    ...[{ type: "choose", actorId: "king", headS: 0 }],
    ...[{ type: "record", headS: 0 }],
    { type: "countdown end", takeId: "a" },
  ] as FlowEvent[];
  const REVIEWING: FlowEvent[] = [...RECORDING, { type: "stop", recordedS: 1 }];
  const added = (i: number, own: boolean) => {
    const figure = { figureId: `f${i}`, heightM: 1, crownTop: 0, neck: 0.3 };
    const looks = own ? { figure } : { libraryId: "builtin:king" };
    const who = { actorId: `a${i}`, name: "A" };
    dispatch(theaterDocumentActions.actorAdded({ ...who, ...looks }));
  };
  const fill = (n: number, own: boolean) => () => {
    for (let i = 0; i < n; i++) added(i, own);
  };
  const BUSY = "Nobody can be added now. Finish what you do in AR first.";

  // Why this test matters: "nobody can be added" answers no question of a
  // person who only wants another picture, or none of its background.
  it("speaks of the picture where one who plays is to get another", () => {
    steps(...RECORDING);
    expect(whyNoFigure(s.theater, "king")).toBe(
      "The picture cannot be changed now. Finish what you do in AR first.",
    );
    expect(whyNoFigure(s.theater)).toBe(BUSY);
  });

  it.each<[string, () => void, string]>([
    ["in a recording", () => steps(...RECORDING), BUSY],
    ["while a take is looked at", () => steps(...REVIEWING), BUSY],
    [
      "while takes are deleted",
      () => dispatch(purgeBegun()),
      "Takes are being deleted. Try again in a moment.",
    ],
    [
      "to as many figures as there can be",
      fill(MOST_FIGURES, true),
      `A play can have ${MOST_FIGURES} figures of its own.`,
    ],
    [
      "to as many actors as there can be",
      fill(MOST_ACTORS, false),
      `A play can have ${MOST_ACTORS} characters.`,
    ],
  ])("%s is told why, and no picture is written", async (_, make, why) => {
    make();
    const before = names();
    const adding = add({ name: "Ada", picture: drawing() });
    await expect(adding).rejects.toThrow(why);
    expect(await picturesOnDisk()).toEqual([]);
    expect(names()).toEqual(before);
    expect(changed).not.toHaveBeenCalled();
  });

  // Why this test matters: writing takes a while, and a take can begin in it.
  it("is told that too when it changes while the picture is written", async () => {
    page.holdOf = /write .*figure-/;
    const adding = add({ name: "Ada", picture: drawing() });
    await vi.waitFor(() =>
      expect(page.steps.some((step) => step.includes("figure-"))).toBe(true),
    );
    steps(...RECORDING);
    page.release();
    await expect(adding).rejects.toThrow(BUSY);
    expect(names()).not.toContain("Ada");
  });
});
