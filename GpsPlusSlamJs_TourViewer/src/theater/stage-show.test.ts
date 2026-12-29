/**
 * Why these tests matter: the person walks around figures that are drawn by
 * the frame. One that is shown a moment too long, or that turns from where it
 * stood in another take, is seen as a ghost of the scene.
 */
import {
  Group,
  Vector3,
  type BufferGeometry,
  type Mesh,
  type MeshBasicMaterial,
} from "three";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Character } from "./characters";
import { createStageShow, type ShownFigure } from "./stage-show";
import type { FigureGhost, TheaterFigure } from "./theater-figure";

function fakeFigure() {
  return {
    object: new Group(),
    update: vi.fn<TheaterFigure["update"]>(),
    jump: vi.fn<TheaterFigure["jump"]>(),
    showPicture: vi.fn<TheaterFigure["showPicture"]>(),
    takeFront: vi.fn<TheaterFigure["takeFront"]>(),
    ghost: vi.fn(() => ({
      object: new Group(),
      stand: vi.fn<FigureGhost["stand"]>(),
      dispose: vi.fn<FigureGhost["dispose"]>(),
    })),
    dispose: vi.fn<TheaterFigure["dispose"]>(),
  };
}
const made = new Map<string, ReturnType<typeof fakeFigure>>();
const make = vi.fn((libraryId: string, _own?: Character) => {
  const figure = fakeFigure();
  made.set(libraryId, figure);
  return figure;
});
const shown = (over: Partial<ShownFigure> = {}): ShownFigure => ({
  actorId: "king",
  libraryId: "builtin:king",
  placed: {
    feet: [1, 0, 2],
    head: { position: [0, 1.4, 0], rotation: [0, 0, 0, 1] },
  },
  mouth: "idle",
  isYou: false,
  ...over,
});
const COLOURS = { stage: "#010203", mark: "#040506" };
const VIEWER = new Vector3(0, 1.5, 0);
const king = () => made.get("builtin:king")!;

beforeEach(() => {
  made.clear();
  make.mockClear();
});

describe("the figures on the stage", () => {
  it("are made once, ahead of time", () => {
    const show = createStageShow(make, COLOURS);
    show.prepare([{ actorId: "king", libraryId: "builtin:king" }]);
    expect(king().object.visible).toBe(false);
    show.frame([shown()], 0.02, VIEWER);
    show.prepare([{ actorId: "king", libraryId: "builtin:king" }]);
    expect(make).toHaveBeenCalledOnce();
  });

  it("are seen only while they are on, and stand there at once", () => {
    const show = createStageShow(make, COLOURS);
    show.frame([shown({ mouth: "talk-a" })], 0.02, VIEWER);
    expect(king().object.visible).toBe(true);
    const { placed } = shown();
    expect(king().update).toHaveBeenLastCalledWith(
      placed,
      0.02,
      "talk-a",
      VIEWER,
      undefined,
    );
    expect(king().jump).toHaveBeenCalledOnce();
    show.frame([shown()], 0.02, VIEWER);
    expect(king().jump).toHaveBeenCalledOnce();

    show.frame([], 0.02, VIEWER);
    expect(king().object.visible).toBe(false);
    show.frame([shown()], 0.02, VIEWER);
    expect(king().jump).toHaveBeenCalledTimes(2);
  });

  // Why this test matters: who stands in another one is hidden, and the
  // person could not see whom their finger took.
  it("let the one at hand be seen over the others", () => {
    const show = createStageShow(make, COLOURS);
    const both = [
      shown(),
      shown({ actorId: "jester", libraryId: "builtin:jester" }),
    ];
    const jester = () => made.get("builtin:jester")!;
    show.frame(both, 0.02, VIEWER, "jester");
    expect(king().takeFront).toHaveBeenLastCalledWith(false);
    expect(jester().takeFront).toHaveBeenLastCalledWith(true);
    show.frame(both, 0.02, VIEWER, null);
    expect(jester().takeFront).toHaveBeenLastCalledWith(false);
  });

  it("jump when the play head did", () => {
    const show = createStageShow(make, COLOURS);
    show.frame([shown()], 0.02, VIEWER);
    show.jump();
    show.frame([shown()], 0.02, VIEWER);
    expect(king().jump).toHaveBeenCalledTimes(2);
  });
});

