/**
 * Why these tests matter: a take that is about to begin waits for the second
 * of the others that this says is heard. What the player shows and plays is
 * tested through the whole flow in `theater-director.test.ts`.
 */
import type { UnknownAction } from "@reduxjs/toolkit";
import { Group, Quaternion, Vector3, type InstancedMesh } from "three";
import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { describe, expect, it, vi } from "vitest";
import { FakeAudioContext } from "../test-support/theater-audio";
import {
  logged,
  openLast,
  record,
  theaterBed,
  trackOf,
  withTake,
} from "../test-support/theater-bed";
import {
  NEW_SCENE,
  theaterDocumentActions,
  type ActorBase,
  type NewTake,
  type Pin,
  type TheaterScene,
} from "../theater-document";
import { createActorPath } from "./actor-path";
import type { Character } from "./characters";
import type { StageFrame } from "./ar-stage";
import { SOUND_SETTINGS } from "./hearing";
import { pageActions, pageReducer } from "./page-slice";
import { createScenePlayer } from "./scene-player";
import { tiltOf } from "./pin-edit";
import { PLAIN } from "./stage-colours";
import { FakeWorker, voice } from "./voice/test-support/fake-voice-worker";
import { createVoiceWorkshop } from "./voice/voice-workshop";
import type { FigureGhost, TheaterFigure } from "./theater-figure";
import {
  theaterReducer,
  theaterStepped,
  type FlowEvent,
} from "./theater-session-slice";

vi.mock(import("./actor-path"), async (actual) => {
  const real = await actual();
  return { ...real, createActorPath: vi.fn(real.createActorPath) };
});

/** A player of the king's take, or of nobody's, that is ready to play. */
async function playerOf(
  isAlone: boolean,
  base?: ActorBase,
  movedFor = trackOf,
) {
  const page = theaterBed().page();
  const held = await openLast(page);
  const take = await record(held, 2, { startS: 0 }, movedFor);
  const actors = NEW_SCENE.actors.map((actor) =>
    base && actor.actorId === "king" ? { ...actor, base } : actor,
  );
  const scene = isAlone ? NEW_SCENE : withTake({ ...NEW_SCENE, actors }, take);
  const { sceneOpened } = theaterDocumentActions;
  let state = {
    theater: theaterReducer(undefined, sceneOpened(scene)),
    page: pageReducer(undefined, { type: "" }),
  };
  const context = new FakeAudioContext();
  /** Where each pale figure stands. */
  const stand = vi.fn<FigureGhost["stand"]>();
  const ghost = vi.fn(() => ({ object: new Group(), stand, dispose: vi.fn() }));
  const createFigure = vi.fn((_libraryId: string, _own?: Character) => ({
    object: new Group(),
    update,
    jump: vi.fn(),
    showPicture: vi.fn(),
    takeFront,
    ghost,
    dispose: vi.fn(),
  }));
  const update = vi.fn<TheaterFigure["update"]>();
  const takeFront = vi.fn<TheaterFigure["takeFront"]>();
  const readPicture = vi.fn((_figureId: string) =>
    Promise.resolve<Blob | null>(new Blob(["drawn"])),
  );
  const drawn = { idle: {} as HTMLCanvasElement };
  const readFigure = vi.fn(() => Promise.resolve(drawn));
  const worker = new FakeWorker();
  const onMaking = vi.fn<(actorIds: readonly string[]) => void>();
  const onVoiceFailed = vi.fn<(actorId: string) => void>();
  const onStatus = vi.fn();
  const player = createScenePlayer({
    context: context as unknown as AudioContext,
    setting: SOUND_SETTINGS.b,
    createFigure,
    pictures: { read: readPicture, decode: readFigure },
    colours: PLAIN,
    state: () => state,
    read: held.read,
    readMovement: held.readMovement,
    log: page.log,
    onStatus,
    openWorkshop: () => createVoiceWorkshop(() => worker),
    onMaking,
    onVoiceFailed,
  });
  player.sync();
  await player.ready();
  /** The king is put elsewhere, his takes also by `pins`. */
  const pinned = (base: ActorBase, pins: readonly Pin[] = []): void => {
    const { document } = state.theater;
    const { actors, takes } = document.scene;
    const next = {
      ...document.scene,
      actors: actors.map((actor) => ({ ...actor, base })),
      takes: takes.map((take) => ({ ...take, pins })),
    };
    const theater = {
      ...state.theater,
      document: { ...document, scene: next },
    };
    state = { ...state, theater };
  };
  const reduce = (...actions: UnknownAction[]): void => {
    const theater = actions.reduce(theaterReducer, state.theater);
    state = { ...state, theater };
  };
  const steps = (...events: FlowEvent[]): void =>
    reduce(...events.map(theaterStepped));
  return {
    context,
    player,
    update,
    createFigure,
    readPicture,
    readFigure,
    drawn,
    takeFront,
    pinned,
    steps,
    reduce,
    held,
    log: page.log,
    take,
    onStatus,
    stand,
    worker,
    onMaking,
    onVoiceFailed,
    /** Keeps a take that was recorded elsewhere. */
    keep(one: NewTake): void {
      const { takeId } = one;
      reduce(theaterDocumentActions.takeRecorded(one));
      steps({ type: "recover" }, { type: "keep" });
      steps({ type: "done", takeId }, { type: "next" });
    },
    page(...actions: UnknownAction[]): void {
      state = { ...state, page: actions.reduce(pageReducer, state.page) };
    },
  };
}

// Why this test matters: a voice that plays on through a rest that was made
// longer says everything after it too early.
it("says what comes after a longer rest that much later", async () => {
  const { player, context, take, reduce } = await playerOf(false);
  const pauses = [{ fromS: 0.5, toS: 1, lengthS: 3 }];
  const paused = { ...take, lengthS: 4.5, pauses };
  const scene = withTake(NEW_SCENE, paused);
  reduce(theaterDocumentActions.sceneOpened(scene));
  player.sync();
  await player.ready();
  player.play();
  await vi.waitFor(() => expect(context.started).toHaveLength(2));
  const [before, after] = context.started;
  expect(before).toMatchObject({ offset: 0, duration: 0.5 });
  expect(after).toMatchObject({ offset: 1, duration: 1 });
  expect(after!.when - before!.when).toBeCloseTo(3.5, 6);
  // Both are heard from the one place of their figure.
  expect(context.panners).toHaveLength(1);
});

// Why this test matters: before a take is read nobody knows where in it is
// spoken. One that passes for silent until then would be moved as a whole.
it("knows what is said in a take only when it is read", async () => {
  const { player, take, keep, held } = await playerOf(false);
  const [speech] = player.speeches()[take.takeId]!;
  expect(speech!.fromS).toBeGreaterThanOrEqual(0);
  expect(speech!.toS).toBeLessThanOrEqual(2);
  const next = await record(held, 2, { startS: 4 });
  keep(next);
  expect(player.speeches()).toMatchObject({ [next.takeId]: null });
  player.sync();
  await player.ready();
  expect(player.speeches()[next.takeId]).toHaveLength(1);
});

