/**
 * Test-only: the state of the theater page after some steps, for its views.
 */
import {
  NEW_SCENE,
  theaterDocumentActions,
  type NewTake,
  type Pin,
} from "../theater-document";
import {
  pageActions,
  pageReducer,
  type PageRootState,
} from "../theater/page-slice";
import {
  theaterReducer,
  theaterStepped,
  type FlowEvent,
} from "../theater/theater-session-slice";
import { withTake } from "./theater-bed";

export const takeOf = (
  takeId: string,
  over: Partial<NewTake> = {},
): NewTake => ({
  takeId,
  actorId: "king",
  startS: 0,
  lengthS: 12,
  againId: null,
  ...over,
});
export const PIN: Pin = {
  ...{ atS: 1, shift: [1, 0, 0], turn: 0, size: 1 },
  ...{ nod: 0, roll: 0, lookAt: null },
};
type PageAction = Parameters<typeof pageReducer>[1];

/** The page after `steps`, its scene open with `kept` in it. */
export function pageOf(
  steps: readonly (FlowEvent | PageAction)[],
  kept: readonly NewTake[] = [],
): PageRootState {
  const scene = kept.reduce((s, take) => withTake(s, take), NEW_SCENE);
  let theater = theaterReducer(
    undefined,
    theaterDocumentActions.sceneOpened(scene),
  );
  let page = pageReducer(
    undefined,
    pageActions.sceneChanged({ scene: { is: "open" } }),
  );
  page = pageReducer(page, pageActions.arProbed(true));
  for (const step of steps) {
    if (step.type.includes("/")) {
      page = pageReducer(page, step);
      theater = theaterReducer(theater, step);
    } else {
      theater = theaterReducer(theater, theaterStepped(step as FlowEvent));
    }
  }
  return { theater, page };
}
export const IN_AR: FlowEvent[] = [{ type: "enter ar" }, { type: "place" }];
export const CHOSEN: FlowEvent[] = [
  ...IN_AR,
  { type: "choose", actorId: "king", headS: 0 },
];
export const RECORDED: FlowEvent[] = [
  ...CHOSEN,
  { type: "mic opened" },
  { type: "record", headS: 0 },
  { type: "countdown end", takeId: "new" },
  { type: "stop", lengthS: 12.4 },
];
