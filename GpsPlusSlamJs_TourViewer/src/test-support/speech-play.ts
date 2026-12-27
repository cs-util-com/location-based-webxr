/**
 * Test-only: a play of two to work on by its speeches. Both takes are 6 s
 * long; that of the jester begins at second 5. What is said in them is up to
 * the test.
 */
import {
  NEW_SCENE,
  theaterDocumentActions,
  type NewTake,
  type TheaterScene,
} from "../theater-document";

const take = (takeId: string, actorId: string, startS: number): NewTake => ({
  ...{ takeId, actorId, startS, lengthS: 6, againId: null },
});
const PLAY: TheaterScene = {
  ...NEW_SCENE,
  takes: [take("k", "king", 0), take("j", "jester", 5)].map((one) => ({
    ...one,
    status: "kept" as const,
  })),
};

export const sceneOpened = () => theaterDocumentActions.sceneOpened(PLAY);