// Why this test matters: the one who cuts in is heard while the other still
// speaks, and an undone pull is heard as if it had never been.
it("plays a speech that was pulled into the end of another actor's", async () => {
  const { player, take, keep, held, reduce, steps, context } =
    await playerOf(false);
  steps({ type: "enter ar" }, { type: "place" });
  const jester = await record(held, 2, { actorId: "jester", startS: 3 });
  keep(jester);
  const played = async (): Promise<number[]> => {
    player.sync();
    await player.ready();
    player.seek(0);
    const { length } = context.started;
    player.play();
    await vi.waitFor(() =>
      expect(context.started.length).toBeGreaterThan(length + 1),
    );
    const [king, other] = context.started.slice(length);
    expect(king).toMatchObject({ offset: 0, duration: 2 });
    expect(other).toMatchObject({ duration: 2 });
    return [other!.when - king!.when, other!.offset];
  };
  const [before] = await played();
  expect(before).toBeCloseTo(3, 6);
  const speech = { takeId: jester.takeId, index: 0 };
  const blocks = player.speeches();
  expect(blocks[take.takeId]).toHaveLength(1);
  const { speechMoved } = theaterDocumentActions;
  reduce(speechMoved({ speech, byS: -1.5, blocks }));
  const [after, offset] = await played();
  expect(after).toBeCloseTo(1.5, 6);
  expect(offset).toBe(0);
  steps({ type: "undo" });
  expect((await played())[0]).toBeCloseTo(3, 6);
});

describe("playing from an exact second", () => {
  // Why this test matters: a speech behind the take that waits was moved. What
  // is played is the take instead, and the person hears nothing of the change.
  it("goes on to the end of the scene, also behind a take that waits", async () => {
    const { player, take, held, keep, reduce, context } = await playerOf(false);
    keep(await record(held, 2, { actorId: "jester", startS: 6 }));
    const waits = await record(held, 2, { actorId: "squirrel", startS: 1 });
    reduce(theaterDocumentActions.takeRecorded(waits));
    player.sync();
    await player.ready();
    player.playAt(7);
    await vi.waitFor(() => expect(player.isPlaying()).toBe(true));
    expect(player.headS()).toBe(7);
    const [voice] = context.started;
    expect(voice!.offset).toBeCloseTo(1, 6);
    expect(take.startS).toBe(0);
  });

  // Why this test matters: a head that was let go at the end of the lanes
  // would send the person back to the start of the play.
  it("stands still at the end of the scene, and does not begin again", async () => {
    const { player, take, context } = await playerOf(false);
    const endS = take.startS + take.lengthS;
    // Also at the very last second that still counts as before the end.
    for (const s of [endS, endS - 0.01]) {
      player.playAt(s);
      await new Promise((done) => setTimeout(done, 20));
      expect(player.headS()).toBeCloseTo(s, 6);
      expect(player.isPlaying()).toBe(false);
    }
    expect(context.started).toHaveLength(0);
  });

  // Why this test matters: a finger that comes while the takes are still read
  // would be told that nothing plays, and the scene stay silent after it.
  it("stands still for a finger, and says whether it was on", async () => {
    const { player, context } = await playerOf(false);
    expect(player.hold()).toBe(false);
    player.playAt(0.5);
    expect(player.hold()).toBe(true);
    await player.ready();
    await Promise.resolve();
    expect(context.started).toHaveLength(0);
    player.playAt(0.5);
    await vi.waitFor(() => expect(player.isPlaying()).toBe(true));
    expect(player.hold()).toBe(true);
    expect(player.isPlaying()).toBe(false);
    expect(player.headS()).toBe(0.5);
  });
});

const moved: ActorBase = {
  atS: 0,
  shift: [3, 0.45, 0],
  turn: 0,
  size: 2,
  nod: 0,
  roll: 0,
  lookAt: null,
  takeId: "another",
  around: [0, 0, 0],
};

// Why this test matters: some browsers give a delay that no loudspeaker has.
// The person would stand there at 0 for as long, and nothing would begin.
it.each([
  [0, 0.05],
  [0.2, 0.25],
  [0.9, 0.95],
  [0.96, 1.01],
  [5, 1.05],
])(
  "waits for a sound that comes %s s late, at most a second",
  async (outputLatency, waitS) => {
    const { context, player } = await playerOf(false);
    context.outputLatency = outputLatency;
    expect(player.runUp(5, 3)).toBeCloseTo(3 + waitS, 6);
  },
);

// Why this test matters: the first take has no three seconds before it. The
// person hears nothing until the scene begins, and never its end or a word
// too early.
it.each([
  [0, 3, 0],
  [1, 2, 0],
  [4, 0, 1],
])(
  "lets the king, who speaks from 0, play up to second %s after %s s of silence, from his second %s",
  async (headS, silentS, offset) => {
    const { context, player } = await playerOf(false);
    player.runUp(headS, 3);
    const [voice] = context.started;
    expect(voice).toMatchObject({ offset });
    expect(context.started).toHaveLength(1);
    expect(voice!.when - context.currentTime).toBeCloseTo(0.05 + silentS, 6);
    expect(player.heardS()).toBe(headS - 3);
    // The play head never stands before the scene.
    expect(player.headS()).toBe(Math.max(0, headS - 3));
    context.currentTime += 3.05;
    expect(player.heardS()).toBeCloseTo(headS, 6);
    player.seek(headS);
    expect(player.heardS()).toBeNull();
  },
);

it("waits for nobody where nobody plays along", async () => {
  const { context, player } = await playerOf(true);
  context.outputLatency = 0.2;
  player.seek(3);
  expect(player.runUp(3, 3)).toBeNull();
  expect(player.heardS()).toBeNull();
  expect(player.headS()).toBe(3);
});

it("lets a pinned king be seen and heard where he was put", async () => {
  // Why this test matters: a voice that stays where it was recorded comes
  // from an empty place beside the sofa.
  const frame = { dt: 0.1, pose: null } as StageFrame;
  const heard = async (base?: ActorBase) => {
    const { context, player, update } = await playerOf(false, base);
    player.runUp(1, 0);
    context.currentTime += 0.55;
    player.frame(frame, 0);
    const { positionX, positionY } = context.panners.at(-1)!;
    const [placed] = update.mock.lastCall!;
    return { placed, x: positionX.value, y: positionY.value };
  };
  const before = await heard();
  const base: ActorBase = {
    ...moved,
    around: before.placed.feet,
  };
  const after = await heard(base);
  expect(after.placed.feet[0]).toBeCloseTo(before.placed.feet[0] + 3, 6);
  expect(after.placed.size).toBeCloseTo(2, 9);
  expect(after.x - before.x).toBeCloseTo(3, 6);
  expect(after.y - before.y).toBeCloseTo(
    0.45 + before.placed.head.position[1],
    6,
  );
});

it("lets the voice go along with a king who is put elsewhere while he speaks", async () => {
  const frame = { dt: 0.1, pose: null } as StageFrame;
  const { context, player, pinned } = await playerOf(false);
  player.runUp(1, 0);
  context.currentTime += 0.55;
  player.frame(frame, 0);
  const { positionX } = context.panners.at(-1)!;
  const before = positionX.value;
  pinned({ ...moved, shift: [3, 0, 0] });
  player.frame(frame, 0);
  expect(positionX.value - before).toBeCloseTo(3, 6);
});

