/**
 * Why these tests matter: a figure is made anew whenever it gets another
 * look, which takes the time of several frames. One that is made for nothing
 * stutters, one that is not made keeps the look that was changed, and a
 * picture that does not come must not leave a voice without a body.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Character } from "./characters";
import { paintOutline } from "./outline-sheet";
import { createOwnLooks, readLook } from "./own-looks";
import { sizeOfFigure } from "./own-figure";
import type { FigureSheet } from "./sheet-paint";

vi.mock("./outline-sheet", () => ({
  paintOutline: vi.fn((name: string) => ({ outline: name })),
}));

const ADA = { figureId: "ada", heightM: 1.2, crownTop: 0.1, neck: 0.3 };
const actorOf = (over: object = {}) => ({
  ...{ actorId: "a", libraryId: "own:ada", name: "Ada" },
  ...over,
});
const PICTURES = { idle: { of: "ada" } } as unknown as FigureSheet["pictures"];

const read = vi.fn<(id: string) => Promise<Blob | null>>();
const decode = vi.fn(() => Promise.resolve(PICTURES));
const add = vi.fn();
const onRead = vi.fn();
const looksOf = () => createOwnLooks({ read, decode, log: { add }, onRead });

beforeEach(() => {
  vi.clearAllMocks();
  decode.mockImplementation(() => Promise.resolve(PICTURES));
  read.mockResolvedValue(new Blob(["drawn"]));
});
/** The look of `actor` once it is known. */
async function lookOf(
  looks: ReturnType<typeof looksOf>,
  figures = [ADA],
  actor = actorOf(),
): Promise<Character> {
  await vi.waitFor(() => expect(looks.of(figures, actor)).not.toBe("reading"));
  return looks.of(figures, actor) as Character;
}

