/**
 * Why these tests matter: a take that is about to begin waits for the second
 * of the others that this says is heard. What the player shows and plays is
 * tested through the whole flow in `theater-director.test.ts`.
 */
import { Group } from "three";
import { expect, it, vi } from "vitest";
import { FakeAudioContext } from "../test-support/theater-audio";
import {
  openLast,
  record,
  theaterBed,
  withTake,
} from "../test-support/theater-bed";
import {
  NEW_SCENE,
  theaterDocumentActions,
  type ActorBase,
  type Pin,
} from "../theater-document";
import type { StageFrame } from "./ar-stage";
import { SOUND_SETTINGS } from "./hearing";
import { pageReducer } from "./page-slice";
import { createScenePlayer } from "./scene-player";
import type { TheaterFigure } from "./theater-figure";
import { theaterReducer } from "./theater-session-slice";

/** A player of the king's take, or of nobody's, that is ready to play. */
async function playerOf(isAlone: boolean, base?: ActorBase) {
  const page = theaterBed().page();
  const held = await openLast(page);
  const take = await record(held, 2, { startS: 0 });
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
  const update = vi.fn<TheaterFigure["update"]>();
  const player = createScenePlayer({
    context: context as unknown as AudioContext,
    setting: SOUND_SETTINGS.b,
    createFigure: () => ({
      object: new Group(),
      update,
      jump: vi.fn(),
      showPicture: vi.fn(),
    }),
    state: () => state,
    read: held.read,
    log: page.log,
    onStatus: vi.fn(),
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
  return { context, player, update, pinned };
}
const moved: ActorBase = {
  atS: 0,
  shift: [3, 0.45, 0],
  turn: 0,
  size: 2,
  nod: 0,
  roll: 0,
  lookAt: null,
  takeId: "another",
  around: [0, 0],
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
    around: [before.placed.feet[0], before.placed.feet[2]],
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

it("does not go on with old ways when the new ones cannot be made", async () => {
  // Why this test matters: a figure that stays where it was after its pin was
  // set looks like a pin that does nothing, and the log says nothing.
  const frame = { dt: 0.1, pose: null } as StageFrame;
  const { player, pinned } = await playerOf(false);
  player.frame(frame, 0);
  const flat = { ...moved, shift: [3, 0, 0] as const };
  pinned(flat, [{ ...flat, atS: -Infinity }, flat]);
  expect(() => player.frame(frame, 0)).toThrow();
  expect(() => player.frame(frame, 0)).toThrow();
});
