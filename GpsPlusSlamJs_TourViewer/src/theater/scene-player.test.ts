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
import { NEW_SCENE, theaterDocumentActions } from "../theater-document";
import { SOUND_SETTINGS } from "./hearing";
import { pageReducer } from "./page-slice";
import { createScenePlayer } from "./scene-player";
import { theaterReducer } from "./theater-session-slice";

/** A player of the king's take, or of nobody's, that is ready to play. */
async function playerOf(isAlone: boolean) {
  const page = theaterBed().page();
  const held = await openLast(page);
  const take = await record(held, 2, { startS: 0 });
  const scene = isAlone ? NEW_SCENE : withTake(NEW_SCENE, take);
  const { sceneOpened } = theaterDocumentActions;
  const state = {
    theater: theaterReducer(undefined, sceneOpened(scene)),
    page: pageReducer(undefined, { type: "" }),
  };
  const context = new FakeAudioContext();
  const player = createScenePlayer({
    context: context as unknown as AudioContext,
    setting: SOUND_SETTINGS.b,
    createFigure: () => ({
      object: new Group(),
      update: vi.fn(),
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
  return { context, player };
}

// Why this test matters: some browsers give a delay that no loudspeaker has.
// The person would stand there at 0 for as long, and nothing would begin.
it.each([
  [0, 0.05],
  [0.2, 0.25],
  [0.9, 0.95],
  [0.96, 1],
  [5, 1],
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