describe("a take that goes on from the king's", () => {
  // Why these tests matter: the person acts it anywhere in the room. Nobody
  // who watches may see that he was ever gone.
  const frame = { dt: 0.1, pose: null } as StageFrame;
  const FACING: Pose["rotation"] = [0, Math.SQRT1_2, 0, Math.SQRT1_2];
  /** The phone 9 m away, turned to its left. */
  const pose: Pose = { position: [9, 1.6, 9], rotation: FACING };
  const stand = { surfaceY: 0, startPoint: [9, 9] } as const;

  /** The king's take of 2 s is picked, and goes on from 1.5. */
  async function goingOn() {
    const all = await playerOf(false);
    const { player, steps, update, take } = all;
    steps(
      ...([{ type: "enter ar" }, { type: "place" }] as const),
      ...([{ type: "select", takeId: take.takeId }] as const),
      { type: "continue", headS: 1.5 },
    );
    /** What is seen of the king now. */
    const king = (now: Partial<StageFrame> = {}) => {
      update.mockClear();
      player.frame({ ...frame, ...now }, 0);
      expect(update).toHaveBeenCalledTimes(1);
      return update.mock.lastCall![0];
    };
    player.seek(1.5);
    const cut = king();
    return { ...all, king, cut };
  }

  it("shows him during the count where he will go on", async () => {
    const { king, cut, steps, player } = await goingOn();
    steps({ type: "mic opened" }, { type: "record", headS: 1.5 });
    player.runUp(1.5, 1);
    expect(king({ pose })).toEqual(cut);
    // Also while the phone does not know its place.
    expect(king()).toEqual(cut);
  });

  it("begins there, cuts the one before and is silent about its rest", async () => {
    const { king, cut, steps, player, held, context, take } = await goingOn();
    steps({ type: "mic opened" }, { type: "record", headS: 1.5 });
    const joint = player.jointAt(pose, stand)!;
    expect(joint.turn).toBeCloseTo(-Math.PI / 2, 9);
    expect(joint.around).toEqual([9, 9]);
    const next = await record(held, 2, {
      ...{ startS: 1.5, continuesId: take.takeId, joint },
      stand: { surfaceY: 0.45, startPoint: [9, 9] },
    });
    steps(
      { type: "countdown end", takeId: next.takeId, joint },
      { type: "stop", recordedS: 2 },
    );
    player.sync();
    player.seek(0);
    player.play();
    await vi.waitFor(() => expect(player.isPlaying()).toBe(true));
    expect(context.started.map((one) => one.duration)).toEqual([1.5, 2]);
    player.seek(1.5);
    const { feet, head } = king();
    feet.forEach((v, i) => expect(v).toBeCloseTo(cut.feet[i]!, 6));
    head.rotation.forEach((v, i) =>
      expect(v).toBeCloseTo(cut.head.rotation[i]!, 6),
    );
  });

  it("has no joint where the recording before cannot be seen", async () => {
    const { player, steps } = await goingOn();
    player.leave();
    expect(player.jointAt(pose, stand)).toBeNull();
    steps({ type: "mic opened" }, { type: "record", headS: 9 });
    player.sync();
    await player.ready();
    // The play head was moved out of the king's take: it is an ordinary one.
    expect(player.jointAt(pose, stand)).toBeNull();
  });
});

it("holds the recording that a take goes on from, also out of the scene", async () => {
  // Why this test matters: the pins of a replaced take still place the one
  // that goes on from it.
  const { player, held, reduce, take, onStatus } = await playerOf(true);
  const next = await record(held, 2, { startS: 1.5 });
  const { sceneOpened } = theaterDocumentActions;
  const older = withTake(NEW_SCENE, take, "deleted");
  const scene = withTake(older, { ...next, continuesId: take.takeId });
  reduce(sceneOpened(scene));
  player.sync();
  await player.ready();
  for (const { takeId } of [take, next]) {
    expect(onStatus).toHaveBeenCalledWith(takeId, "ready", 2);
  }
});

describe("a king who was put elsewhere", () => {
  const frame = { dt: 0.1, pose: null } as StageFrame;
  const base = {
    ...moved,
    shift: [3, 0, 0] as const,
    around: [0, 0, 0] as const,
  };
  const poseAt = (x: number): Pose => ({
    position: [x, 1.6, 0],
    rotation: [0, 0, 0, 1],
  });
  // Why this test matters: what the person sees during the count is what they
  // act towards. Acted at the new place it stays there, else it is moved.
  it.each([
    [0.5, 3.5],
    [2, 2],
  ])(
    "is shown during the count at %s where he will play, at %s",
    async (x, feetX) => {
      const { player, update, pinned, steps } = await playerOf(true, base);
      steps(
        ...([{ type: "enter ar" }, { type: "place" }] as const),
        ...([{ type: "choose", actorId: "king", headS: 0 }] as const),
        ...([{ type: "mic opened" }, { type: "record", headS: 0 }] as const),
      );
      pinned(base);
      player.frame({ ...frame, pose: poseAt(x) }, 0);
      expect(update.mock.lastCall![0].feet[0]).toBeCloseTo(feetX, 9);
    },
  );

  it.each([
    [0.5, 3.5],
    [2, 2],
  ])("plays a take that waits and began at %s from %s", async (x, feetX) => {
    const { player, update, reduce, held, pinned } = await playerOf(true);
    const stand = { surfaceY: 0, startPoint: [x, 0] } as const;
    const take = await record(held, 2, { startS: 0, stand });
    pinned(base);
    reduce(theaterDocumentActions.takeRecorded(take));
    player.sync();
    await player.ready();
    await vi.waitFor(() => {
      update.mockClear();
      player.frame(frame, 0);
      expect(update).toHaveBeenCalled();
    });
    expect(update.mock.lastCall![0].feet[0]).toBeCloseTo(feetX, 9);
  });
});

it("does not go on with old ways when the new ones cannot be made", async () => {
  // Why this test matters: a figure that stays where it was after its pin was
  // set looks like a pin that does nothing, and the log says nothing.
  const frame = { dt: 0.1, pose: null } as StageFrame;
  const { player, pinned } = await playerOf(false);
  player.frame(frame, 0);
  const flat = { ...moved, shift: [3, 0, 0] as const };
  const broken = {
    ...flat,
    get atS(): number {
      throw new Error("no way");
    },
  };
  pinned(flat, [broken]);
  expect(() => player.frame(frame, 0)).toThrow();
  expect(() => player.frame(frame, 0)).toThrow();
});

