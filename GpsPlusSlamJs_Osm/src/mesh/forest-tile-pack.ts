/**
 * The packed forest tree: 16 bytes, four 32-bit words, read on the GPU as one
 * `uvec4` integer attribute.
 *
 * WHY ONE INTEGER RECORD. three.js turns each typed view over a buffer into
 * its own GL buffer with the full stride, so a mixed Int16 / Float32 / Uint8
 * interleave would upload about three times the bytes. One `Uint32Array`,
 * unpacked with bit operations in GLSL ES 3.00, uploads 16 bytes a tree and
 * nothing else; a forest of 100 000 trees is 1.6 MB.
 *
 * THE LAYOUT (word, bits):
 *
 * - word 0: x (bits 0-15) and y (bits 16-31), signed centimetres east and
 *   north of the tile's centre in the tile's own equirectangular frame;
 * - word 1: the ground height in the consumer's datum, raw Float32 bits;
 * - word 2: height in decimetres (0-7), crown width in 5 cm steps (8-15),
 *   kind (16-23: bit 0 needle, bits 1-2 the source), colour seed (24-31);
 * - word 3: yaw in 1/256 turns (0-7), rank (8-15), dither seed (16-23),
 *   batch slot (24-31).
 *
 * Nothing here depends on a scene frame: the transform from the tile frame
 * into a scene frame is computed per frame origin (`forestTileTransform`).
 *
 * @see forest-tile-pack.ts.md
 */

/** Bytes of one packed tree. */
export const FOREST_TREE_BYTES = 16;
/** 32-bit words of one packed tree. */
export const FOREST_TREE_WORDS = 4;
/** The largest offset from the tile centre a record holds, metres. */
export const FOREST_MAX_OFFSET_M = 327.67;
/** The tallest tree a record holds, metres (255 decimetres). */
export const FOREST_MAX_HEIGHT_M = 25.5;
/** The widest crown a record holds, metres (255 steps of 5 cm). */
export const FOREST_MAX_WIDTH_M = 12.75;

/** A tree's form: a broadleaf crown or a conifer cone. */
export type ForestLeaf = "broad" | "needle";
/** What implied the tree. `hedge` is reserved for invented hedgerows. */
export type ForestSource = "wood" | "orchard" | "row" | "hedge";

const SOURCES: readonly ForestSource[] = ["wood", "orchard", "row", "hedge"];
const TURN = 2 * Math.PI;

/** One tree as the record holds it; positions in the tile's frame. */
export interface ForestTreeFields {
  /** Metres east of the tile centre. */
  readonly x: number;
  /** Metres north of the tile centre. */
  readonly y: number;
  /** Ground height under the tree, the consumer's datum, metres. */
  readonly groundM: number;
  readonly heightM: number;
  /** Crown width (a cone's base, a broadleaf crown's diameter), metres. */
  readonly widthM: number;
  readonly leaf: ForestLeaf;
  readonly source: ForestSource;
  /** 0-255: picks the tree's tone from the scheme's tone list. */
  readonly colourSeed: number;
  /** Radians; stored in 1/256 turns. */
  readonly yawRad: number;
  /** 0-255: lower ranks are drawn first when the forest is thinned. */
  readonly rank: number;
  /** 0-255: where in the near/stand-in hand-off band the tree switches. */
  readonly dither: number;
  /** 0-255: the tile's index in its stand-in batch, written on the page. */
  readonly slot: number;
}

/** A packed list of trees and how many were clamped to the record's range. */
export interface PackedForestTrees {
  readonly words: Uint32Array;
  /** Trees whose height or width was over the record's maximum. */
  readonly clamped: number;
}

const floatBits = new Float32Array(1);
const uintBits = new Uint32Array(floatBits.buffer);

/**
 * `trees` packed in order. RangeError for a position past
 * `FOREST_MAX_OFFSET_M`, a non-finite number, a negative size, a byte field
 * that is not a whole number in 0-255, or an unknown leaf or source.
 */
export function packForestTrees(
  trees: readonly ForestTreeFields[],
): PackedForestTrees {
  const words = new Uint32Array(trees.length * FOREST_TREE_WORDS);
  let clamped = 0;
  trees.forEach((tree, k) => {
    if (writeForestTree(words, k, tree)) clamped++;
  });
  return { words, clamped };
}

/**
 * Writes one tree into `words` at record `index`; true when its height or
 * width was clamped. The same checks as `packForestTrees`.
 */
