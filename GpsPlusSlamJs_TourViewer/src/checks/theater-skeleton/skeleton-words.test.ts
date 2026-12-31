/**
 * Why these tests matter: a setting that changes nothing on this figure makes
 * a person doubt the whole page, and one nobody understands is not used.
 */
import { describe, expect, it } from "vitest";
import { madeSkeleton } from "../../test-support/made-skeleton";
import { HELD_POINTS, LIMBS, POINTS } from "../../theater/skeleton";
import type { Effects, Selected } from "./skeleton-slice";
import { nameOf, panelOf, spokenNameOf } from "./skeleton-words";

const effects = (swings: boolean, front: boolean): Effects =>
  Object.fromEntries(
    LIMBS.map((limb) => [limb, { swings, front, movesUnasked: false }]),
  ) as unknown as Effects;
const knee = { is: "point", name: "kneeL" } as const;

describe("what is said of a point", () => {
  it("is a name of its own and one plain sentence for each", () => {
    expect(new Set(POINTS.map(nameOf)).size).toBe(POINTS.length);
    expect(nameOf("hipR")).toBe("Right hip joint");
    for (const name of POINTS) {
      const sure = { ...madeSkeleton().sure, [name]: 1 };
      const skeleton = { ...madeSkeleton(), sure };
      const { text } = panelOf({ is: "point", name }, skeleton, null)!;
      expect(text).toMatch(/^[A-Z].*\.$/);
      expect(text).not.toContain("guess");
    }
  });

  // Why this test matters: both hands can hold something, and only a colour
  // tells their points apart, which a screen reader does not say.
  it("is read out as another one for each point", () => {
    const all = [...POINTS, ...HELD_POINTS];
    expect(new Set(all.map(spokenNameOf)).size).toBe(all.length);
    expect(spokenNameOf("tipL")).toBe("Held: tip, left hand");
  });

  it("says when it is only a guess", () => {
    const panel = panelOf(knee, madeSkeleton(), null);
    expect(panel?.text).toContain("only a guess");
  });
});

describe("the settings of a limb", () => {
  it("are asked only where they can change anything", () => {
    const asked = (now: Effects | null) =>
      panelOf(knee, madeSkeleton(), now)!.choices.map((c) => c.setting);
    expect(asked(null)).toEqual([]);
    expect(asked(effects(true, false))).toEqual(["swings"]);
    expect(asked(effects(true, true))).toEqual(["swings", "front"]);
    const neck = { is: "point", name: "neck" } as const;
    const panel = panelOf(neck, madeSkeleton(), effects(true, true));
    expect(panel?.choices).toEqual([]);
  });

  it("ask what a hand holds at the hand and at the whole arm only", () => {
    const asked = (selected: Selected) =>
      panelOf(selected, madeSkeleton(), effects(true, true))!.choices.map(
        (c) => c.setting,
      );
    const all = ["holds", "swings", "front"];
    expect(asked({ is: "limb", name: "armL" })).toEqual(all);
    // No more than two at a point: three cover the figure on a phone.
    expect(asked({ is: "point", name: "handR" })).toEqual(["holds", "swings"]);
    expect(asked({ is: "point", name: "tipR" })).toEqual(["holds"]);
    expect(asked({ is: "point", name: "elbowR" })).toEqual(["swings", "front"]);
    expect(asked({ is: "limb", name: "legL" })).toEqual(["swings", "front"]);
  });

  // Why: "is held still" stood there as chosen beside an arm that swung, and
  // could not be pressed, since it was chosen already.
  it("show an arm that swings a little as neither, until a person says", () => {
    const { limbs, ...rest } = madeSkeleton();
    const now = (isHeldStill: boolean, movesUnasked: boolean) => {
      const armR = {
        ...{ swings: false, front: true },
        ...(isHeldStill && { isHeldStill }),
      };
      const all = effects(true, false);
      const own = { ...all, armR: { ...all.armR, movesUnasked } };
      const walk = panelOf(
        { is: "limb", name: "armR" },
        { ...rest, limbs: { ...limbs, armR } },
        own,
      )!.choices.find((c) => c.setting === "swings")!;
      return [walk.asks, ...walk.options.map((o) => o.isChosen)];
    };
    const plain = "When walking, this arm";
    expect(now(false, true)).toEqual([
      ...["When walking (now it swings a little), this arm", false, false],
    ]);
    expect(now(true, true)).toEqual([plain, false, true]);
    expect(now(false, false)).toEqual([plain, false, true]);
  });

  it("say what is set", () => {
    const arm = { is: "limb", name: "armR" } as const;
    const panel = panelOf(arm, madeSkeleton(), effects(true, true))!;
    const walk = panel.choices.find((c) => c.setting === "swings");
    expect(walk?.options.map((o) => o.isChosen)).toEqual([true, false]);
  });
});