describe("the figure at hand", () => {
  // Why these tests matter: the way and the pale figures say what a pin does
  // to the seconds around it. Seen while the scene plays they are ghosts of
  // the scene, and a change that is only shown must not become one.
  const frame = { dt: 0.1, pose: null } as StageFrame;
  const { pinSet } = theaterDocumentActions;

  /** The king's take of 2 s, `x` metres along at second `x`, is open. */
  async function atHand() {
    const all = await playerOf(false);
    const { player, steps, page, stand } = all;
    steps({ type: "enter ar" }, { type: "place" });
    const drawn = (name: string) =>
      player.object.getObjectByName(name) as InstancedMesh;
    /** Made when it is needed first. */
    const hasRing = () =>
      player.object.getObjectByName("ring")?.visible === true;
    /** What is drawn in the next frame. */
    const seen = () => {
      stand.mockClear();
      player.frame(frame, 0);
      const isShown = drawn("way").parent!.visible;
      return {
        way: isShown ? drawn("way").count : 0,
        acted: isShown ? drawn("acted way").count : 0,
        ring: isShown && hasRing(),
        ghosts: stand.mock.calls.map(([placed]) => placed.feet[0]),
      };
    };
    player.seek(1);
    const pick = () => page(pageActions.figureSelected("king"));
    const pinAt = (atS: number, shiftX: number) => {
      const { takeId } = all.take;
      const pin = { ...PIN, atS, shift: [shiftX, 0, 0] as const };
      return pinSet({ takeId, pin, around: [0, 0, 0] });
    };
    return { ...all, seen, pick, pinAt };
  }
  const PIN: Omit<Pin, "atS"> = {
    ...{ shift: [0, 0, 0], turn: 0, size: 1 },
    ...{ nod: 0, roll: 0, lookAt: null },
  };
  const NOTHING = { way: 0, acted: 0, ring: false, ghosts: [] };

  it("has its way and the front while it stands, and nobody else has", async () => {
    const { seen, pick, player, takeFront } = await atHand();
    expect(seen()).toEqual(NOTHING);
    pick();
    const { way, ...rest } = seen();
    // Two metres, as they were acted.
    expect(way).toBeGreaterThan(20);
    // The controls of the hand lie where its ring would.
    expect(rest).toEqual({ acted: 0, ring: false, ghosts: [] });
    expect(takeFront).toHaveBeenLastCalledWith(true);
    player.play();
    await vi.waitFor(() => expect(player.isPlaying()).toBe(true));
    expect(seen()).toEqual(NOTHING);
    expect(takeFront).toHaveBeenLastCalledWith(false);
    player.pause();
    expect(seen()).toMatchObject({ way, ring: false });
  });

  it("has a ring while something is asked about it", async () => {
    const { seen, pick, page } = await atHand();
    pick();
    for (const what of ["tilt", "look"] as const) {
      page(pageActions.pinAsked(what));
      expect(seen(), what).toMatchObject({ ring: true });
    }
    page(pageActions.pinAsked(null));
    expect(seen()).toMatchObject({ ring: false });
  });

  // Why this test matters: the figure goes on standing where the take before
  // left it, so it can be taken there. An error in one frame comes again in
  // every following one, and the page draws nothing any more.
  it("has no way where the phone never knew the place of the take", async () => {
    const { seen, pick, player, held, keep, onStatus } = await atHand();
    const nowhere = () => ({ times: [], poses: [] });
    const lost = await record(held, 2, { startS: 3 }, nowhere);
    keep(lost);
    player.sync();
    await vi.waitFor(() =>
      expect(onStatus).toHaveBeenLastCalledWith(lost.takeId, "ready", 2),
    );
    player.seek(4);
    pick();
    expect(seen()).toMatchObject({ way: 0, acted: 0 });
    player.seek(1);
    expect(seen().way).toBeGreaterThan(20);
  });

  it("stands pale at its other pins, and its acted way is seen too", async () => {
    const { seen, pick, pinAt, reduce, player, update } = await atHand();
    reduce(pinAt(0.5, 0), pinAt(1, 0), pinAt(1.5, 3));
    pick();
    const { ghosts, acted } = seen();
    expect(acted).toBeGreaterThan(20);
    // The one at the play head is the figure itself.
    expect(ghosts).toHaveLength(2);
    for (const sceneS of [0.5, 1.5]) {
      player.seek(sceneS);
      player.frame(frame, 0);
      const [placed] = update.mock.lastCall!;
      expect(ghosts).toContainEqual(placed.feet[0]);
    }
  });

  it("has the way of the take that is on, not of one before", async () => {
    const { seen, pick, player, reduce, steps, held, take } = await atHand();
    const next = await record(held, 6, { startS: 4 });
    const scene = withTake(withTake(NEW_SCENE, take), next);
    steps({ type: "ar ended", recordedS: 0 });
    reduce(theaterDocumentActions.sceneOpened(scene));
    steps({ type: "enter ar" }, { type: "place" });
    player.sync();
    await player.ready();
    pick();
    const { way } = seen();
    player.seek(5);
    expect(seen().way).toBeGreaterThan(2.5 * way);
  });

  // Why: a head that leans away from the knob cannot be aimed, and which way
  // is right depends on the side the figure is seen from.
  it.each([
    [true, -1],
    [false, 1],
  ])(
    "leans its head to where the knob goes, its face seen: %s",
    async (isFacing, toRight) => {
      const { player, update, reduce, take } = await atHand();
      const { nod, roll } = tiltOf({ x: 0.8, y: 0.5 }, isFacing);
      const pin = { ...PIN, atS: 1, nod, roll };
      const { takeId } = take;
      reduce(pinSet({ takeId, pin, around: [0, 0, 0] }));
      player.frame(frame, 0);
      const { rotation } = update.mock.lastCall![0].head;
      const top = new Vector3(0, 1, 0).applyQuaternion(
        new Quaternion(...rotation),
      );
      // He looks along -z. Whoever sees his face looks along +z, and has the
      // lower x on the right.
      expect(top.x * toRight).toBeGreaterThan(0.3);
      expect(top.z).toBeLessThan(-0.2);
    },
  );

  it("is shown as a change would put it, until that is made or not", async () => {
    const { pick, pinAt, player, update, seen } = await atHand();
    pick();
    const x = () => {
      seen();
      return update.mock.lastCall![0].feet[0];
    };
    const before = x();
    player.preview(pinAt(1, 2));
    expect(x()).toBeCloseTo(before + 2, 6);
    player.preview(pinAt(1, -1));
    expect(x()).toBeCloseTo(before - 1, 6);
    player.preview(null);
    expect(x()).toBe(before);
  });

  // Why: finding the way through a take of minutes costs a good part of a
  // frame, and a finger that drags one figure moves nobody else.
  it("only its own way is made anew while it is dragged", async () => {
    const { pick, pinAt, player, seen } = await atHand();
    pick();
    seen();
    const made = vi.mocked(createActorPath);
    for (const x of [1, 2]) {
      made.mockClear();
      player.preview(pinAt(1, x));
      seen();
      expect(made).toHaveBeenCalledTimes(1);
      // The first pin of an actor is his base.
      expect(made.mock.lastCall![2]).toMatchObject({ atS: 1 });
    }
  });
});

