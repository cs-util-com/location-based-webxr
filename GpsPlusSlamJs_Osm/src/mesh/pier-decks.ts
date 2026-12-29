/**
 * Wooden decks for jetties and piers, also for those the map knows only as a
 * line: planks across the way, dark gaps between them, and posts down into the
 * water. Near the camera only; farther out the paint of the ground stands in.
 *
 * @see pier-decks.ts.md
 */

import type { LatLng, OsmFeature, OsmTags } from "../model/osm-feature.js";
import { featureKey } from "../model/osm-feature.js";
import { isBelowSurface } from "../model/below-surface.js";
import { parseLengthMetres } from "./building-heights.js";
import type { EnuFrame, EnuPoint } from "./enu.js";
import type { Rgb } from "./feature-colours.js";
import { enuPolygons, polygonAreaM2, type EnuBox } from "./ground-tint.js";
import {
  isInBox,
  shade,
  WIDEST_DETAIL_M,
  type NearDetailBuilder,
  type Point3,
} from "./near-details.js";
import { clipHalf } from "./pedestrian-areas.js";
import { dedupe } from "./roads.js";
import { fitRect } from "./sports-marks.js";
import { unit } from "./stable-jitter.js";
import { walkLine } from "./stair-steps.js";
import { triangulate } from "./triangulate.js";

/** How far decks are seen, metres. */
const DECKS_REACH_M = 200;
/** The width of a jetty mapped as a line, metres. */
const LINE_WIDTH_M = 2;
/** A deck this far over the ground or water at it, metres. */
const DECK_M = 0.45;
const FLOATING_DECK_M = 0.3;
/** One board, and the board's thickness at the edge, metres. */
const BOARD_M = 1.6;
const EDGE_M = 0.18;
/** The distance of the posts, and how far they stand up, metres. */
const POST_EVERY_M = 8;
const POST_UP_M = 0.35;
/** Posts reach this far under the water, metres. */
const POST_DOWN_M = 0.8;
/** An area wider than this is a quay or a built pier, not a wooden deck. */
const WOODEN_UP_TO_M = 8;

const WOOD_RGB: Rgb = 0xb09a7c;
const POST_RGB: Rgb = 0x6d5b45;

/** The surfaces that are no wood, and their colour. */
const OTHER_DECKS: ReadonlyMap<string, Rgb> = new Map([
  ["metal", 0x9ea3a6],
  ["metal_grid", 0x8f9498],
  ["concrete", 0xb4b2ac],
  ["asphalt", 0x9a9ea4],
  ["paved", 0xa8a8a6],
  ["paving_stones", 0xb4aea6],
  ["sett", 0xa8a29a],
]);

export interface PierDecksOptions {
  readonly frame: EnuFrame;
  readonly groundHeightM?: (position: LatLng) => number;
  /** Only piers whose first point lies in it. */
  readonly box: EnuBox;
}

/** One pier's deck while it is drawn. */
interface Deck {
  readonly out: NearDetailBuilder;
  readonly key: string;
  readonly rgb: Rgb;
  readonly groundAt: (p: EnuPoint) => number;
  /** The deck over the water, where no bank lifts it. */
  readonly levelM: number;
}

/** The mean width of a polygon: right for a comb of narrow jetties too. */
function meanWidthM(ring: readonly EnuPoint[], areaM2: number): number {
  const lengthM = ring.reduce((sum, a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    return sum + Math.hypot(b.x - a.x, b.y - a.y);
  }, 0);
  return (2 * areaM2) / lengthM;
}

/** Whether a feature is a pier drawn here: one with a house's tag is a house. */
const isPier = (feature: OsmFeature): boolean =>
  feature.type !== "node" &&
  feature.tags["man_made"] === "pier" &&
  (feature.tags["building"] ?? "no") === "no" &&
  !isBelowSurface(feature);

const deckOverM = (tags: OsmTags): number =>
  tags["floating"] === "yes" ? FLOATING_DECK_M : DECK_M;

/** How wide a pier mapped as a line is, metres. */
const lineWidthM = (tags: OsmTags): number =>
  parseLengthMetres(tags["width"]) || LINE_WIDTH_M;

