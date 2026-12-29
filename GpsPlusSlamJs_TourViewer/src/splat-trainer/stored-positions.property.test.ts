import {
  PHOTO_POSITIONS_CALCULATION,
  writePhotoPositions,
} from "gps-plus-slam-app-framework/ar/photo-positions-file";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { type RecordedPhoto, storedPiece } from "./stored-positions.js";

const fileText = (photos: readonly RecordedPhoto[]): string =>
  writePhotoPositions({
    calculation: PHOTO_POSITIONS_CALCULATION,
    library: "1",
    pieces: [
      {
        lens: { fx: 50, fy: 50, cx: 31.5, cy: 23.5, k: 0, k2: 0 },
        photoSize: { width: 64, height: 48 },
        photos: photos.map(({ file, heldOut, pose }) => ({
          ...{ file, heldOut, carried: false, ...pose },
        })),
      },
    ],
  });

const piece = fc
  .array(fc.boolean(), { minLength: 2, maxLength: 30 })
  .map((heldOut) =>
    heldOut.map((held, i): RecordedPhoto => ({
      file: `images/${String(i)}.jpg`,
      heldOut: held,
      pose: { position: [i, 0, 0], rotation: [0, 0, 0, 1] },
    })),
  );

type Change = (
  photos: readonly RecordedPhoto[],
  at: number,
) => readonly RecordedPhoto[];
const CHANGES: Readonly<Record<string, Change>> = {
  "another name": (ps, at) =>
    ps.map((p, i) => (i === at ? { ...p, file: `${p.file}x` } : p)),
  "the other heldOut": (ps, at) =>
    ps.map((p, i) => (i === at ? { ...p, heldOut: !p.heldOut } : p)),
  "a photo missing": (ps, at) => ps.filter((_, i) => i !== at),
  "a photo more": (ps, at) => [...ps, { ...ps[at]!, file: "images/more.jpg" }],
};

describe("which stored piece fits", () => {
  // Why this test matters: positions calculated from other photos, or with
  // another choice of held-out ones, look right and are not: photos that
  // measure the quality would have helped to place the others.
  it("is the one of exactly these photos, in any order, and no other", () => {
    fc.assert(
      fc.property(
        piece,
        fc.nat(),
        fc.constantFrom(...Object.keys(CHANGES)),
        (photos, n, change) => {
          const at = n % photos.length;
          const turned = [...photos.slice(at), ...photos.slice(0, at)];
          expect(storedPiece(fileText(turned), [photos]).kind).toBe("fits");
          const other = CHANGES[change]!(photos, at);
          expect(storedPiece(fileText(other), [photos]).kind).toBe("unfit");
        },
      ),
    );
  });
});
