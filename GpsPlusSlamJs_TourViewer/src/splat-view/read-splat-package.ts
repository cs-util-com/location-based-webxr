/**
 * Opens a splat package: the zip the splat page saves. The file is
 * one a person picked, so everything in it is untrusted: the zip is read
 * under the framework's archive caps, the manifest is checked field by
 * field, and every refusal has a kind and one plain sentence. The manifest
 * comes back at once, each stretch's splat only when it is asked for, so a
 * page never holds them all. A splat is a PLY, read here, or an SPZ, which
 * the renderer's own reader takes apart.
 *
 * @see read-splat-package.ts.md
 */

import type { Vector3 } from "gps-plus-slam-app-framework/core";
import {
  ArchiveLimitError,
  DEFAULT_ARCHIVE_LIMITS,
} from "gps-plus-slam-app-framework/storage";

import { type PlyView, readPly } from "../splat-trainer/ply-crop.js";
import { withZipBlobDirectory } from "../zip-blob.js";
import { type SplatBounds, splatBounds } from "./splat-bounds.js";
import { measurementsIn } from "./package-measurements.js";
import type { DecodedSplat, DecodeSplat } from "./splat-layer.js";
import {
  isWalkedLine,
  PACKAGE_FORMAT,
  PACKAGE_MANIFEST,
  PACKAGE_VERDICTS,
  PACKAGE_VERSIONS,
  NEWEST_PACKAGE_VERSION,
  type PackageManifest,
  type PackageStretch,
  stretchPath,
  type WalkedLine,
} from "./splat-package-format.js";

/** Why the file is refused whole. */
type PackageRefusalKind =
  | "unreadable"
  | "not-a-zip"
  | "cut-off"
  | "no-manifest"
  | "bad-manifest"
  | "newer-version"
  | "practice"
  | "no-splat"
  | "too-large";

/** Why one stretch is refused; the others still read. */
type StretchRefusalKind =
  | "stretch-missing"
  | "stretch-unreadable"
  | "too-large"
  | "no-memory"
  | "no-reader"
  | "unreadable";

interface SplatRefusal<Kind extends string = string> {
  readonly kind: Kind;
  /** One sentence for the person who picked the file. */
  readonly sentence: string;
  /** The manifest's field at fault, for a log ("bad-manifest" only). */
  readonly field?: string;
}

/** The most places of solid splats a stretch hands out. */
const MOST_SOLID = 60_000;
/** More splats than this in an SPZ are not believed: its few bytes may claim
 *  any number, and the reader makes room for them all. A PLY's own size keeps
 *  it to about as many. */
const MOST_SPLATS = 5_000_000;
/** Less opaque than this is haze, not a thing. */
const SOLID = 0.31;

/** A stretch's splat, ready to draw. */
export interface StretchSplat {
  /** The splat's file, as the package holds it. */
  readonly bytes: ArrayBuffer;
  /** What the renderer read in it already; absent for a PLY. */
  readonly decoded?: DecodedSplat["splats"];
  readonly splats: number;
  readonly bounds: SplatBounds;
  /** Where solid splats are, a sample of at most {@link MOST_SOLID}: what a
   *  tap on the picture can point at. */
  readonly solid: readonly Vector3[];
}

type StretchRead =
  | ({ readonly kind: "read" } & StretchSplat)
  | {
      readonly kind: "refused";
      readonly refusal: SplatRefusal<StretchRefusalKind>;
    };

export type SplatPackageRead =
  | {
      readonly kind: "read";
      readonly manifest: PackageManifest;
      /** The file should tell where the walk went and cannot: its `line` is
       *  null for that, not because there is none. */
      readonly lineDamaged: boolean;
      /** Reads the stretch with this number. Rejects with a RangeError for
       *  a number the manifest does not list, and for nothing else. */
      readonly readStretch: (number: number) => Promise<StretchRead>;
    }
  | {
      readonly kind: "refused";
      readonly refusal: SplatRefusal<PackageRefusalKind>;
    };

/** A manifest field that is not what the format says. */
class FieldError extends Error {
  constructor(readonly field: string) {
    super(`The manifest's ${field} is wrong.`);
  }
}

