/**
 * Why these tests matter: only the nod tells a person that the head was cut in
 * the wrong place. Without it that is found out in AR, after the first take.
 */
import { describe, expect, it } from "vitest";
import { proofAt } from "./proof-motion";
import { LOUDEST, SILENT } from "./talk-motion";

const all = Array.from({ length: 400 }, (_, i) => proofAt(i / 100));

describe("the proof of a new figure", () => {
  it("nods twice, and then speaks", () => {
    const isDown = all.map(({ pitch }) => pitch < -0.2);
    const nods = isDown.filter((is, i) => is && !isDown[i - 1]).length;
    expect(nods).toBe(2);
    const first = all.findIndex((one) => one.isSpeaking);
    expect(isDown.lastIndexOf(true)).toBeLessThan(first);
  });

  it("moves the mouth of one who has some, and the head of any other", () => {
    expect(new Set(all.map((one) => one.mouth))).toEqual(
      new Set(["idle", "talk-a", "talk-b"]),
    );
    const most = Math.max(...all.map(({ talk }) => talk.stretch));
    expect(most).toBeGreaterThan(LOUDEST.stretch / 2);
  });

  it("begins and ends at rest", () => {
    for (const t of [-1, 0, 4, 60]) {
      expect(proofAt(t)).toMatchObject({ mouth: "idle", isSpeaking: false });
      expect(Math.abs(proofAt(t).pitch)).toBe(0);
      expect(proofAt(t).talk.stretch).toBe(SILENT.stretch);
    }
    expect([proofAt(0).isOver, proofAt(4).isOver]).toEqual([false, true]);
  });
});