describe("a changed voice", () => {
  /** The king's take of two seconds, with frames as the test lets them come. */
  async function played() {
    const bed = await playerOf(false);
    const { player, context, reduce, steps } = bed;
    steps({ type: "enter ar" }, { type: "place" });
    const frame = (seconds = 0): void => {
      context.currentTime += seconds;
      player.frame({ timeMs: 0, dt: 0.1, pose: null, aimed: null }, 0);
    };
    const settle = async (): Promise<void> => {
      for (let i = 0; i < 20; i++) await Promise.resolve();
      frame();
    };
    const { settingsSet } = theaterDocumentActions;
    return {
      ...bed,
      frame,
      settle,
      /** The king gets this voice; `0` is his own. */
      give(pitch: number): void {
        const settings = pitch === 0 ? null : { ...voice(pitch) };
        reduce(settingsSet({ actorId: "king", of: "voice", settings }));
        frame();
      },
      async play(): Promise<void> {
        player.play();
        await settle();
      },
      sounding: () =>
        context.started.filter((one) => one.stoppedAt === null).at(-1)!,
    };
  }

  it("is not asked for while nobody has one: the scene plays as recorded", async () => {
    const { play, sounding, worker, context } = await played();
    await play();
    expect(context.started).toHaveLength(1);
    expect(worker.jobs).toHaveLength(0);
    expect(sounding()).toMatchObject({ offset: 0, duration: 2 });
  });

  it("takes over while the scene plays, and comes back with an undo", async () => {
    const { play, sounding, worker, give, frame, settle, onMaking, steps } =
      await played();
    await play();
    const own = sounding().buffer;
    frame(0.5);
    give(5);
    expect(onMaking).toHaveBeenLastCalledWith(["king"]);
    // The old one is heard until the new one is there.
    expect(sounding().buffer).toBe(own);
    worker.answer();
    await settle();
    expect(onMaking).toHaveBeenLastCalledWith([]);
    expect(sounding().buffer).not.toBe(own);
    expect(sounding().offset).toBeGreaterThan(0.4);
    steps({ type: "undo" });
    frame();
    expect(sounding().buffer).toBe(own);
  });

  it("is that of a take that comes later, too", async () => {
    const { give, worker, held, keep, player, settle, onStatus } =
      await played();
    give(5);
    worker.answer();
    await settle();
    const later = await record(held, 2, { startS: 3 });
    keep(later);
    player.sync();
    await vi.waitFor(() =>
      expect(onStatus).toHaveBeenLastCalledWith(later.takeId, "ready", 2),
    );
    await settle();
    expect(worker.jobs).toHaveLength(2);
    expect(worker.open).toHaveLength(1);
  });

  it("is told when it cannot be made, and the old one stays", async () => {
    const { play, give, worker, settle, onVoiceFailed, sounding } =
      await played();
    await play();
    const own = sounding().buffer;
    give(5);
    worker.die();
    worker.die();
    await settle();
    expect(onVoiceFailed).toHaveBeenCalledExactlyOnceWith(
      "king",
      voice(5),
      expect.any(Error),
    );
    expect(sounding().buffer).toBe(own);
  });

  it("is made in the order in which it is heard, that of the open sheet first", async () => {
    // Why this test matters: a voice takes seconds on a phone. Made in the
    // order of the scene, the next line is spoken before its voice is there.
    const { held, keep, player, page, steps, reduce, worker, settle } =
      await played();
    keep(await record(held, 2, { startS: 3, actorId: "jester" }));
    keep(await record(held, 2, { startS: 6, actorId: "squirrel" }));
    player.sync();
    await player.ready();
    steps({ type: "open" });
    player.seek(4);
    const pitches = { king: 1, jester: 2, squirrel: 3 };
    const orderAt = async (seconds: number): Promise<unknown[]> => {
      player.seek(seconds);
      const { length } = worker.jobs;
      for (const [actorId, pitch] of Object.entries(pitches)) {
        const settings = { ...voice(pitch), rough: seconds / 100 };
        const of = "voice" as const;
        reduce(theaterDocumentActions.settingsSet({ actorId, of, settings }));
      }
      await settle();
      while (worker.open.length > 0) {
        worker.answer();
        await settle();
      }
      return worker.jobs.slice(length).map((job) => job.settings?.pitch);
    };
    // The jester speaks, then the squirrel; the king is over.
    expect(await orderAt(4)).toEqual([2, 3, 1]);
    expect(await orderAt(6)).toEqual([3, 1, 2]);
    page(pageActions.figureSelected("jester"), pageActions.sheetOpened(true));
    expect(await orderAt(7)).toEqual([2, 3, 1]);
  });

  it("is made anew in the next AR, whose sound begins from nothing", async () => {
    const { give, worker, settle, player } = await played();
    give(5);
    worker.answer();
    await settle();
    player.leave();
    expect(worker.terminated).toBe(true);
    player.sync();
    await player.ready();
    await settle();
    expect(worker.jobs).toHaveLength(2);
  });

  it("is silent while a finger asks for the own one", async () => {
    const { play, give, worker, settle, sounding, page, frame } =
      await played();
    const { figureSelected, sheetOpened, ownVoiceHeard } = pageActions;
    page(figureSelected("king"), sheetOpened(true));
    await play();
    const own = sounding().buffer;
    give(5);
    worker.answer();
    await settle();
    const other = sounding().buffer;
    expect(other).not.toBe(own);
    page(ownVoiceHeard(true));
    frame();
    expect(sounding().buffer).toBe(own);
    page(ownVoiceHeard(false));
    frame();
    expect(sounding().buffer).toBe(other);
  });
});

describe("the way in which voices are changed", () => {
  it("makes them anew, and going back takes no time", async () => {
    // Why this test matters: two ways are compared by ear, in one sentence.
    // One that has to be made again each time cannot be compared.
    const { player, context, reduce, steps, page, worker } =
      await playerOf(false);
    steps({ type: "enter ar" }, { type: "place" });
    const settle = async (): Promise<void> => {
      for (let i = 0; i < 20; i++) await Promise.resolve();
      player.frame({ timeMs: 0, dt: 0.1, pose: null, aimed: null }, 0);
    };
    const settings = { ...voice(5) };
    const { settingsSet } = theaterDocumentActions;
    reduce(settingsSet({ actorId: "king", of: "voice", settings }));
    const buffer = () =>
      context.started.filter((one) => one.stoppedAt === null).at(-1)!.buffer;
    player.play();
    await settle();
    worker.answer();
    await settle();
    const b = buffer();
    page(pageActions.wayChosen("A"));
    await settle();
    // Until it is made the one before is heard.
    expect(buffer()).toBe(b);
    expect(worker.jobs.map((job) => job.settings?.way ?? "B")).toEqual([
      "B",
      "A",
    ]);
    worker.answer();
    await settle();
    const a = buffer();
    expect(a).not.toBe(b);
    page(pageActions.wayChosen("B"));
    await settle();
    expect(buffer()).toBe(b);
    page(pageActions.wayChosen("A"));
    await settle();
    expect(buffer()).toBe(a);
    expect(worker.jobs).toHaveLength(2);
  });
});

/** Held 20 degrees down, by a hand that shakes. */
const shaken = (seconds: number) => {
  const times = Array.from({ length: 60 * seconds + 1 }, (_, i) => i / 60);
  const tilt = new Quaternion()
    .setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 9)
    .toArray();
  return {
    times,
    poses: times.map((t): Pose => {
      const z = 0.02 * Math.sin(2 * Math.PI * 9 * t);
      return { position: [t, 1.5, z], rotation: tilt };
    }),
  };
};

describe("a movement that is corrected", () => {
  // Why these tests matter: nobody asks for it, so what it does has to be
  // right, and has to be gone when it is switched off.
  const frame = { dt: 0.1, pose: null } as StageFrame;
  const moving = (upright: boolean, smooth: number) =>
    theaterDocumentActions.settingsSet({
      ...{ actorId: "king", of: "movement", settings: { upright, smooth } },
    });
  async function shakenKing() {
    const all = await playerOf(false, undefined, shaken);
    const { player, steps, update } = all;
    steps({ type: "enter ar" }, { type: "place" });
    const king = (atS: number) => {
      player.seek(atS);
      player.frame(frame, 0);
      const { head, feet } = update.mock.lastCall![0];
      return { nod: head.rotation[0], feet };
    };
    return { ...all, king };
  }

  it("is upright unless that is switched off, and as acted then", async () => {
    const { king, reduce } = await shakenKing();
    expect(king(1).nod).toBeCloseTo(0, 6);
    const { feet } = king(1);
    reduce(moving(false, 0));
    expect(king(1).nod).toBeCloseTo(-Math.sin(Math.PI / 18), 6);
    expect(king(1).feet).toEqual(feet);
    reduce(moving(false, 1));
    const swayM = () => {
      const way = [0, 0.03, 0.06, 0.09].map((t) => king(1 + t).feet[2]);
      return Math.max(...way) - Math.min(...way);
    };
    const smoothM = swayM();
    reduce(moving(false, 0));
    expect(swayM()).toBeGreaterThan(0.03);
    expect(smoothM).toBeLessThan(0.003);
  });

  it("does not change where the next take is joined to it", async () => {
    // Why this test matters: the joint is written once. The smoothness may be
    // another one tomorrow.
    const jointWith = async (smooth: number) => {
      const { player, steps, reduce, take } = await shakenKing();
      reduce(moving(true, smooth));
      steps(
        { type: "select", takeId: take.takeId },
        { type: "continue", headS: 1.03 },
      );
      const pose: Pose = { position: [4, 1.6, 4], rotation: [0, 0, 0, 1] };
      return player.jointAt(pose, { surfaceY: 0, startPoint: [4, 4] });
    };
    const joint = await jointWith(0);
    expect(joint).not.toBeNull();
    expect(await jointWith(1)).toEqual(joint);
  });
});