class PackageRefused extends Error {
  constructor(readonly refusal: SplatRefusal<PackageRefusalKind>) {
    super(refusal.sentence);
  }
}

/** The browser cannot read the file, whatever is asked of it. */
const UNREADABLE = {
  kind: "unreadable",
  sentence:
    "The browser could not read this file: it may have been moved or changed since you picked it.",
} as const;

const NOT_A_ZIP = {
  kind: "not-a-zip",
  sentence: "This file is not a splat file.",
} as const;

/** A zip whose end is missing, and with it the list of what is in it. */
const CUT_OFF = {
  kind: "cut-off",
  sentence: "This splat file is damaged: it was not copied to its end.",
} as const;

const refuse = (kind: PackageRefusalKind, sentence: string): never => {
  throw new PackageRefused({ kind, sentence });
};

type Fields = Readonly<Record<string, unknown>>;

const fieldsOf = (value: unknown, field: string): Fields => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new FieldError(field);
  }
  return value as Fields;
};

/** `value`, when `ok` accepts it. */
function checked<T>(
  value: unknown,
  ok: (value: unknown) => value is T,
  field: string,
): T {
  if (!ok(value)) throw new FieldError(field);
  return value;
}

const isBoolean = (v: unknown): v is boolean => typeof v === "boolean";
const isString = (v: unknown): v is string => typeof v === "string";
const isTexts = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every(isString);
const isMetres = (v: unknown): v is number =>
  Number.isFinite(v) && Number(v) >= 0;
const isCount = (v: unknown): v is number =>
  Number.isSafeInteger(v) && Number(v) >= 0;
const isFromOne = (v: unknown): v is number => isCount(v) && v >= 1;
const isDecibels = (v: unknown): v is number | null =>
  v === null || Number.isFinite(v);
const isVerdict = (v: unknown): v is PackageStretch["verdict"] =>
  v === null || PACKAGE_VERDICTS.some((verdict) => verdict === v);

function stretchOf(
  value: unknown,
  at: string,
  version: PackageManifest["version"],
): PackageStretch {
  const s = fieldsOf(value, at);
  const fromM = checked(s.fromM, isMetres, `${at}.fromM`);
  const pastStart = (v: unknown): v is number => isMetres(v) && v >= fromM;
  const number = checked(s.number, isFromOne, `${at}.number`);
  // The stretch's own file or none: any other would show another place.
  const isOwnFile = (v: unknown): v is string | null =>
    v === null ||
    v === stretchPath(number) ||
    (version >= PACKAGE_VERSIONS.spz && v === stretchPath(number, "spz"));
  // Damaged ones are left out: the splat, hours of training, is good.
  const measurements = measurementsIn(s.measurements) ?? [];
  return {
    number,
    fromM,
    toM: checked(s.toM, pastStart, `${at}.toM`),
    photos: checked(s.photos, isCount, `${at}.photos`),
    attempts: checked(s.attempts, isFromOne, `${at}.attempts`),
    verdict: checked(s.verdict, isVerdict, `${at}.verdict`),
    marked: checked(s.marked, isBoolean, `${at}.marked`),
    reasons: checked(s.reasons, isTexts, `${at}.reasons`),
    atCameraDb: checked(s.atCameraDb, isDecibels, `${at}.atCameraDb`),
    heldOutDb: checked(s.heldOutDb, isDecibels, `${at}.heldOutDb`),
    ...(s.version === "first" || s.version === "sharper"
      ? { version: s.version }
      : {}),
    ...(s.positions === "recorded" || s.positions === "corrected"
      ? { positions: s.positions }
      : {}),
    splat: checked(s.splat, isOwnFile, `${at}.splat`),
    ...(measurements.length > 0 ? { measurements } : {}),
  };
}

function walkOf(value: unknown): PackageManifest["walk"] {
  if (value === null) return null;
  const w = fieldsOf(value, "walk");
  return {
    photos: checked(w.photos, isCount, "walk.photos"),
    lengthM: checked(w.lengthM, isMetres, "walk.lengthM"),
    photoWidth: checked(w.photoWidth, isCount, "walk.photoWidth"),
    photoHeight: checked(w.photoHeight, isCount, "walk.photoHeight"),
  };
}