export function writeForestTree(
  words: Uint32Array,
  index: number,
  tree: ForestTreeFields,
): boolean {
  checkIndex(words, index);
  const xCm = offsetCm(tree.x, "x");
  const yCm = offsetCm(tree.y, "y");
  const ground = Math.fround(tree.groundM);
  if (!Number.isFinite(ground)) {
    throw new RangeError(`groundM must be finite, got ${tree.groundM}`);
  }
  const height = size(tree.heightM, "heightM");
  const width = size(tree.widthM, "widthM");
  const kind = (leafBit(tree.leaf) | (sourceIndex(tree.source) << 1)) & 0xff;
  if (!Number.isFinite(tree.yawRad)) {
    throw new RangeError(`yawRad must be finite, got ${tree.yawRad}`);
  }
  const yaw =
    Math.round(((((tree.yawRad % TURN) + TURN) % TURN) / TURN) * 256) & 0xff;
  // Every check runs before the first store, so a rejected write leaves the
  // record as it was (reheighting rewrites records in place).
  const colourSeed = byte(tree.colourSeed, "colourSeed");
  const rank = byte(tree.rank, "rank");
  const dither = byte(tree.dither, "dither");
  const slot = byte(tree.slot, "slot");
  floatBits[0] = ground;
  const o = index * FOREST_TREE_WORDS;
  words[o] = ((xCm & 0xffff) | ((yCm & 0xffff) << 16)) >>> 0;
  words[o + 1] = uintBits[0]!;
  words[o + 2] =
    (Math.min(255, Math.round(height * 10)) |
      (Math.min(255, Math.round(width * 20)) << 8) |
      (kind << 16) |
      (colourSeed << 24)) >>>
    0;
  words[o + 3] = (yaw | (rank << 8) | (dither << 16) | (slot << 24)) >>> 0;
  return height > FOREST_MAX_HEIGHT_M || width > FOREST_MAX_WIDTH_M;
}

/** The tree at record `index`. RangeError for an index past the end. */
export function decodeForestTree(
  words: Uint32Array,
  index: number,
): ForestTreeFields {
  checkIndex(words, index);
  const o = index * FOREST_TREE_WORDS;
  const w0 = words[o]!;
  const w2 = words[o + 2]!;
  const w3 = words[o + 3]!;
  uintBits[0] = words[o + 1]!;
  const kind = (w2 >>> 16) & 0xff;
  return {
    x: ((w0 << 16) >> 16) / 100,
    y: (w0 >> 16) / 100,
    groundM: floatBits[0]!,
    heightM: (w2 & 0xff) / 10,
    widthM: ((w2 >>> 8) & 0xff) / 20,
    leaf: (kind & 1) === 1 ? "needle" : "broad",
    source: SOURCES[(kind >>> 1) & 3]!,
    colourSeed: w2 >>> 24,
    yawRad: ((w3 & 0xff) / 256) * TURN,
    rank: (w3 >>> 8) & 0xff,
    dither: (w3 >>> 16) & 0xff,
    slot: w3 >>> 24,
  };
}

/** The ground height of record `index`, without decoding the rest. */
export function forestTreeGround(words: Uint32Array, index: number): number {
  checkIndex(words, index);
  uintBits[0] = words[index * FOREST_TREE_WORDS + 1]!;
  return floatBits[0]!;
}

/** Overwrites the ground height of record `index` (a re-height pass). */
export function setForestTreeGround(
  words: Uint32Array,
  index: number,
  groundM: number,
): void {
  checkIndex(words, index);
  const ground = Math.fround(groundM);
  if (!Number.isFinite(ground)) {
    throw new RangeError(`groundM must be finite, got ${groundM}`);
  }
  floatBits[0] = ground;
  words[index * FOREST_TREE_WORDS + 1] = uintBits[0]!;
}

/** The number of trees in `words`. RangeError when it is not whole records. */
export function forestTreeCount(words: Uint32Array): number {
  if (words.length % FOREST_TREE_WORDS !== 0) {
    throw new RangeError(
      `a packed forest holds whole ${FOREST_TREE_WORDS}-word records, got ${words.length} words`,
    );
  }
  return words.length / FOREST_TREE_WORDS;
}

function checkIndex(words: Uint32Array, index: number): void {
  if (
    !Number.isInteger(index) ||
    index < 0 ||
    (index + 1) * FOREST_TREE_WORDS > words.length
  ) {
    throw new RangeError(
      `record ${index} is outside a buffer of ${words.length / FOREST_TREE_WORDS} trees`,
    );
  }
}

function offsetCm(metres: number, name: string): number {
  const cm = Math.round(metres * 100);
  if (!Number.isFinite(cm) || Math.abs(cm) > 32_767) {
    throw new RangeError(
      `${name} must be within ${FOREST_MAX_OFFSET_M} m of the tile centre, got ${metres}`,
    );
  }
  return cm;
}

function size(metres: number, name: string): number {
  if (!(metres >= 0) || !Number.isFinite(metres)) {
    throw new RangeError(`${name} must be zero or more, got ${metres}`);
  }
  return metres;
}

function byte(value: number, name: string): number {
  if (!Number.isInteger(value) || value < 0 || value > 255) {
    throw new RangeError(`${name} must be a whole number 0-255, got ${value}`);
  }
  return value;
}

function leafBit(leaf: ForestLeaf): number {
  if (leaf === "broad") return 0;
  if (leaf === "needle") return 1;
  throw new RangeError(`leaf must be broad or needle, got ${String(leaf)}`);
}

function sourceIndex(source: ForestSource): number {
  const k = SOURCES.indexOf(source);
  if (k < 0) {
    throw new RangeError(
      `source must be one of ${SOURCES.join(", ")}, got ${String(source)}`,
    );
  }
  return k;
}
