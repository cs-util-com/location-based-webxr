/**
 * Why these tests matter: the skeleton page opens a sheet and a picture of one
 * figure by the same button. A broken sheet that was taken for one figure
 * would be sixteen people with one skeleton, and one figure that was taken for
 * a broken sheet could not be opened at all.
 */
import { expect, it } from "vitest";
import { CutFailed } from "./cut-client";
import { CUT_SETTINGS } from "./cut-settings";
import { isBrokenSheet, whyNotCut } from "./cut-words";
import type { RgbaImage } from "./rgba-image";
import { analyzeSheet } from "./sheet-analyze";
import type { CutError } from "./sheet-cut";
import { gridSheet } from "./test-support/grid-sheet";
import { peopleSheet } from "./test-support/people-sheet";
import { rowSheet } from "./test-support/row-sheet";

/** What the page is told when the worker cuts `image`. */
function faultOf(image: RgbaImage): CutFailed {
  try {
    analyzeSheet(image, CUT_SETTINGS);
  } catch (e) {
    const { phase, code, message, detail } = e as CutError;
    return new CutFailed(phase, code, message, detail);
  }
  throw new Error("it was cut");
}
const picture = new Blob(["a picture"]);

it("names the drawings of a sheet that leave their cells or are missing", async () => {
  const out = faultOf(gridSheet({ reach: 0.75 }).image);
  expect(isBrokenSheet(out)).toBe(true);
  expect(await whyNotCut(out, picture)).toMatch(
    /9 \(strike\).*cell of its own/,
  );
  const missing = faultOf(gridSheet({ without: [10] }).image);
  expect(isBrokenSheet(missing)).toBe(true);
  expect(await whyNotCut(missing, picture)).toContain("10 (cast) is missing");
});

it("takes three figures for a broken sheet, and one for one", () => {
  const { image } = rowSheet({ rows: 1, without: [2] });
  expect(isBrokenSheet(faultOf(image))).toBe(true);
  expect(isBrokenSheet(faultOf(peopleSheet([[{}]])))).toBe(false);
  // Its belt went with the white paper: two parts, one above the other.
  const beltless = rowSheet({ rows: 1, without: [2, 3, 4], belt: 0.05 });
  expect(isBrokenSheet(faultOf(beltless.image))).toBe(false);
});

it("has words for a fault that is none of the cut", async () => {
  expect(isBrokenSheet(new Error("x"))).toBe(false);
  expect(await whyNotCut(new Error("x"), picture)).toContain("went wrong");
});