function stretchesOf(
  value: unknown,
  version: PackageManifest["version"],
): PackageStretch[] {
  if (!Array.isArray(value)) throw new FieldError("stretches");
  const stretches = value.map((s, i) =>
    stretchOf(s, `stretches[${String(i)}]`, version),
  );
  const seen = new Set<number>();
  stretches.forEach(({ number }, i) => {
    // A stretch is asked for by its number.
    if (seen.has(number)) {
      throw new FieldError(`stretches[${String(i)}].number`);
    }
    seen.add(number);
  });
  return stretches;
}

type Line = Pick<Package, "lineDamaged"> & { readonly line: WalkedLine | null };

/** The line of a file of this version. A damaged one is left out whole and
 *  does not refuse the file: the splats, hours of training, are good. */
function lineOf(value: unknown, version: number): Line {
  // Version 0 had none.
  if (version === 0 || value === null)
    return { line: null, lineDamaged: false };
  if (!isWalkedLine(value)) return { line: null, lineDamaged: true };
  const line = value.map((piece) =>
    piece.map(({ atM, position, look }) => ({ atM, position, look })),
  );
  return { line, lineDamaged: false };
}

type Package = Pick<
  Extract<SplatPackageRead, { kind: "read" }>,
  "manifest" | "lineDamaged"
>;

/** Whether this page reads files of `version`. */
const isKnown = (version: number): version is PackageManifest["version"] =>
  version <= NEWEST_PACKAGE_VERSION;

/** The manifest, every field checked. Throws a {@link FieldError}, or a
 *  {@link PackageRefused} for a file that is whole but not for a viewer. */
function packageOf(value: unknown): Package {
  const m = fieldsOf(value, "manifest");
  if (m.format !== PACKAGE_FORMAT) throw new FieldError("format");
  // Judged first: a later version may have changed any other field. An
  // earlier one is not "newer": the fields below judge it.
  const version = checked(m.version, isCount, "version");
  if (!isKnown(version)) {
    return refuse(
      "newer-version",
      "This splat file was saved by a newer version of the splat trainer than this page can read.",
    );
  }
  const trainer = checked(m.trainer, isString, "trainer");
  if (checked(m.placeholder, isBoolean, "placeholder") || trainer !== "gpu") {
    refuse(
      "practice",
      "This file comes from a practice run, so there is no splat in it.",
    );
  }
  const { line, lineDamaged } = lineOf(m.line, version);
  const manifest: PackageManifest = {
    format: PACKAGE_FORMAT,
    version,
    trainer: "gpu",
    placeholder: false,
    ...(m.note === undefined
      ? {}
      : { note: checked(m.note, isString, "note") }),
    walk: walkOf(m.walk),
    line,
    stretches: stretchesOf(m.stretches, version),
  };
  return { manifest, lineDamaged };
}

const parsed = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    throw new FieldError("manifest");
  }
};

/** Whether the zip holds `name` more than once: which of the entries a
 *  reader gets is then chance. */
const isAmbiguous = (names: readonly string[], name: string): boolean =>
  names.indexOf(name) !== names.lastIndexOf(name);

/** Refuses a package of which no stretch has a splat that `holds` finds. */
function refuseWithoutSplat(
  { manifest }: Package,
  holds: (stretch: PackageStretch & { readonly splat: string }) => boolean,
): void {
  const any = manifest.stretches.some(
    ({ splat, ...rest }) => splat !== null && holds({ ...rest, splat }),
  );
  if (!any) refuse("no-splat", "This file has no finished splat in it.");
}

/** The manifest of the zip in `file`, with at least one stretch whose
 *  splat the zip holds. */
function openManifest(file: Blob): Promise<Package> {
  return withZipBlobDirectory(file, async (zip) => {
    if (!zip.names.includes(PACKAGE_MANIFEST)) {
      refuse(
        "no-manifest",
        "This zip was not saved by the splat trainer: it has no splat-package.json.",
      );
    }
    if (isAmbiguous(zip.names, PACKAGE_MANIFEST)) {
      throw new FieldError("manifest");
    }
    const blob = await zip
      .read(PACKAGE_MANIFEST, DEFAULT_ARCHIVE_LIMITS.maxTextEntryBytes)
      .catch((error: unknown) => {
        if (isReadFault(error)) throw error;
        // The zip lists it, but its bytes do not unpack.
        throw new FieldError("manifest");
      });
    const found = packageOf(parsed(await blob.text()));
    refuseWithoutSplat(found, ({ splat }) => zip.names.includes(splat));
    return found;
  });
}