// Why these tests matter: a play can be given another figure long after it was
// acted. The takes have to stay where they stood, and play on when the picture
// is lost: they are what cannot be made again.
describe("a play with a figure of its own", () => {
  const ADA = { figureId: "ada", heightM: 1, crownTop: 0.2, neck: 0.4 };
  const { actorRecast, figureChanged } = theaterDocumentActions;
  const VIEWER: Pose = { position: [0, 1.5, 3], rotation: [0, 0, 0, 1] };

  /** The king's take, played by another figure in AR. */
  async function recast() {
    const bed = await playerOf(false);
    bed.reduce(actorRecast({ actorId: "king", figure: ADA }));
    bed.steps({ type: "enter ar" }, { type: "place" });
    bed.player.enter();
    await vi.waitFor(() => expect(lookOf(bed)).toBeDefined());
    return bed;
  }
  type Bed = Awaited<ReturnType<typeof recast>>;
  /** What the figure of the king was made of last. */
  const lookOf = ({ createFigure }: Pick<Bed, "createFigure">) =>
    createFigure.mock.calls.filter(([id]) => id === "own:ada").at(-1)?.[1];
  const look = ({ player, update }: Bed) => {
    update.mockClear();
    player.frame({ timeMs: 0, dt: 0.1, pose: VIEWER, aimed: null }, 0);
    return update.mock.lastCall!;
  };

  it("draws it at its height, in the place where the take was acted", async () => {
    const before = await playerOf(false);
    before.steps({ type: "enter ar" }, { type: "place" });
    before.player.seek(1);
    const [king] = look(before);
    const bed = await recast();
    bed.player.seek(1);
    const [placed] = look(bed);
    expect(placed.feet).toEqual(king.feet);
    expect(placed.head.rotation).toEqual(king.head.rotation);
    expect(lookOf(bed)!.size.sizeM).toBeCloseTo(1.25, 9);
    expect(placed.head.position[1]).toBeCloseTo(1.25 * 0.7, 6);
    expect(lookOf(bed)!.paint().pictures).toBe(bed.drawn);
  });

  it("is made taller without reading the take again", async () => {
    const bed = await recast();
    const decode = vi.spyOn(bed.context, "decodeAudioData");
    const { player, reduce } = bed;
    player.sync();
    reduce(figureChanged({ actorId: "king", change: { heightM: 2 } }));
    player.sync();
    await player.ready();
    const [placed] = look(bed);
    expect(placed.head.position[1]).toBeCloseTo(2.5 * 0.7, 6);
    expect(lookOf(bed)!.size.sizeM).toBeCloseTo(2.5, 9);
    expect(decode).not.toHaveBeenCalled();
    expect(bed.readPicture).toHaveBeenCalledOnce();
  });

  it("plays on as an outline when the picture is lost", async () => {
    const bed = await playerOf(false);
    bed.readPicture.mockResolvedValue(null);
    bed.reduce(actorRecast({ actorId: "king", figure: ADA }));
    bed.steps({ type: "enter ar" }, { type: "place" });
    bed.player.enter();
    await vi.waitFor(() => expect(lookOf(bed)).toBeDefined());
    expect(lookOf(bed)!.size.sizeM).toBeCloseTo(1.25, 9);
    bed.player.play();
    await vi.waitFor(() => expect(bed.player.isPlaying()).toBe(true));
    expect(bed.context.started).toHaveLength(1);
    // It has no mouth to open: its head moves as loud as the voice is.
    expect(look(bed)[4]).toBeDefined();
    bed.player.pause();
    expect(look(bed)[4]).toBeUndefined();
  });

  it("speaks and stands before its picture is read", async () => {
    const bed = await playerOf(false);
    let give = (_: Blob): void => undefined;
    bed.readPicture.mockReturnValue(new Promise((done) => (give = done)));
    bed.reduce(actorRecast({ actorId: "king", figure: ADA }));
    bed.steps({ type: "enter ar" }, { type: "place" });
    bed.player.enter();
    bed.player.play();
    await vi.waitFor(() => expect(bed.context.started).toHaveLength(1));
    bed.player.frame({ timeMs: 0, dt: 0.1, pose: VIEWER, aimed: null }, 0);
    expect(bed.player.shown()).toMatchObject([{ own: "reading" }]);
    expect(lookOf(bed)).toBeUndefined();
    give(new Blob(["drawn"]));
    // Made before the next frame needs it.
    await vi.waitFor(() => expect(lookOf(bed)).toBeDefined());
  });

  // Why this test matters: AR is left and entered many times in an evening,
  // and each time with another scene, whose figures have other pictures.
  it("lets go of its pictures when AR is left", async () => {
    const bed = await recast();
    const made = bed.createFigure.mock.results.map(
      ({ value }) => value as Pick<TheaterFigure, "dispose">,
    );
    expect(made.length).toBeGreaterThan(1);
    bed.player.leave();
    for (const figure of made) expect(figure.dispose).toHaveBeenCalledOnce();
    bed.player.enter();
    await vi.waitFor(() => expect(bed.readPicture).toHaveBeenCalledTimes(2));
  });

  // Why this test matters: a figure takes several frames to be made. In a
  // recording they would be missing in the movement for good.
  it("is not made during a recording, but right after it", async () => {
    const bed = await playerOf(false);
    let give = (_: Blob): void => undefined;
    bed.readPicture.mockReturnValue(new Promise((done) => (give = done)));
    bed.reduce(actorRecast({ actorId: "king", figure: ADA }));
    bed.steps({ type: "mic opened" }, { type: "enter ar" }, { type: "place" });
    bed.player.enter();
    bed.steps(
      { type: "choose", actorId: "jester", headS: 0 },
      { type: "record", headS: 0 },
      { type: "countdown end", takeId: "b" },
    );
    const made = bed.createFigure.mock.calls.length;
    give(new Blob(["drawn"]));
    await new Promise((done) => setTimeout(done));
    look(bed);
    bed.player.sync();
    expect(bed.createFigure).toHaveBeenCalledTimes(made);
    bed.steps({ type: "stop", recordedS: 2 });
    bed.player.sync();
    expect(lookOf(bed)).toBeDefined();
  });

  // Why this test matters: a throw here would come again with every frame, and
  // nothing would be seen of the others either.
  it("is an outline when no figure can be made of its picture", async () => {
    const bed = await playerOf(false);
    const make = bed.createFigure.getMockImplementation()!;
    bed.createFigure.mockImplementation((id, own) => {
      if (own?.instead) throw new Error("no memory");
      return make(id, own);
    });
    bed.reduce(actorRecast({ actorId: "king", figure: ADA }));
    bed.steps({ type: "enter ar" }, { type: "place" });
    bed.player.enter();
    await vi.waitFor(() => expect(lookOf(bed)).toBeDefined());
    expect(lookOf(bed)!.instead).toBeUndefined();
    const [placed] = look(bed);
    expect(placed.head.position[1]).toBeCloseTo(1.25 * 0.7, 6);
    const errors = logged(bed, "error");
    expect(errors).toMatchObject([{ where: "figure own:ada" }]);
  });
});

