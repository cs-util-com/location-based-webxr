import { describe, expect, it } from "vitest";

import { EAR, FRAME_S, createEar } from "./ear.js";

const ROOM_DB = -70;
const VOICE_DB = -30;

/** Lets the ear hear `[seconds, dB, partnerDb?]` one after the other and
 *  returns when it said that the line is over, or null. */
function hear(ear, plan, from = 0) {
  let t = from;
  let over = null;
  for (const [seconds, db, partner] of plan) {
    for (let i = 0; i < Math.round(seconds / FRAME_S); i++) {
      ear.hear(t, db, partner);
      if (over === null && ear.isOver) over = t;
      t += FRAME_S;
    }
  }
  return { over, t };
}

/** An ear that knows the room and waits for a line of `needS`. */
function ready(needS, more = {}, options = {}) {
  const ear = createEar(options);
  const { t } = hear(ear, [[2, ROOM_DB]]);
  ear.listen({ needS, ...more });
  return { ear, t };
}

describe("waiting for a line", () => {
  it("ends it once it was quiet for long enough, not before", () => {
    const { ear, t } = ready(2);
    const { over } = hear(ear, [[2, VOICE_DB], [3, ROOM_DB]], t);
    expect(over).toBeGreaterThan(t + 2 + EAR.quietS - 0.1);
    expect(over).toBeLessThan(t + 2 + EAR.quietS + 0.1);
  });

  // Why this test matters: this is the promise "it waits for you". Somebody
  // who stops to think in the middle must not lose the rest of the line.
  it("waits through any silence while too little was said", () => {
    const { ear, t } = ready(4);
    expect(hear(ear, [[1, VOICE_DB], [20, ROOM_DB]], t).over).toBeNull();
    expect(ear.heard.saidS).toBeCloseTo(1, 0);
  });

  // Why this test matters: with one quiet time for all, somebody who thinks for
  // a second in the middle of a line loses the rest of it in one case of seven.
  it("waits longer the less was said", () => {
    const waitAfter = (saidS) => {
      const { ear, t } = ready(4);
      return hear(ear, [[saidS, VOICE_DB], [5, ROOM_DB]], t).over - t - saidS;
    };
    expect(waitAfter(4)).toBeCloseTo(EAR.quietS, 0);
    expect(waitAfter(2.8)).toBeGreaterThan(waitAfter(4) + 0.5);
    expect(waitAfter(2.1)).toBeGreaterThan(waitAfter(2.8) + 0.5);
  });

  it("never ends a line of which nothing was heard", () => {
    const { ear, t } = ready(1);
    expect(hear(ear, [[30, ROOM_DB]], t).over).toBeNull();
    expect(ear.heard).toBeNull();
  });

  // Why this test matters: a step or a hand on the phone is a short thump,
  // and it would push the end of the line away again and again.
  it("does not take a short thump for a voice", () => {
    const { ear, t } = ready(1);
    hear(ear, [[0.04, VOICE_DB], [1, ROOM_DB], [0.04, VOICE_DB], [1, ROOM_DB]], t);
    expect(ear.heard).toBeNull();
  });

  // Why this test matters: a fan or a street is louder than a quiet room, and
  // with a fixed level it would keep the line open for ever.
  it("goes by the noise of the room it is in", () => {
    const ear = createEar();
    const { t } = hear(ear, [[3, -45]]);
    ear.listen({ needS: 2 });
    const run = hear(ear, [[2, -20], [3, -45]], t);
    expect(run.over).not.toBeNull();
  });

  it("knows where the voice began and ended", () => {
    const { ear, t } = ready(1);
    hear(ear, [[1, ROOM_DB], [1.5, VOICE_DB], [2, ROOM_DB]], t);
    expect(ear.heard.fromS).toBeCloseTo(t + 1, 1);
    expect(ear.heard.toS).toBeCloseTo(t + 2.5, 1);
  });

  // Why this test matters: the other figure's voice comes out of the same
  // phone. Counted as the person's, it would end a line nobody has said.
  it("does not take the other figure's voice for the person's", () => {
    const { ear, t } = ready(1);
    const echo = hear(ear, [[1.5, -40, -40], [2, ROOM_DB]], t);
    expect(ear.heard).toBeNull();
    const both = hear(ear, [[1.5, -25, -40], [2, ROOM_DB]], echo.t);
    expect(both.over).not.toBeNull();
  });

  // Why this test matters: a figure that falls into this line cannot wait for
  // the silence after it.
  it("ends a line that is cut off without any silence", () => {
    const { ear, t } = ready(3, { isCut: true });
    const { over } = hear(ear, [[4, VOICE_DB]], t);
    expect(over - t).toBeGreaterThan(2);
    expect(over - t).toBeLessThan(3);
  });

  it("starts afresh with each line", () => {
    const { ear, t } = ready(1);
    const first = hear(ear, [[1, VOICE_DB], [2, ROOM_DB]], t);
    ear.listen({ needS: 1 });
    expect(ear.heard).toBeNull();
    expect(ear.isOver).toBe(false);
    expect(hear(ear, [[2, ROOM_DB]], first.t).over).toBeNull();
  });
});
