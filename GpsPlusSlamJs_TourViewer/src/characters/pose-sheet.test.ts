import { describe, expect, it } from "vitest";

import { CUT_SETTINGS } from "./cut-settings.js";
import { isOneCharacter } from "./pose-sheet.js";
import type { RgbaImage } from "./rgba-image.js";
import { analyzeSheet } from "./sheet-analyze.js";
import {
  FAMILY,
  peopleSheet,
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
