/**
 * Why these properties matter: the open path dispatches these actions from
 * several continuations whose order the network decides. Whatever order
 * they land in, a manifest answer reaches only an open tour still waiting
 * for it, a close always leaves no tour behind, and "opening" means an open
 * is between its start and its outcome.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  viewerSessionActions as act,
  viewerSessionReducer,
  type ViewerSessionState,
} from "./viewer-session-slice.js";

const EMPTY = viewerSessionReducer(undefined, { type: "init" });

const anAction = fc.oneof(
  fc.constant(act.opening()),
  fc.option(fc.string({ maxLength: 4 })).map((label) => act.opened({ label })),
  fc.constant(act.settled()),
  fc.constant(act.broken()),
  fc.constant(act.failed()),
  fc.constant(act.tourClosed()),
);

/** Every state the reducer passes through, the first one included. */
function trace(actions: readonly { type: string }[]): ViewerSessionState[] {
  const states = [EMPTY];
  for (const action of actions) {
    states.push(viewerSessionReducer(states[states.length - 1], action));
  }
  return states;
}

describe("viewerSession properties", () => {
  it("settled and broken change the state only while open and pending", () => {
    fc.assert(
      fc.property(fc.array(anAction, { maxLength: 30 }), (actions) => {
        const states = trace(actions);
        actions.forEach((action, i) => {
          if (
            action.type !== act.settled.type &&
            action.type !== act.broken.type
          ) {
            return;
          }
          const before = states[i]!;
          const after = states[i + 1]!;
          const waiting =
            before.status === "open" && before.manifest === "pending";
          const answer =
            action.type === act.settled.type ? "settled" : "broken";
          expect(after).toEqual(
            waiting ? { ...before, manifest: answer } : before,
          );
        });
      }),
    );
  });

  it("a close gives the empty state, except an open still running", () => {
    fc.assert(
      fc.property(fc.array(anAction, { maxLength: 30 }), (actions) => {
        const before = trace(actions).at(-1)!;
        const after = viewerSessionReducer(before, act.tourClosed());
        expect(after).toEqual({ ...EMPTY, opening: before.opening });
      }),
    );
  });

  it("opening holds exactly between an opening and the next opened or failed", () => {
    fc.assert(
      fc.property(fc.array(anAction, { maxLength: 30 }), (actions) => {
        const states = trace(actions);
        let expected = false;
        actions.forEach((action, i) => {
          if (action.type === act.opening.type) expected = true;
          if (
            action.type === act.opened.type ||
            action.type === act.failed.type
          ) {
            expected = false;
          }
          expect(states[i + 1]!.opening).toBe(expected);
        });
      }),
    );
  });

  it("a label is held only while a tour is open", () => {
    fc.assert(
      fc.property(fc.array(anAction, { maxLength: 30 }), (actions) => {
        for (const s of trace(actions)) {
          // A label only while open; nothing pending or broken while closed.
          expect(s.label === null || s.status === "open").toBe(true);
          expect(s.status === "open" || s.manifest === "settled").toBe(true);
        }
      }),
    );
  });
});