/** What a pier is drawn from: its areas that are no quay, or else its line. */
function shapeOf(feature: OsmFeature, frame: EnuFrame) {
  const polygons = enuPolygons(feature, frame).filter(isDeckSized);
  const line =
    polygons.length === 0 &&
    feature.type === "way" &&
    lineWidthM(feature.tags) <= WIDEST_DETAIL_M
      ? openLine(feature.geometry.map((p) => frame.toEnu(p)))
      : undefined;
  return {
    polygons,
    line,
    points: line ?? polygons.flatMap(([ring]) => ring ?? []),
  };
}

/** Adds the decks of the piers among `features`; answers how many. */
export function addPierDecks(
  out: NearDetailBuilder,
  features: Iterable<OsmFeature>,
  options: PierDecksOptions,
): number {
  const { frame, box } = options;
  const groundAt = (p: EnuPoint): number => {
    const h = options.groundHeightM?.(frame.toLatLng(p));
    return h !== undefined && Number.isFinite(h) ? h : 0;
  };
  let drawn = 0;
  for (const feature of features) {
    if (!isPier(feature)) continue;
    const { polygons, line, points } = shapeOf(feature, frame);
    const [first] = points;
    if (first === undefined || !isInBox(box, first)) continue;
    const { tags } = feature;
    const deck: Deck = {
      out,
      key: featureKey(feature),
      rgb: OTHER_DECKS.get(tags["surface"] ?? "") ?? WOOD_RGB,
      groundAt,
      levelM: Math.min(...points.map(groundAt)) + deckOverM(tags),
    };
    if (line !== undefined) addLineDeck(deck, line, lineWidthM(tags));
    for (const polygon of polygons) addAreaDeck(deck, polygon);
    drawn += 1;
  }
  return drawn;
}

const isDeckSized = (polygon: readonly (readonly EnuPoint[])[]): boolean => {
  const ring = polygon[0] ?? [];
  return meanWidthM(ring, polygonAreaM2(polygon)) <= WOODEN_UP_TO_M;
};

/** A line's points, or undefined for a ring: a wide pier keeps its paint. */
function openLine(
  points: readonly EnuPoint[],
): readonly EnuPoint[] | undefined {
  const line = dedupe(points);
  const [first, last] = [line[0], line.at(-1)];
  if (first === undefined || last === undefined || line.length < 2) {
    return undefined;
  }
  const isRing = Math.hypot(first.x - last.x, first.y - last.y) < 0.01;
  return isRing ? undefined : line;
}

/** The deck over points: level, and lifted where the bank comes through. */
const deckOver = (deck: Deck, points: readonly EnuPoint[]): number =>
  Math.max(deck.levelM, ...points.map((p) => deck.groundAt(p) + 0.06));

/** Boards differ a little, each the same at every visit. */
const boardTone = ({ key, rgb }: Deck, board: number): Rgb =>
  shade(rgb, 0.9 + 0.2 * unit(`${key}/${board}`, "board"));

/** A post at the deck's edge, from under the water to over the deck. */
function addPost(deck: Deck, p: EnuPoint): void {
  const top = deckOver(deck, [p]) + POST_UP_M;
  const foot = Math.min(deck.groundAt(p), deck.levelM) - POST_DOWN_M;
  const along = { x: 1, y: 0 };
  deck.out.box({ ...p, h: foot }, along, [0.2, 0.2, top - foot], POST_RGB);
}

function addLineDeck(deck: Deck, points: readonly EnuPoint[], widthM: number) {
  const { out } = deck;
  const line = walkLine(points);
  const boards = Math.max(1, Math.round(line.lengthM / BOARD_M));
  const half = widthM / 2;
  const edges = (alongM: number): readonly [EnuPoint, EnuPoint] => {
    const { p, d } = line.at(alongM);
    return [
      { x: p.x - d.y * half, y: p.y + d.x * half },
      { x: p.x + d.y * half, y: p.y - d.x * half },
    ];
  };
  for (let k = 0; k < boards; k += 1) {
    const [l0, r0] = edges((line.lengthM * k) / boards);
    const [l1, r1] = edges((line.lengthM * (k + 1)) / boards);
    const h = deckOver(deck, [l0, r0, l1, r1]);
    out.at(l0, DECKS_REACH_M);
    const ring = [r0, r1, l1, l0];
    out.face(
      ring.map((p) => ({ ...p, h })),
      boardTone(deck, k),
    );
    addEdge(deck, [r0, r1], h);
    addEdge(deck, [l1, l0], h);
    if (k === 0) addEdge(deck, [l0, r0], h);
    if (k === boards - 1) addEdge(deck, [r1, l1], h);
  }
  const posts = Math.max(1, Math.round(line.lengthM / POST_EVERY_M));
  for (let k = 0; k <= posts; k += 1) {
    edges((line.lengthM * k) / posts).forEach((p) => addPost(deck, p));
  }
}