/** An error about the file or its size, not about what the zip says. */
const isReadFault = (error: unknown): boolean =>
  error instanceof ArchiveLimitError || error instanceof DOMException;

function refusalFor(error: unknown): SplatRefusal<PackageRefusalKind> {
  if (error instanceof PackageRefused) return error.refusal;
  if (error instanceof FieldError) {
    return {
      kind: "bad-manifest",
      sentence:
        "This splat file is damaged: its list of stretches cannot be read.",
      field: error.field,
    };
  }
  if (error instanceof ArchiveLimitError) {
    return { kind: "too-large", sentence: error.message };
  }
  if (error instanceof DOMException) return UNREADABLE;
  return NOT_A_ZIP;
}

/** What a splat needs beside `readPly`'s own four: colour, size and turn. */
const SPLAT_FIELDS = [
  ...["f_dc_0", "f_dc_1", "f_dc_2", "scale_0", "scale_1", "scale_2"],
  ...["rot_0", "rot_1", "rot_2", "rot_3"],
];

const holdsSplats = (view: PlyView): boolean => {
  const lines = view.header.split("\n");
  return SPLAT_FIELDS.every((name) => lines.includes(`property float ${name}`));
};

/** Where a splat's splats are, whatever its file was. */
type Places = Pick<PlyView, "count" | "positions" | "opacities">;

const solidOf = ({ count, positions, opacities }: Places): Vector3[] => {
  const step = Math.max(1, Math.ceil(count / MOST_SOLID));
  return positions.filter(
    (p, i) =>
      i % step === 0 && (opacities[i] ?? 0) > SOLID && p.every(Number.isFinite),
  );
};

/** The splat in `ply`. Throws for one that is not what the format says. */
export function splatOf(ply: ArrayBuffer): StretchSplat & {
  readonly kind: "read";
} {
  const view = readPly(ply);
  const bounds = splatBounds(view.positions);
  if (bounds === null || !holdsSplats(view)) {
    throw new Error("The PLY holds no splat to draw.");
  }
  const splat = { bytes: ply, splats: view.count, bounds };
  return { kind: "read", ...splat, solid: solidOf(view) };
}

/** The splats an SPZ says it holds. Throws for a file that is none. */
function spzCount(spz: ArrayBuffer): number {
  const head = new DataView(spz);
  // "NGSP" and the version that is written; the older ones are packed whole.
  if (head.getUint32(0, true) !== 0x5053474e || head.getUint32(4, true) !== 4) {
    throw new Error("This is not an SPZ of version 4.");
  }
  const count = head.getUint32(8, true);
  if (count > MOST_SPLATS) throw new Error("The SPZ claims too many splats.");
  return count;
}

async function spzSplatOf(
  spz: ArrayBuffer,
  decode: DecodeSplat,
): Promise<StretchRead> {
  const count = spzCount(spz);
  const { splats, positions, opacities } = await decode(spz);
  const bounds = splatBounds(positions);
  if (bounds === null || positions.length !== count) {
    throw new Error("The SPZ does not hold the splats it lists.");
  }
  return {
    ...{ kind: "read", bytes: spz, decoded: splats, splats: count, bounds },
    solid: solidOf({ count, positions, opacities }),
  };
}

type StretchFault = [kind: StretchRefusalKind, what: string];
const NO_SPLAT: StretchFault = [
  "stretch-missing",
  "has no splat in this file.",
];
const NO_MEMORY: StretchFault = [
  "no-memory",
  "cannot be opened: there is not enough memory for it.",
];
const NO_READER: StretchFault = [
  "no-reader",
  "cannot be opened: what reads it did not start.",
];
const NOT_READABLE: StretchFault = [
  "stretch-unreadable",
  "is damaged and cannot be read.",
];

const refusedStretch = (
  number: number,
  ...[kind, what]: StretchFault
): StretchRead => ({
  kind: "refused",
  refusal: { kind, sentence: `Stretch ${String(number)} ${what}` },
});

