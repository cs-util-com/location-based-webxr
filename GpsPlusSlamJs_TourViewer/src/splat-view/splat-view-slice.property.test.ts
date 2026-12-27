/**
 * Why these properties matter: a stretch takes seconds to load and a person
 * may open another file meanwhile, so steps arrive late, twice and out of
 * order. Whatever the order, a step of a replaced file must not touch the
 * new one, and a stretch once drawn or refused must not go back to loading
 * unless it was let go: a page would wait for it for ever.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  splatViewActions as A,
  splatViewReducer,
  type SplatViewState,
} from "./splat-view-slice.js";

type Action = Parameters<typeof splatViewReducer>[1];

const START: SplatViewState = { file: null, stretches: [] };
const numberArb = fc.integer({ min: 1, max: 3 });
const sentence = "No.";

/** Any step of one file; its stretches are some of 1 to 3, so a step can
 *  name one that is not there. */
const stepOf = (file: string): fc.Arbitrary<Action> =>
  fc.oneof(
    fc.constant(A.fileRefused({ file, sentence })),
    fc
      .uniqueArray(fc.integer({ min: 1, max: 3 }))
      .map((stretches) => A.fileOpened({ file, stretches })),
    numberArb.map((number) => A.stretchLoading({ file, number })),
    numberArb.map((number) => A.stretchLoaded({ file, number })),
    numberArb.map((number) => A.stretchLetGo({ file, number })),
    numberArb.map((number) => A.stretchRefused({ file, number, sentence })),
    fc
      .tuple(numberArb, fc.boolean())
      .map(([number, shown]) => A.stretchShown({ file, number, shown })),
  );
/** Steps of one file, which half of the time is open from the start: else
 *  most stretches would never get as far as loaded. "max": left to itself
 *  the list has about five steps, too few for a stretch to go back. */
const stepsOf = (file: string): fc.Arbitrary<Action[]> =>
  fc
    .tuple(fc.boolean(), fc.array(stepOf(file), { maxLength: 40, size: "max" }))
    .map(([open, steps]) =>
      open ? [A.fileOpened({ file, stretches: [1, 2] }), ...steps] : steps,
    );

const after = (from: SplatViewState, actions: readonly Action[]) =>
  actions.reduce<SplatViewState>(splatViewReducer, from);

/** What the file's status may become. */
const FILE_NEXT = {
  none: [],
  reading: ["open", "refused"],
  open: [],
  refused: [],
} as const;
/** What each stretch's status may become. */
const NEXT = {
  waiting: ["loading"],
  loading: ["loaded", "refused"],
  loaded: [],
  refused: [],
} as const satisfies Record<
  SplatViewState["stretches"][number]["status"],
  readonly string[]
>;

describe("the splat view's state, for any order of steps", () => {
  it("changes nothing for a step of a replaced file", () => {
    fc.assert(
      fc.property(
        stepsOf("old"),
        stepsOf("new"),
        stepsOf("old"),
        (before, own, late) => {
          const now = after(START, [
            A.fileOpening({ file: "old" }),
            ...before,
            A.fileOpening({ file: "new" }),
            ...own,
          ]);
          expect(after(now, late)).toEqual(now);
        },
      ),
    );
  });

  it("moves the file and every stretch forward only, or back when let go", () => {
    fc.assert(
      fc.property(stepsOf("a"), (steps) => {
        let state = after(START, [A.fileOpening({ file: "a" })]);
        for (const step of steps) {
          const next = splatViewReducer(state, step);
          const from = state.file?.status ?? "none";
          expect([from, ...FILE_NEXT[from]]).toContain(next.file?.status);
          for (const { number, status } of state.stretches) {
            const later = next.stretches.find((s) => s.number === number);
            const back = A.stretchLetGo.match(step) && status === "loaded";
            expect([
              status,
              ...NEXT[status],
              ...(back ? ["waiting"] : []),
            ]).toContain(later?.status);
          }
          // A reason exactly where something is refused.
          for (const { status, refusal } of next.stretches) {
            expect(refusal !== null).toBe(status === "refused");
          }
          state = next;
        }
      }),
    );
  });
});