/** The side of a board, `a` to `b` with the outside to the right. */
function addEdge(deck: Deck, [a, b]: readonly [EnuPoint, EnuPoint], h: number) {
  const low = h - EDGE_M;
  const ring: Point3[] = [
    { ...a, h: low },
    { ...b, h: low },
    { ...b, h },
    { ...a, h },
  ];
  deck.out.face(ring, shade(deck.rgb, 0.6));
}

/** An area's deck: its triangles cut into boards across its long side. */
function addAreaDeck(
  deck: Deck,
  polygon: readonly (readonly EnuPoint[])[],
): void {
  const { out } = deck;
  const outer = polygon[0] ?? [];
  const rect = fitRect(outer);
  if (rect === undefined) return;
  const { u } = rect;
  const along = (p: EnuPoint): number => p.x * u.x + p.y * u.y;
  const boardOf = (s: number): number => Math.floor(s / BOARD_M);
  const heights = new Map<number, number>();
  const pieces: { readonly board: number; readonly piece: EnuPoint[] }[] = [];
  const { vertices, indices } = triangulate(polygon.map((ring) => [...ring]));
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const corners = [0, 1, 2].map((k) => vertices[indices[t + k]!]!);
    const spans = corners.map(along);
    const last = boardOf(Math.max(...spans));
    for (let board = boardOf(Math.min(...spans)); board <= last; board += 1) {
      const from = board * BOARD_M;
      const upper = clipHalf(corners, (p) => along(p) - from);
      const piece = clipHalf(upper, (p) => from + BOARD_M - along(p));
      if (piece.length < 3) continue;
      const h = deckOver(deck, piece);
      heights.set(board, Math.max(h, heights.get(board) ?? h));
      pieces.push({ board, piece });
    }
  }
  for (const { board, piece } of pieces) {
    const h = heights.get(board)!;
    out.at(piece[0]!, DECKS_REACH_M);
    const up = turnsLeft(piece) ? piece : [...piece].reverse();
    out.face(
      up.map((p) => ({ ...p, h })),
      boardTone(deck, board),
    );
  }
  polygon.forEach((ring, i) =>
    addRim(deck, ring, i > 0, (p) => heights.get(boardOf(along(p)))),
  );
}

const turnsLeft = (piece: readonly EnuPoint[]): boolean =>
  piece.reduce((sum, a, i) => {
    const b = piece[(i + 1) % piece.length]!;
    return sum + a.x * b.y - b.x * a.y;
  }, 0) > 0;

/** The sides of an area's deck and the posts along them. */
function addRim(
  deck: Deck,
  ring: readonly EnuPoint[],
  isHole: boolean,
  heightAt: (p: EnuPoint) => number | undefined,
): void {
  let sincePost = POST_EVERY_M;
  // The deck lies to the left of an outer ring that turns left, and of a hole
  // that turns right.
  const isOutsideRight = turnsLeft(ring) !== isHole;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const count = Math.ceil(length / BOARD_M);
    const at = (k: number): EnuPoint => ({
      x: a.x + ((b.x - a.x) * k) / count,
      y: a.y + ((b.y - a.y) * k) / count,
    });
    for (let k = 0; k < count; k += 1) {
      const [p, q] = [at(k), at(k + 1)];
      const h = heightAt(at(k + 0.5)) ?? deck.levelM;
      deck.out.at(p, DECKS_REACH_M);
      addEdge(deck, isOutsideRight ? [p, q] : [q, p], h);
      sincePost += length / count;
      if (sincePost < POST_EVERY_M) continue;
      sincePost = 0;
      addPost(deck, p);
    }
  });
}