// Why these tests matter: an actor can get another figure, or the same one
// taller, while it stands there. The old one must go with its pictures, and
// nothing may be shown in place of a picture that is still read.
describe("an actor with a figure of the play's own", () => {
  const lookOf = (sizeM: number): Character => ({
    size: { sizeM, headM: sizeM * 0.8 },
    paint: vi.fn(),
  });
  const [first, taller] = [lookOf(1), lookOf(2)];
  const own = (as: Character | "reading") =>
    shown({ libraryId: "own:ada", own: as });
  const ada = () => made.get("own:ada")!;

  it("is made anew for another look, and the old one lets go", () => {
    const show = createStageShow(make, COLOURS);
    show.frame([own(first)], 0.02, VIEWER);
    show.haunt([own(first)], VIEWER);
    show.frame([own(first)], 0.02, VIEWER);
    expect(make).toHaveBeenCalledExactlyOnceWith("own:ada", first);
    const old = ada();
    const [ghost] = old.ghost.mock.results.map(
      ({ value }) => value as FigureGhost,
    );
    show.frame([own(taller)], 0.02, VIEWER);
    expect(make).toHaveBeenLastCalledWith("own:ada", taller);
    expect(old.dispose).toHaveBeenCalledOnce();
    expect(ghost!.dispose).toHaveBeenCalledOnce();
    expect(show.object.children).not.toContain(old.object);
    expect(show.object.children).not.toContain(ghost!.object);
    expect(show.object.children).toContain(ada().object);
    expect(ada().jump).toHaveBeenCalledOnce();
  });

  it("is another one when the actor is given one", () => {
    const show = createStageShow(make, COLOURS);
    show.frame([shown()], 0.02, VIEWER);
    show.frame([own(first)], 0.02, VIEWER);
    expect(king().dispose).toHaveBeenCalledOnce();
    expect(ada().object.visible).toBe(true);
  });

  it("is not seen while its picture is read, but its place is", () => {
    const show = createStageShow(make, COLOURS);
    show.prepare([own("reading")]);
    show.frame([{ ...own("reading"), isYou: true }], 0.02, VIEWER);
    show.haunt([own("reading")], VIEWER);
    expect(make).not.toHaveBeenCalled();
    const mark = show.object.getObjectByName("your mark")!;
    expect(mark.visible).toBe(true);
    expect(mark.position.x).toBe(1);
  });

  it("goes when the actor does", () => {
    const show = createStageShow(make, COLOURS);
    show.prepare([shown(), { ...own(first), actorId: "ada" }]);
    show.prepare([shown()]);
    expect(ada().dispose).toHaveBeenCalledOnce();
    expect(king().dispose).not.toHaveBeenCalled();
  });

  it("speaks as its voice does", () => {
    const show = createStageShow(make, COLOURS);
    const talk = { stretch: 0.1, lean: 0, rise: 0 };
    show.frame([{ ...own(first), talk }], 0.02, VIEWER);
    expect(ada().update.mock.lastCall![4]).toBe(talk);
  });
});

