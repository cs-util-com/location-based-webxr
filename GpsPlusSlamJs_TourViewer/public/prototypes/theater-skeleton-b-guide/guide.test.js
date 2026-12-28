import { describe, expect, it } from "vitest";

import { again, askAgain, back, begin, confirm, frameOf, markAt, onward, put, questionsAt, stepOf, swing } from "./guide.js";

const skeletonOf = (points = {}) => ({
  version: 1,
  points: {
    neck: [0, 0.2], crown: [0, 0.02], shoulderR: [-0.12, 0.25], shoulderL: [0.12, 0.25],
    handR: [-0.2, 0.55], handL: [0.2, 0.55], crotch: [0, 0.6], footR: [-0.08, 0.95], footL: [0.08, 0.95], ...points,
  },
  limbs: { armR: { swings: true, front: true }, armL: { swings: false, front: true }, legR: { swings: true, front: false }, legL: { swings: true, front: false } },
  sure: { neck: 0.9, shoulderR: 0.6, shoulderL: 0.6, handR: 0.8, handL: 0.1, crotch: 0.9, footR: 0.8, footL: 0.8 },
});
const asGuessed = () => skeletonOf();
const at = (state, id) => ({ ...state, at: state.queue.indexOf(id) });

describe("the questions one after the other", () => {
  // Why this matters: a right guess has to be done in one tap for each question.
  it("needs one answer for each of the seven questions and ends acting", () => {
    let state = begin(skeletonOf());
    let answers = 0;
    while (state.phase !== "end") {
      if (state.phase === "ask") answers++;
      state = state.phase === "ask" ? confirm(state, asGuessed) : onward(state);
    }
    expect(answers).toBe(7);
    expect(state.skeleton.points).toEqual(skeletonOf().points);
  });

  // Why this matters: a wrong tap must never lead into a dead end.
  it("goes back from every phase, and from the start over", () => {
    const first = begin(skeletonOf());
    expect(back(first)).toBeNull();
    const cheering = confirm(first, asGuessed);
    expect(back(cheering)).toMatchObject({ phase: "ask", at: 0 });
    expect(back(onward(cheering))).toMatchObject({ phase: "ask", at: 0 });
    const later = put(at(first, "legs"), "crotch", [0, 0.5]);
    expect(again(later).skeleton).toBe(first.first);
    expect(back(again(later))).toBe(later);
  });

  // Why this matters: whoever comes back sees the figure act, not seven questions.
  it("begins with the acting figure when an answer was kept", () => {
    expect(begin(skeletonOf(), skeletonOf()).phase).toBe("end");
  });
});

describe("marks", () => {
  // Why this matters: with both guessed on one side, the nearest mark alone
  // would be moved twice and the other one never.
  it("takes the mark that was not put yet, but the one under the finger first", () => {
    let state = at(begin(skeletonOf({ shoulderR: [-0.3, 0.3], shoulderL: [-0.2, 0.3] })), "shoulders");
    state = put(state, markAt(state, stepOf(state), [0.1, 0.3]), [0.1, 0.3]);
    expect(state.moved).toEqual(["shoulderL"]);
    expect(markAt(state, stepOf(state), [0.02, 0.3])).toBe("shoulderR");
    expect(markAt(state, stepOf(state), [0.12, 0.3])).toBe("shoulderL");
  });

  // Why this matters: a picture that grows after the first of two taps puts the
  // second tap on another place.
  it("keeps the whole figure in view until both marks are put down", () => {
    let state = at(begin(skeletonOf()), "hands");
    state = put(put(state, "handR", [-0.2, 0.5]), "handL", [0.2, 0.5]);
    expect(frameOf(state, 0.6)).toEqual(frameOf(at(begin(skeletonOf()), "hands"), 0.6));
  });

  // Why this matters: an arm that hangs on the other shoulder is torn across the body.
  it("keeps the right one on the picture's left in any order of taps", () => {
    let state = at(begin(skeletonOf()), "feet");
    state = put(state, "footR", [0.2, 0.9]);
    expect(state.skeleton.points).toMatchObject({ footR: [0.08, 0.95], footL: [0.2, 0.9] });
    expect(state.moved).toEqual(["footL"]);
  });
});

describe("answers", () => {
  // Why this matters: shoulders are looked for below the chin, so a wrong chin
  // makes them wrong too, but nothing a person confirmed may move.
  it("guesses the rest again below a moved chin and keeps what was confirmed", () => {
    const stays = { swings: false, front: true };
    const noArms = { ...skeletonOf().limbs, armR: stays, armL: stays };
    const better = () => skeletonOf({ neck: [0, 0.31], shoulderR: [-0.1, 0.35], crotch: [0, 0.7] });
    const state = confirm(put({ ...begin(skeletonOf()), mine: ["crotch", "armR"] }, "neck", [0, 0.3]), () => ({ ...better(), limbs: noArms }));
    expect(state.skeleton.limbs).toMatchObject({ armR: { swings: true }, armL: { swings: false } });
    expect(state.skeleton.points).toMatchObject({ neck: [0, 0.3], shoulderR: [-0.1, 0.35], crotch: [0, 0.6] });
    expect(state.skeleton.sure).toMatchObject({ neck: 1, shoulderR: 0.6, crotch: 1 });
  });

  // Why this matters: one part corrected at the end must leave the others alone.
  it("changes only the chin when it is asked for again at the end", () => {
    const state = put(askAgain(begin(skeletonOf(), skeletonOf()), ["chin"]), "neck", [0, 0.3]);
    const next = confirm(state, () => skeletonOf({ shoulderR: [-0.5, 0.5] }));
    expect(next.skeleton.points.shoulderR).toEqual([-0.12, 0.25]);
    expect(onward(next).phase).toBe("end");
  });

  // Why this matters: a crown below the chin turns the head inside out.
  it("never leaves the crown below the chin", () => {
    const state = confirm(put(begin(skeletonOf()), "neck", [0, 0.03]), asGuessed);
    expect(state.skeleton.points.crown).toEqual([0, 0.015]);
  });

  // Why this matters: the two arms are asked for separately.
  it("changes the arm that is asked for", () => {
    const state = swing(at(begin(skeletonOf()), "armR"), false);
    expect([state.skeleton.limbs.armR.swings, state.skeleton.limbs.armL.swings]).toEqual([false, false]);
  });
});

describe("what is shown", () => {
  // Why this matters: close up on a wrong place, the right one may be out of view.
  it("shows the whole figure where the guess is unsure or a person asks for it", () => {
    const state = begin(skeletonOf());
    expect(frameOf(at(state, "hands"), 0.6).h).toBeGreaterThan(1);
    expect(frameOf(state, 0.6).h).toBeLessThan(0.6);
    expect(frameOf({ ...state, whole: true }, 0.6).h).toBeGreaterThan(1);
  });

  // Why this matters: a tap on the acting figure is the only way to correct one part.
  it.each([
    [[0, 0.1], ["chin"]], [[-0.13, 0.26], ["shoulders"]], [[-0.2, 0.5], ["hands", "armR"]],
    [[0.19, 0.55], ["hands", "armL"]], [[0, 0.6], ["legs"]], [[0.08, 0.93], ["feet"]], [[0.8, 0.5], null],
  ])("a tap at %j asks %j again", (place, queue) => {
    expect(questionsAt(skeletonOf(), place)).toEqual(queue);
  });
});