describe("the scene while a place for it is looked for", () => {
  // Why these tests matter: the person turns and places the whole play by
  // these figures. One that stands elsewhere than it will play, or that is
  // left out, is found on the sofa after the tap.
  const { settingsSet, sceneOpened } = theaterDocumentActions;
  const VIEWER: Pose = { position: [0, 1.5, 3], rotation: [0, 0, 0, 1] };
  const PIN: Omit<Pin, "atS"> = {
    ...{ shift: [0, 0, 0], turn: 0, size: 1 },
    ...{ nod: 0, roll: 0, lookAt: null },
  };

  /** The king from 0 on, who was put 3 m to the side and made larger, the
   *  jester from 4 on and somebody nobody knows from 6 on; all of them are
   *  opened anew, and AR begins. */
  async function placing(kingMoves?: typeof shaken) {
    const bed = await playerOf(true);
    const { held, player, reduce, steps } = bed;
    const taken = [
      await record(held, 2, { startS: 0 }, kingMoves),
      await record(held, 2, {
        ...{ startS: 4, actorId: "jester" },
        stand: { surfaceY: 0.4, startPoint: [1, -4] },
      }),
      await record(held, 2, { startS: 6, actorId: "stranger" }),
    ];
    const strangers = [
      { actorId: "stranger", libraryId: "another:page", name: "Stranger" },
    ];
    const pin = { ...PIN, atS: 0, turn: 0.5, size: 1.5 };
    const actors = [...NEW_SCENE.actors, ...strangers].map((actor) =>
      actor.actorId === "king" ? { ...actor, base: moved } : actor,
    );
    const pins = [[pin], [], []];
    const scene = taken.reduce<TheaterScene>(
      (all, take, i) => withTake(all, { ...take, pins: pins[i]! }),
      { ...NEW_SCENE, actors },
    );
    reduce(sceneOpened(scene));
    return { ...bed, scene, taken, steps, player };
  }
  type Bed = Awaited<ReturnType<typeof placing>>;
  const enter = async ({ steps, player }: Bed): Promise<void> => {
    steps({ type: "enter ar" });
    player.sync();
    await vi.waitFor(() => expect(player.castMiddle()).not.toBe("reading"));
  };
  const frame = ({ player }: Bed, aimed: Pose | null = VIEWER): void =>
    player.frame({ timeMs: 0, dt: 0.1, pose: null, aimed }, 0);
  /** Everybody who is seen pale in the next frame. */
  const ghostsOf = (bed: Bed) => {
    bed.stand.mockClear();
    frame(bed);
    return bed.stand.mock.calls.map(([placed]) => placed);
  };

  it("stands around the ring as each figure is first seen in it", async () => {
    const bed = await placing();
    await enter(bed);
    const ghosts = ghostsOf(bed);
    expect(ghosts).toHaveLength(3);
    const [x, z] = bed.player.castMiddle() as readonly [number, number];
    const mean = (axis: 0 | 2) =>
      ghosts.reduce((sum, { feet }) => sum + feet[axis], 0) / 3;
    expect([x, z]).toEqual([
      expect.closeTo(mean(0), 9),
      expect.closeTo(mean(2), 9),
    ]);
    // Placed and played, each is there in the same place, to the last bit.
    const { player, steps, update } = bed;
    steps({ type: "place" });
    player.sync();
    await player.ready();
    for (const [i, second] of [0, 4, 6].entries()) {
      player.seek(second);
      update.mockClear();
      player.frame({ timeMs: 0, dt: 0.1, pose: VIEWER, aimed: null }, 0);
      const placed = update.mock.calls[i]![0];
      expect(placed).toEqual(ghosts[i]);
    }
  });

  it("reads and decodes no voice for it, and plays none", async () => {
    const bed = await placing();
    const decode = vi.spyOn(bed.context, "decodeAudioData");
    await enter(bed);
    frame(bed);
    expect(decode).not.toHaveBeenCalled();
    expect(bed.context.started).toEqual([]);
    expect(bed.worker.jobs).toEqual([]);
  });

  it("is seen only where it would lie, and only as ghosts", async () => {
    const bed = await placing();
    await enter(bed);
    const { player, update, stand } = bed;
    update.mockClear();
    frame(bed, null);
    expect(stand).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    const edge = () => player.object.getObjectByName("stage edge")!.visible;
    expect(ghostsOf(bed)).toHaveLength(3);
    // The old edge is not where the ring is.
    expect(edge()).toBe(false);
    bed.steps({ type: "place" });
    player.frame({ timeMs: 0, dt: 0.1, pose: VIEWER, aimed: null }, 0);
    expect(edge()).toBe(true);
    expect(stand).toHaveBeenCalledTimes(3);
  });

  it("draws somebody unknown in the look that plays it later", async () => {
    const bed = await placing();
    await enter(bed);
    ghostsOf(bed);
    const [look] = bed.createFigure.mock.calls
      .filter(([libraryId]) => libraryId === "another:page")
      .map(([, own]) => own);
    // Not as the king, whose part it is not.
    expect(look!.paint).toBeTypeOf("function");
    expect(bed.readPicture).not.toHaveBeenCalled();
  });

  it("leaves out a take that waits, and one that is corrected stands so", async () => {
    // Why: nobody has decided about the first. The second would turn its
    // head as soon as it is placed.
    const bed = await placing(shaken);
    const movement = { upright: false, smooth: 0 };
    const of = "movement" as const;
    bed.steps({ type: "enter ar" }, { type: "place" });
    bed.reduce(settingsSet({ actorId: "king", of, settings: movement }));
    bed.steps({ type: "ar ended", recordedS: 0 });
    const waits = await record(bed.held, 2, { startS: 9, actorId: "squirrel" });
    bed.reduce(theaterDocumentActions.takeRecorded(waits));
    await enter(bed);
    const ghosts = ghostsOf(bed);
    expect(ghosts).toHaveLength(3);
    const upright = await placing(shaken);
    await enter(upright);
    const nodOf = ([king]: typeof ghosts) => Math.abs(king!.head.rotation[0]);
    expect(nodOf(ghostsOf(upright))).toBeCloseTo(0, 6);
    expect(nodOf(ghosts)).toBeGreaterThan(0.1);
  });

  it("has no middle without a take, nor where all files are gone", async () => {
    const empty = await playerOf(true);
    empty.steps({ type: "enter ar" });
    empty.player.sync();
    expect(empty.player.castMiddle()).toBe("nobody");
    const bed = await placing();
    const { reduce, taken } = bed;
    const names = taken.map((take, i) => ({ ...take, takeId: `gone-${i}` }));
    const scene = names.reduce<TheaterScene>(
      (all, t) => withTake(all, t),
      NEW_SCENE,
    );
    reduce(sceneOpened(scene));
    await enter(bed);
    expect(bed.player.castMiddle()).toBe("nobody");
    expect(ghostsOf(bed)).toEqual([]);
  });

  it("leaves out only the one whose files are gone", async () => {
    const bed = await placing();
    const gone = { ...bed.taken[1]!, takeId: "gone", startS: 30 };
    bed.reduce(
      sceneOpened(withTake(bed.scene, { ...gone, actorId: "squirrel" })),
    );
    await enter(bed);
    expect(ghostsOf(bed)).toHaveLength(3);
  });

  it("shows the figures at once when the place is found, before their voices", async () => {
    // Why: a phone may need seconds for the voices. The stage would be empty
    // right after the tap, as if it had gone wrong.
    const bed = await placing();
    await enter(bed);
    bed.steps({ type: "place" });
    bed.player.sync();
    bed.update.mockClear();
    bed.player.frame({ timeMs: 0, dt: 0.1, pose: VIEWER, aimed: null }, 0);
    expect(bed.update).toHaveBeenCalledTimes(1);
  });
});

/** The king from 0 to 2 and from 10 to 12, the jester from 1 to 3 and from 5
 *  to 13, while frames come as the test lets them. */