describe("the figure that the person is about to be", () => {
  const mark = (show: ReturnType<typeof createStageShow>) =>
    show.object.getObjectByName("your mark")!;

  // Why: a mark on the floor below a bench says that the figure will stand
  // there.
  it("lies on the surface that the figure stands on", () => {
    const show = createStageShow(make, COLOURS);
    const { head } = shown().placed;
    show.frame(
      [shown({ isYou: true, placed: { feet: [1, 0.45, 2], head } })],
      0.02,
      VIEWER,
    );
    expect(mark(show).position.y).toBeCloseTo(0.46);
    show.frame([shown({ isYou: true })], 0.02, VIEWER);
    expect(mark(show).position.y).toBeCloseTo(0.01);
  });

  // Why: the phone is where the figure's head is. Its picture would fill the
  // screen, and without any mark the person does not see where it will stand.
  it("is a mark on the floor while the phone is in it", () => {
    const show = createStageShow(make, COLOURS);
    const inIt = new Vector3(1.1, 1.5, 2);
    show.frame([shown({ isYou: true })], 0.02, inIt);
    expect(king().showPicture).toHaveBeenLastCalledWith(false);
    expect(mark(show).visible).toBe(true);
    expect(mark(show).position.x).toBe(1);
    expect(mark(show).position.z).toBe(2);
  });

  it("is seen where it stands away from the phone", () => {
    const show = createStageShow(make, COLOURS);
    show.frame([shown({ isYou: true })], 0.02, new Vector3(1, 1.5, 2.4));
    expect(king().showPicture).toHaveBeenLastCalledWith(true);
  });

  it("is seen while it is led, however near, with its mark on the ground", () => {
    // Why this test matters: a phone that looks down for a duck is right over
    // the figure. Whoever leads it would lose sight of it just then.
    const show = createStageShow(make, COLOURS);
    const { head } = shown().placed;
    const led = { groundY: 0.45, squash: 1, doing: "ducked" } as const;
    const placed = { feet: [1, 0.8, 2] as [number, number, number], head, led };
    show.frame([shown({ isYou: true, placed })], 0.02, new Vector3(1, 1, 2.1));
    expect(king().showPicture).toHaveBeenLastCalledWith(true);
    expect(mark(show).position.y).toBeCloseTo(0.46);
  });

  it("has the mark, and the stage its ring, in the colours that are given", () => {
    const { object } = createStageShow(make, COLOURS);
    const rings = object.children.map(
      (ring) => (ring as Mesh<BufferGeometry, MeshBasicMaterial>).material,
    );
    expect(rings.map(({ color }) => `#${color.getHexString()}`)).toEqual([
      COLOURS.stage,
      COLOURS.mark,
    ]);
  });

  it("leaves no mark behind when the take begins", () => {
    const show = createStageShow(make, COLOURS);
    show.frame([shown({ isYou: true })], 0.02, VIEWER);
    show.frame([], 0.02, VIEWER);
    expect(mark(show).visible).toBe(false);
    // Played back it is seen from as near as anyone likes.
    show.frame([shown()], 0.02, new Vector3(1, 1.5, 2));
    expect(king().showPicture).toHaveBeenLastCalledWith(true);
  });
});

describe("pale figures", () => {
  // Why this test matters: one is made in the time of several frames, and one
  // that is left standing looks like an actor.
  it("are shown as many as are asked for, and made only once", () => {
    const show = createStageShow(make, COLOURS);
    const pale = (n: number) =>
      Array.from({ length: n }, (_, i) => {
        const { actorId, libraryId, placed } = shown();
        return { actorId, libraryId, placed: { ...placed, size: i + 1 } };
      });
    show.frame([], 0.02, VIEWER);
    show.haunt(pale(3), VIEWER);
    const ghosts = king().ghost.mock.results.map(
      ({ value }) => value as FigureGhost,
    );
    const isSeen = () => ghosts.map(({ object }) => object.visible);
    expect(isSeen()).toEqual([true, true, true]);
    ghosts.forEach(({ stand }, i) =>
      expect(stand).toHaveBeenLastCalledWith(pale(3)[i]!.placed, VIEWER),
    );
    show.haunt(pale(1), VIEWER);
    expect(isSeen()).toEqual([true, false, false]);
    show.haunt([], VIEWER);
    expect(isSeen()).toEqual([false, false, false]);
    show.haunt(pale(3), VIEWER);
    expect(king().ghost).toHaveBeenCalledTimes(3);
    expect(king().object.visible).toBe(false);
  });
});
