/**
 * Why these properties matter: the manifest is whatever a picked zip holds.
 * A page has no catch around the reader and words each refusal by its kind,
 * so one JSON that makes it throw, or refuses with a kind nobody declared,
 * is a page that stands still. A number in the line that is not finite
 * would put a camera nowhere, and the picture would only be black.
 */
import { packFilesAsZip } from "gps-plus-slam-app-framework/storage";
import fc from "fast-check";
import { beforeAll, describe, expect, it } from "vitest";

import { plyOf, tinyPackage } from "../checks/splat-view/tiny-package.js";
import {
  readSplatPackage,
  type SplatPackageRead,
} from "./read-splat-package.js";
import {
  NEWEST_PACKAGE_VERSION,
  type PackageManifest,
} from "./splat-package-format.js";

type Kind = Extract<SplatPackageRead, { kind: "refused" }>["refusal"]["kind"];

/** Every declared kind (the compiler asks for a new one here), and whether
 *  a manifest can be its reason. The file here is a small, whole zip: "not
 *  a zip" would be what the reader calls an error it did not foresee. */
const KINDS: Record<Kind, boolean> = {
  unreadable: false,
  "not-a-zip": false,
  "cut-off": false,
  "no-manifest": false,
  "bad-manifest": true,
  "newer-version": true,
  practice: true,
  "no-splat": true,
  "too-large": false,
};

const PLY = plyOf([{ position: [1, 2, 3], colour: [1, 0, 0], radiusM: 0.1 }]);
let good: PackageManifest;
beforeAll(async () => {
  const read = await readSplatPackage(await tinyPackage([PLY, PLY]));
  if (read.kind === "refused") throw new Error(read.refusal.sentence);
  good = {
    ...read.manifest,
    line: [[{ atM: 0, position: [0, 1.5, 0], look: [0, 0, -1] }]],
  };
});

/** Written as 1e999, which JSON allows and JavaScript reads as infinity. */
const TOO_LARGE = "<1e999>";
const textOf = (manifest: unknown): string =>
  JSON.stringify(manifest).replaceAll(`"${TOO_LARGE}"`, "1e999");

const anything = fc.oneof(
  fc.jsonValue(),
  fc.constantFrom(TOO_LARGE, null, 0, 1, 2, -1),
);
/** `value` with one of its fields replaced, removed or added. */
const spoilt = <T extends object>(value: () => T, fields: readonly string[]) =>
  fc
    .tuple(fc.constantFrom(...fields), fc.option(anything, { nil: undefined }))
    .map(([field, next]) => ({ ...value(), [field]: next }));

const TOP = [
  ...["format", "version", "trainer", "placeholder", "note", "walk", "line"],
  ...["stretches", "more"],
];
const STRETCH = [
  ...["number", "fromM", "toM", "photos", "attempts", "verdict", "marked"],
  ...["reasons", "atCameraDb", "heldOutDb", "splat"],
];
const numberArb = fc.oneof(
  { weight: 9, arbitrary: fc.double({ min: 0, max: 1e6, noNaN: true }) },
  { weight: 1, arbitrary: fc.constantFrom(TOO_LARGE, null, -1) },
);
const tripleArb = fc.array(numberArb, { minLength: 3, maxLength: 3 });
const lookArb = fc.oneof(
  {
    weight: 9,
    arbitrary: fc
      .tuple(
        fc.double({ min: 0, max: 2 * Math.PI, noNaN: true }),
        fc.constantFrom(1, 1, 1, 0.5, 2),
      )
      .map(([yaw, by]) => [by * Math.sin(yaw), 0, by * Math.cos(yaw)]),
  },
  { weight: 1, arbitrary: tripleArb },
);
/** Lines that are nearly right, and right ones. */
const lineArb = fc.array(
  fc.array(fc.record({ atM: numberArb, position: tripleArb, look: lookArb }), {
    minLength: 1,
    maxLength: 2,
  }),
  { maxLength: 2 },
);

const manifestArb: fc.Arbitrary<unknown> = fc.oneof(
  fc.jsonValue(),
  spoilt(() => good, TOP),
  spoilt(() => good.stretches[0] ?? {}, STRETCH).map((stretch) => ({
    ...good,
    stretches: [stretch, good.stretches[1]],
  })),
  {
    weight: 4,
    arbitrary: fc
      .tuple(lineArb, fc.constantFrom(0, 1, 1, 2))
      .map(([line, version]) => ({ ...good, version, line })),
  },
);

const isTriple = (v: readonly number[]): boolean =>
  v.length === 3 && v.every(Number.isFinite);

/** What no answer of the reader may say, in words; none for a right one. */
function wrongIn(read: SplatPackageRead): string[] {
  if (read.kind === "refused") {
    const { kind, sentence } = read.refusal;
    return [
      ...(KINDS[kind] ? [] : [`refused as ${kind}`]),
      ...(/^[A-Z].*\.$/.test(sentence) ? [] : [`no sentence: ${sentence}`]),
    ];
  }
  const { line, version } = read.manifest;
  const points = (line ?? []).flat();
  const finite = points.every(
    ({ atM, position, look }) =>
      Number.isFinite(atM) && isTriple(position) && isTriple(look),
  );
  const directed = points.every(
    ({ look }) => Math.abs(Math.hypot(...look) - 1) < 0.101,
  );
  const forward = (line ?? []).every((piece) =>
    piece.every(({ atM }, i) => atM >= (piece[i - 1]?.atM ?? 0)),
  );
  return [
    ...(version <= NEWEST_PACKAGE_VERSION
      ? []
      : [`version ${String(version)}`]),
    ...(line === null || version > 0 ? [] : ["a line in an old version"]),
    ...(line === null || !read.lineDamaged ? [] : ["a damaged line"]),
    ...(finite ? [] : ["a line that is not finite"]),
    ...(directed ? [] : ["a look that is no direction"]),
    ...(forward ? [] : ["metres that run backwards"]),
  ];
}

describe("reading a package with any manifest", () => {
  it("never rejects, refuses with a declared kind, and hands out right lines only", async () => {
    await fc.assert(
      fc.asyncProperty(manifestArb, async (manifest) => {
        const file = await packFilesAsZip([
          { path: "splat-package.json", data: textOf(manifest) },
          { path: "stretches/01.ply", data: new Uint8Array(PLY) },
        ]);
        const read = await readSplatPackage(file);
        expect(wrongIn(read)).toEqual([]);
        if (read.kind === "refused") return;
        for (const { number } of read.manifest.stretches) {
          expect(["read", "refused"]).toContain(
            (await read.readStretch(number)).kind,
          );
        }
      }),
    );
  }, 60_000);
});