async function company() {
  const bed = await playerOf(false);
  const { held, keep, player, page, steps, context } = bed;
  steps({ type: "enter ar" }, { type: "place" });
  keep(await record(held, 2, { startS: 10 }));
  keep(await record(held, 2, { startS: 1, actorId: "jester" }));
  keep(await record(held, 8, { startS: 5, actorId: "jester" }));
  player.sync();
  await player.ready();
  const frame = async (seconds = 0): Promise<void> => {
    for (let j = 0; j < 10; j++) await Promise.resolve();
    context.currentTime += seconds;
    player.frame({ timeMs: 0, dt: 0.1, pose: null, aimed: null }, 0);
  };
  const sources = () => context.started.filter((s) => s.stoppedAt === null);
  return {
    ...bed,
    frame,
    openSheet: () =>
      page(pageActions.figureSelected("king"), pageActions.sheetOpened(true)),
    async play(): Promise<void> {
      player.play();
      await frame();
    },
    /** What plays now: from which second of its take, and whether it is
     *  heard. */
    playing: () => sources().map((s) => [s.offset, s.level() > 0]),
  };
}

describe("a muted character", () => {
  it("is seen moving and not heard, and is let in where it is by then", async () => {
    const { play, page, playing, frame, update } = await company();
    page(pageActions.muteToggled("king"));
    await play();
    // The king is drawn first in every frame.
    const kingAfter = async (seconds: number) => {
      update.mockClear();
      await frame(seconds);
      return update.mock.calls[0]![0];
    };
    const before = await kingAfter(0);
    expect(await kingAfter(1.5)).not.toEqual(before);
    // The king twice, then the jester.
    expect(playing()).toEqual([
      [0, false],
      [0, false],
      [0, true],
      [0, true],
    ]);
    page(pageActions.muteToggled("king"));
    await frame();
    expect(playing().map(([, isHeard]) => isHeard)).toEqual(
      Array(4).fill(true),
    );
  });

  it("is silent also while another take is recorded", async () => {
    const { page, player, playing } = await company();
    page(pageActions.muteToggled("jester"));
    player.runUp(1, 0);
    expect(playing()).toEqual([
      [1, true],
      [0, true],
      [0, false],
      [0, false],
    ]);
  });

  it("is heard in a take that waits for its decision", async () => {
    // Why: whoever forgot the mute would take it for a microphone that failed.
    const { page, player, held, reduce, play, playing } = await company();
    page(pageActions.muteToggled("squirrel"));
    const take = await record(held, 2, { startS: 20, actorId: "squirrel" });
    reduce(theaterDocumentActions.takeRecorded(take));
    player.sync();
    await player.ready();
    player.seek(20);
    await play();
    expect(playing()).toEqual([[0, true]]);
  });
});

describe("the open sheet of a character", () => {
  it("lets only that one be heard, and whoever is let in", async () => {
    const { openSheet, play, playing, page, frame } = await company();
    openSheet();
    await play();
    expect(playing()).toEqual([
      [0, true],
      [0, false],
    ]);
    page(pageActions.letInToggled("jester"));
    await frame();
    expect(playing()).toEqual([
      [0, true],
      [0, true],
    ]);
  });

  // Why these tests matter: the person jumps to a word again and again and
  // changes the voice there. A sound that has to be started each time takes
  // the finger away from the slider.
  it("plays on from wherever the play head is put", async () => {
    const { openSheet, play, playing, player, frame } = await company();
    openSheet();
    await play();
    for (const [toS, offset] of [
      [11, 1],
      [0.5, 0.5],
      [10.25, 0.25],
    ] as const) {
      player.seek(toS);
      expect(player.isPlaying()).toBe(true);
      expect(player.headS()).toBe(toS);
      expect(playing().find(([, isHeard]) => isHeard)).toEqual([offset, true]);
      await frame(0.3);
      expect(player.headS()).toBeCloseTo(toS + 0.25, 6);
    }
  });

  it("plays from a place where it is silent, too, up to its next word", async () => {
    const { openSheet, play, player, frame } = await company();
    openSheet();
    await play();
    player.seek(8);
    await frame(1.05);
    expect(player.headS()).toBeCloseTo(9, 6);
    // Behind its last word the scene plays to its end, and then it begins
    // again with the first.
    player.seek(12.5);
    await frame(0.3);
    expect(player.headS()).toBeCloseTo(12.75, 6);
    await frame(1);
    await frame();
    expect(player.headS()).toBe(0);
    expect(player.isPlaying()).toBe(true);
  });

  it("begins with its next word, wherever the head stands", async () => {
    // Why: a slider that is moved wants to be heard. Everybody else is silent
    // now, and the next word may be far away.
    const { openSheet, play, player } = await company();
    openSheet();
    player.seek(5);
    await play();
    expect(player.headS()).toBe(10);
    player.pause();
    player.seek(12.5);
    await play();
    expect(player.headS()).toBe(0);
  });

  // Why this test matters: somebody who taps play and at once looks for a word
  // is there before the takes are read. Started then, those that are not there
  // yet stay silent, and it looks as if nothing had been recorded.
  it("waits for the takes also when a finger moved the head meanwhile", async () => {
    const { openSheet, player, context } = await company();
    openSheet();
    // None of them is held any more: they are read anew.
    player.leave();
    player.sync();
    const started = context.started.length;
    player.play();
    player.seek(8, true);
    player.seek(11, true);
    player.seek(11);
    await vi.waitFor(() => expect(player.isPlaying()).toBe(true));
    await player.ready();
    const offsets = context.started.slice(started).map((one) => one.offset);
    expect(offsets).toContain(1);
  });

  it("starts no sound while a finger drags the head, and goes on when it lifts", async () => {
    const { openSheet, play, player, context } = await company();
    openSheet();
    await play();
    const started = context.started.length;
    for (const s of [3, 5, 8, 11]) player.seek(s, true);
    expect(context.started).toHaveLength(started);
    expect(player.headS()).toBe(11);
    player.seek(11);
    expect(player.isPlaying()).toBe(true);
    expect(player.headS()).toBe(11);
    player.pause();
    player.seek(3, true);
    player.seek(3);
    expect(player.isPlaying()).toBe(false);
  });

  it("still begins when the head is moved before the takes are read", async () => {
    const { openSheet, player, frame } = await company();
    openSheet();
    player.play();
    player.seek(11);
    await frame();
    expect(player.isPlaying()).toBe(true);
    expect(player.headS()).toBe(11);
  });

  it("stands where the play head is put when it was paused", async () => {
    const { openSheet, play, player } = await company();
    openSheet();
    await play();
    player.pause();
    player.seek(11);
    expect(player.isPlaying()).toBe(false);
    expect(player.headS()).toBe(11);
  });

  it("plays only its takes, one after the other and again", async () => {
    const { held, keep, player, page, steps, context } = await playerOf(false);
    steps({ type: "enter ar" }, { type: "place" });
    const late = await record(held, 2, { startS: 10 });
    const other = await record(held, 2, { startS: 20, actorId: "jester" });
    keep(late);
    keep(other);
    player.sync();
    await player.ready();
    page(pageActions.figureSelected("king"), pageActions.sheetOpened(true));
    const seen: number[] = [];
    player.play();
    for (let i = 0; i < 70; i++) {
      for (let j = 0; j < 10; j++) await Promise.resolve();
      context.currentTime += 0.1;
      player.frame({ timeMs: 0, dt: 0.1, pose: null, aimed: null }, 0);
      const second = Math.floor(player.headS());
      if (second !== seen.at(-1)) seen.push(second);
    }
    expect(player.isPlaying()).toBe(true);
    // Each ends at its last second.
    expect(seen.slice(0, 8)).toEqual([0, 1, 2, 10, 11, 12, 0, 1]);
    // Closed, the scene goes on to its end.
    page(pageActions.sheetOpened(false));
    player.pause();
    player.play();
    await vi.waitFor(() => expect(player.isPlaying()).toBe(true));
    context.currentTime += 30;
    player.frame({ timeMs: 0, dt: 0.1, pose: null, aimed: null }, 0);
    expect(player.headS()).toBe(22);
    expect(player.isPlaying()).toBe(false);
  });
});
