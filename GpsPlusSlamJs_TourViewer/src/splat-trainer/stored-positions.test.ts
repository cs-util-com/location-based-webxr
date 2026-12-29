import {
  PHOTO_POSITIONS_CALCULATION,
  type PhotoPositionsPiece,
  writePhotoPositions,
} from "gps-plus-slam-app-framework/ar/photo-positions-file";
import { describe, expect, it } from "vitest";

import { type RecordedPhoto, storedPiece } from "./stored-positions.js";

/** Photos half a metre apart, every fourth one held out. */
const walk = (n: number): RecordedPhoto[] =>
  Array.from({ length: n }, (_, i) => ({
    file: `images/${String(i)}.jpg`,
    heldOut: i % 4 === 2,
    pose: { position: [i / 2, 1.5, 0], rotation: [0, 0, 0, 1] },
  }));

/** What a calculation gives for them: each `by` metres to the side. */
const pieceOf = (
  photos: readonly RecordedPhoto[],
  by = 0.02,
): PhotoPositionsPiece => ({
  lens: { fx: 50, fy: 50, cx: 31.5, cy: 23.5, k: 0, k2: 0 },
  photoSize: { width: 64, height: 48 },
  photos: photos.map(({ file, heldOut, pose }) => ({
    ...{ file, heldOut, carried: false, rotation: pose.rotation },
    position: [pose.position[0], pose.position[1], by],
  })),
});

const textOf = (
  pieces: readonly PhotoPositionsPiece[],
  calculation = PHOTO_POSITIONS_CALCULATION,
) => writePhotoPositions({ calculation, library: "1.2.3", pieces });

const whyNot = (text: string, wanted = [walk(8)]): string => {
  const read = storedPiece(text, wanted);
  if (read.kind !== "unfit") throw new Error("it fits");
  return read.why;
};

describe("storedPiece", () => {
  // Why this test matters: a recording has one entry per piece of the walk,
  // and only the piece that is trained may answer.
  it("finds the piece among others, and names the library it is from", () => {
    const [other, mine] = [pieceOf(walk(5)), pieceOf(walk(8))];
    expect(storedPiece(textOf([other, mine]), [walk(8)])).toEqual({
      ...{ kind: "fits", piece: mine, library: "1.2.3" },
    });
  });

  // Why this test matters: a card with little memory trains on fewer photos.
  // Positions of the whole piece hold for each of them, and what such a card
  // calculated itself is found again; those of another part are not.
  it("takes the whole piece or exactly the part that is trained", () => {
    const whole = walk(12);
    const part = whole.filter((_, i) => i % 2 === 0);
    const wanted = [whole, part];
    expect(storedPiece(textOf([pieceOf(whole)]), wanted).kind).toBe("fits");
    expect(storedPiece(textOf([pieceOf(part)]), wanted).kind).toBe("fits");
    expect(storedPiece(textOf([pieceOf(whole.slice(1))]), wanted).kind).toBe(
      "unfit",
    );
    // The whole one is the better answer where both are there.
    const both = storedPiece(textOf([pieceOf(part), pieceOf(whole)]), wanted);
    expect(both).toMatchObject({ piece: { photos: { length: 12 } } });
  });

  // Why this test matters: another calculation gives other positions for the
  // same photos, so the number is raised to make every app calculate anew.
  it("refuses the positions of another calculation", () => {
    const text = textOf([pieceOf(walk(8))], PHOTO_POSITIONS_CALCULATION + 1);
    expect(whyNot(text)).toMatch(/another calculation/);
  });

  // Why this test matters: both places hold text anybody could have written.
  it("says in words what is wrong with a damaged or a newer file", () => {
    expect(whyNot("{ half a fi")).toMatch(/not JSON/);
    expect(whyNot('{"format":2}')).toMatch(/another format/);
    expect(whyNot(textOf([]))).toMatch(/other photos/);
  });

  // Why this test matters: the file's reader takes any finite number, and one
  // photo far away would tear the splat apart. The whole piece goes: its other
  // positions come from the same hand.
  it("refuses a piece with one photo impossibly far from its recorded place", () => {
    const photos = walk(8);
    const moved = (by: number) => {
      const piece = pieceOf(photos);
      return textOf([
        {
          ...piece,
          photos: piece.photos.map((p, i) =>
            i === 3 ? { ...p, position: [1.5 + by, 1.5, 0] as const } : p,
          ),
        },
      ]);
    };
    expect(storedPiece(moved(0.99), [photos]).kind).toBe("fits");
    expect(whyNot(moved(1.01), [photos])).toMatch(/too far/);
    expect(whyNot(moved(1e200), [photos])).toMatch(/too far/);
  });

  // Why this test matters: a camera that looks elsewhere does the same harm as
  // one that stands elsewhere. The two signs of a quaternion are one turn.
  it("refuses a photo turned impossibly far, and takes either sign", () => {
    const photos = walk(8);
    const turned = (degrees: number, sign: 1 | -1) => {
      const half = (degrees * Math.PI) / 360;
      const piece = pieceOf(photos);
      return textOf([
        {
          ...piece,
          photos: piece.photos.map((p) => ({
            ...p,
            rotation: [0, sign * Math.sin(half), 0, sign * Math.cos(half)],
          })),
        },
      ]);
    };
    expect(storedPiece(turned(6.9, 1), [photos]).kind).toBe("fits");
    expect(storedPiece(turned(6.9, -1), [photos]).kind).toBe("fits");
    expect(whyNot(turned(7.1, 1), [photos])).toMatch(/too far/);
  });
});