/** Fetches what reads an SPZ. Rejects where it does not start. */
export type SpzDecoder = () => Promise<DecodeSplat>;
/** The renderer's: a page that shows splats needs it in any case. */
const ofTheRenderer: SpzDecoder = async () =>
  (await import("./splat-layer.js")).splatDecoder();

async function readStretchOf(
  file: Blob,
  { number, splat }: PackageStretch,
  spzDecoder: SpzDecoder,
): Promise<StretchRead> {
  const refused = (...fault: StretchFault): StretchRead =>
    refusedStretch(number, ...fault);
  if (splat === null) {
    return refused(...NO_SPLAT);
  }
  try {
    return await withZipBlobDirectory(file, async (zip) => {
      if (!zip.names.includes(splat)) {
        return refused(...NO_SPLAT);
      }
      if (isAmbiguous(zip.names, splat)) {
        return refused(
          "stretch-unreadable",
          "is damaged: this file holds it more than once.",
        );
      }
      const unpacked = await zip.read(splat);
      // Whole and unpacked by now, so what can still fail is making room.
      const bytes = await unpacked.arrayBuffer().catch(() => null);
      if (bytes === null) {
        return refused(...NO_MEMORY);
      }
      if (splat !== stretchPath(number, "spz")) return splatOf(bytes);
      const decode = await spzDecoder().catch(() => null);
      return decode === null
        ? refused(...NO_READER)
        : spzSplatOf(bytes, decode);
    });
  } catch (error) {
    if (error instanceof DOMException) {
      return { kind: "refused", refusal: UNREADABLE };
    }
    return error instanceof ArchiveLimitError
      ? refused("too-large", "is too large to open here.")
      : refused(...NOT_READABLE);
  }
}

/** Opens `file`. Never rejects: what is wrong with it is the refusal. */
export async function readSplatPackage(
  file: Blob,
  spzDecoder: SpzDecoder = ofTheRenderer,
): Promise<SplatPackageRead> {
  let found: Package;
  try {
    found = await openManifest(file);
  } catch (error) {
    const refusal = refusalFor(error);
    return {
      kind: "refused",
      refusal:
        refusal === NOT_A_ZIP && (await startsAsZip(file)) ? CUT_OFF : refusal,
    };
  }
  return openedPackage(found, (stretch) =>
    readStretchOf(file, stretch, spzDecoder),
  );
}

/** Whether the file begins with a zip's first entry. */
export async function startsAsZip(file: Blob): Promise<boolean> {
  const head = await file
    .slice(0, 4)
    .text()
    .catch(() => "");
  return head === "PK\u0003\u0004";
}

const openedPackage = (
  found: Package,
  read: (stretch: PackageStretch) => Promise<StretchRead>,
): SplatPackageRead => ({
  kind: "read",
  ...found,
  readStretch: async (number) => {
    const stretch = found.manifest.stretches.find((s) => s.number === number);
    if (stretch === undefined) {
      throw new RangeError(`The package has no stretch ${String(number)}`);
    }
    return read(stretch);
  },
});

/** A package's parts, as a page that made them has them. */
export interface SplatParts {
  /** What `splat-package.json` would say; not trusted. */
  readonly manifest: unknown;
  /** Each stretch's PLY, by the stretch's number. */
  readonly splats: ReadonlyMap<number, Blob>;
}

/** Opens a package that was never packed, under the rules of a file: a zip
 *  would be a second copy of every stretch. */
export function openSplatParts(parts: SplatParts): SplatPackageRead {
  const { splats } = parts;
  let found: Package;
  try {
    found = packageOf(parts.manifest);
    refuseWithoutSplat(found, ({ number }) => splats.has(number));
  } catch (error) {
    return { kind: "refused", refusal: refusalFor(error) };
  }
  return openedPackage(found, async ({ number, splat }) => {
    const ply = splat === null ? undefined : splats.get(number);
    if (ply === undefined) return refusedStretch(number, ...NO_SPLAT);
    const bytes = await ply.arrayBuffer().catch(() => null);
    if (bytes === null) return refusedStretch(number, ...NO_MEMORY);
    try {
      return splatOf(bytes);
    } catch {
      return refusedStretch(number, ...NOT_READABLE);
    }
  });
}
