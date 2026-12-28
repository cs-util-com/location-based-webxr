import { describe, expect, it } from "vitest";

import { CUT_SETTINGS } from "./cut-settings.js";
import { isOneCharacter } from "./pose-sheet.js";
import type { RgbaImage } from "./rgba-image.js";
import { analyzeSheet } from "./sheet-analyze.js";
import {
  FAMILY,
  HAIR_TEAM,
  peopleSheet,
  SKIN_TEAM,
  TEAM,
  type Someone,
} from "./test-support/people-sheet.js";
import { rowSheet, type RowSheetSpec } from "./test-support/row-sheet.js";
import { syntheticSheet } from "./test-support/synthetic-sheet.js";

const analyzed = (image: RgbaImage) =>
  analyzeSheet(image, { ...CUT_SETTINGS, cellW: 128, cellH: 256 });
/** The drawings of `spec`, all in the colours of one figure. */
function oneFigure(spec: RowSheetSpec): RgbaImage {
  const { image, owner } = rowSheet(spec);
  owner.forEach((n, i) => {
    if (n > 0) image.data[i * 4] = 120;
  });
  return image;
}
const four = (one: Someone) => [one, one, one, one];

// Why these tests matter: nobody is asked before a picture is cut. A group of
// friends of which one is left is worse than a sheet that stays whole.
describe("one character in several poses", () => {
  it.each([
    ["on white", syntheticSheet({ width: 900, height: 600 })],
    ["cut out", syntheticSheet({ width: 900, height: 600, transparent: true })],
    [
      "with a shadow, a grain and a body that moves",
      syntheticSheet({
        ...{ width: 900, height: 600, shadowCore: 200 },
        ...{ noise: 4, talkJitter: 3 },
      }),
    ],
  ])("is in a sheet of one row: %s", (_, { image }) => {
    expect(isOneCharacter(analyzed(image))).toBe(true);
  });

  it.each<[string, RowSheetSpec]>([
    ["with a staff", { rowGap: 0.2 }],
    ["on grey", { rowGap: 0.2, background: [150, 145, 140] }],
    ["with a large head", { rowGap: 0.2, headPart: 0.45, headWide: 1.1 }],
    ["in a robe", { rowGap: 0.2, isRobed: true, hasFlatHat: true }],
    ["in white shorts", { hasStaff: false, raisedBy: 0.05, shorts: 0.08 }],
  ])("is in a sheet of two rows: %s", (_, spec) => {
    const cut = analyzed(oneFigure(spec));
    expect(cut.bottom).toBeDefined();
    expect(isOneCharacter(cut)).toBe(true);
  });

  // Why this test matters: the head is compared more strictly than the body. A
  // mouth that opens wide, or a head that nods, is still the same one.
  it.each<[string, Someone, Someone]>([
    ["wide open mouths", { mouth: 0.15 }, { mouth: 0.3 }],
    [
      "wide open mouths in a small head",
      { mouth: 0.15, head: [0.13, 0.1] },
      { mouth: 0.3, head: [0.13, 0.1] },
    ],
    [
      "wide open mouths in a large head",
      { mouth: 0.15, head: [0.45, 0.45] },
      { mouth: 0.3, head: [0.45, 0.45] },
    ],
    ["a nod", { tall: 0.98 }, { tall: 0.97, mouth: 0.2 }],
  ])("is in a sheet with %s", (_, a, b) => {
    const shut = { ...a, tall: 1, mouth: 0 };
    const row = [shut, a, b, shut];
    for (const rows of [[row], [row, four(shut)]]) {
      const cut = analyzed(peopleSheet(rows, [250, 250, 250]));
      expect(cut.bottom !== undefined).toBe(rows.length === 2);
      expect(isOneCharacter(cut)).toBe(true);
    }
  });

  // Why these tests matter: in one uniform only the head says who is who, and
  // three of the four would be gone from the picture.
  it.each<[string, readonly Someone[]]>([
    ["with other skin", SKIN_TEAM],
    ["with other hair", HAIR_TEAM],
    ["with one other skin", [{}, {}, SKIN_TEAM[2]!, {}]],
    ["with one other hair", [{}, HAIR_TEAM[1]!, {}, {}]],
    [
      "with other hair on small heads",
      HAIR_TEAM.map((one) => ({ ...one, head: [0.13, 0.1] })),
    ],
  ])("are not four in one uniform %s", (_, team) => {
    for (const rows of [[team], [team, team]]) {
      for (const background of [undefined, [250, 250, 250]] as const) {
        const cut = analyzed(peopleSheet(rows, background));
        expect(cut.bottom !== undefined).toBe(rows.length === 2);
        expect(isOneCharacter(cut)).toBe(false);
      }
    }
  });

  it.each<[string, readonly Someone[]]>([
    ["a family", FAMILY],
    ["a team in the same clothes", TEAM],
    [
      "one outline in four colours",
      [
        { shirt: [40, 90, 170] },
        { shirt: [200, 60, 90] },
        { shirt: [240, 200, 40] },
        { shirt: [60, 130, 60] },
      ],
    ],
    // Alike in the head and in the pose that points.
    ["one with other trousers", [{}, { trousers: [230, 220, 60] }, {}, {}]],
    ["three of one and another", [{}, {}, {}, FAMILY[3]!]],
    [
      "three and one with other trousers",
      [{}, {}, {}, { trousers: [230, 220, 60] }],
    ],
  ])("are not %s", (_, people) => {
    for (const background of [undefined, [250, 250, 250]] as const) {
      const cut = analyzed(peopleSheet([people], background));
      expect(cut.frames).toHaveLength(4);
      expect(isOneCharacter(cut)).toBe(false);
    }
  });

  // Why this test matters: the back would be that of somebody else, and
  // nobody sees it before the figure turns round.
  it("are not two characters, one in each row", () => {
    const both = analyzed(peopleSheet([four(FAMILY[0]!), four(FAMILY[1]!)]));
    expect(both.bottom).toBeDefined();
    expect(isOneCharacter(both)).toBe(false);
    const same = analyzed(peopleSheet([four(FAMILY[1]!), four(FAMILY[1]!)]));
    expect(same.bottom).toBeDefined();
    expect(isOneCharacter(same)).toBe(true);
  });

  // Why this test matters: the cut takes such a sheet for one row, and each of
  // its pictures has one figure on top of another.
  it("are not two rows that were taken for one", () => {
    for (const rowGap of [0.02, 0.08, 0.2]) {
      const cut = analyzed(
        oneFigure({
          ...{ rowGap, hasStaff: false, raisedBy: 0.05 },
          ...{ headPart: 0.4, shorts: 0.12 },
        }),
      );
      expect(cut.bottom).toBeUndefined();
      expect(isOneCharacter(cut)).toBe(false);
    }
  });
});
