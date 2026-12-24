/**
 * Why this test matters: a take that is about to begin waits for the others to
 * be heard, for as long as this says. What the player shows and plays is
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

/** A player of the king's take, or of nobody's, that is ready to be cued. */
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
    expect(player.cue(0)).toBeCloseTo(waitS, 6);
  },
);

it("waits for nobody where nobody plays along", async () => {
  const { context, player } = await playerOf(true);
  context.outputLatency = 0.2;
  expect(player.cue(3)).toBe(0);
  expect(player.headS()).toBe(3);
});