describe("the look of an own figure", () => {
  it("is its picture, at the size that the play says", async () => {
    const looks = looksOf();
    expect(looks.of([ADA], actorOf())).toBe("reading");
    const { size, paint } = await lookOf(looks);
    expect(onRead).toHaveBeenCalledOnce();
    expect(size).toEqual(sizeOfFigure(ADA));
    const { crownTop, neck } = ADA;
    expect(paint()).toEqual({
      pictures: PICTURES,
      layout: { crownTop, neck, neckX: 0 },
    });
  });

  it("is the same one until something of it is changed", async () => {
    const looks = looksOf();
    const first = await lookOf(looks);
    expect(looks.of([{ ...ADA }], actorOf({ name: "Eve" }))).toBe(first);
    const taller = looks.of([{ ...ADA, heightM: 2 }], actorOf());
    expect(taller).not.toBe(first);
    expect((taller as Character).size.sizeM).toBeGreaterThan(2);
    // Its picture never changes: it is read once.
    expect(read).toHaveBeenCalledOnce();
  });

  it("is asked for by nobody whom this page paints itself", () => {
    const king = actorOf({ libraryId: "builtin:king" });
    expect(looksOf().of([ADA], king)).toBeUndefined();
    expect(read).not.toHaveBeenCalled();
  });

  it.each([
    ["is not there", () => read.mockResolvedValue(null)],
    ["cannot be read", () => read.mockRejectedValue(new Error("bad sector"))],
    ["is broken", () => decode.mockRejectedValueOnce(new Error("no PNG"))],
  ])(
    "is an outline when its picture %s, and the log says so",
    async (_, make) => {
      make();
      const looks = looksOf();
      const look = await lookOf(looks);
      expect(look.size).toEqual(sizeOfFigure(ADA));
      expect(look.paint()).toEqual({ outline: "Ada" });
      expect(vi.mocked(paintOutline).mock.calls[0]![1]).toMatchObject({
        neck: ADA.neck,
      });
      expect(add).toHaveBeenCalledExactlyOnceWith(
        "error",
        expect.objectContaining({ where: "picture of figure ada" }),
      );
      // The name is on it.
      const renamed = looks.of([ADA], actorOf({ name: "Eve" })) as Character;
      expect(renamed.paint()).toEqual({ outline: "Eve" });
      expect(looks.of([ADA], actorOf({ name: "Eve" }))).toBe(renamed);
    },
  );

  it("is an outline at once when the play has no such figure", () => {
    const look = looksOf().of([ADA], actorOf({ libraryId: "own:bob" }));
    expect((look as Character).paint()).toEqual({ outline: "Ada" });
    expect(read).not.toHaveBeenCalled();
  });

  // Why this test matters: a picture takes megabytes, and the next scene has
  // others.
  it("is read ahead for a cast, and let go with it", async () => {
    const looks = looksOf();
    const cast = { figures: [ADA], actors: [actorOf()] };
    looks.hold(cast);
    looks.hold(cast);
    expect(read).toHaveBeenCalledExactlyOnceWith("ada");
    await lookOf(looks);
    looks.hold({ actors: [] });
    expect(looks.of([ADA], actorOf())).toBe("reading");
    expect(read).toHaveBeenCalledTimes(2);
  });

  // Why this test matters: a picture is some hundred times larger decoded than
  // in its file, and a phone that decodes all of them at once has all of them
  // twice in memory. It ends the page, with the take that is being recorded.
  it("is decoded after the one before it, and not when it was let go", async () => {
    const gives: (() => void)[] = [];
    decode.mockImplementation(
      () => new Promise((done) => gives.push(() => done(PICTURES))),
    );
    const cast = (...ids: string[]) => ({
      figures: ids.map((figureId) => ({ ...ADA, figureId })),
      actors: ids.map((id) => actorOf({ actorId: id, libraryId: `own:${id}` })),
    });
    const isRead = () => read.mock.calls.map(([id]) => id);
    const looks = looksOf();
    looks.hold(cast("ada", "bob", "eve"));
    await vi.waitFor(() => expect(gives).toHaveLength(1));
    expect(isRead()).toEqual(["ada"]);
    looks.hold(cast("ada", "eve"));
    gives[0]!();
    await vi.waitFor(() => expect(gives).toHaveLength(2));
    expect(isRead()).toEqual(["ada", "eve"]);
    expect(onRead).toHaveBeenCalledOnce();
  });

  // Why this test matters: a figure is made in the moment in which its picture
  // comes, and that takes several frames. In a recording they are missing in
  // the movement for good.
  it("does not come while nobody has time for it", async () => {
    let isBusy = false;
    const looks = createOwnLooks({
      ...{ read, decode, log: { add }, onRead, isBusy: () => isBusy },
    });
    const cast = {
      figures: [ADA, { ...ADA, figureId: "bob" }],
      actors: [actorOf(), actorOf({ actorId: "b", libraryId: "own:bob" })],
    };
    looks.hold(cast);
    isBusy = true;
    await new Promise((done) => setTimeout(done));
    expect(decode).toHaveBeenCalledOnce();
    expect(looks.of(cast.figures, cast.actors[0]!)).toBe("reading");
    looks.hold(cast);
    expect(onRead).not.toHaveBeenCalled();
    expect(read).toHaveBeenCalledOnce();
    isBusy = false;
    looks.hold(cast);
    expect(onRead).toHaveBeenCalledOnce();
    expect(looks.of(cast.figures, cast.actors[0]!)).not.toBe("reading");
    await vi.waitFor(() => expect(onRead).toHaveBeenCalledTimes(2));
  });

  // Why this test matters: a phone without memory can fail with a picture that
  // is fine. The voice still needs a body.
  it("has an outline for when no figure can be made of it", async () => {
    const look = await lookOf(looksOf());
    expect(look.instead!.size).toEqual(look.size);
    expect(look.instead!.paint()).toEqual({ outline: "Ada" });
  });

  it("does not come after it was let go", async () => {
    let give = (_: Blob): void => undefined;
    read.mockImplementationOnce(() => new Promise((done) => (give = done)));
    const looks = looksOf();
    looks.hold({ figures: [ADA], actors: [actorOf()] });
    looks.hold({ actors: [] });
    give(new Blob(["late"]));
    await new Promise((done) => setTimeout(done));
    expect(onRead).not.toHaveBeenCalled();
  });

  it("is the same for a card", async () => {
    const source = { read, decode, log: { add } };
    const look = await readLook(source, "Ada", ADA);
    expect(look.paint()).toMatchObject({ pictures: PICTURES });
    const lost = await readLook(source, "Ada", undefined);
    expect(lost.paint()).toEqual({ outline: "Ada" });
  });
});
