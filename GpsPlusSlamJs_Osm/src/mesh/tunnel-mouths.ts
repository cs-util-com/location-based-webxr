/**
 * The mouths of road and rail tunnels.
 *
 * A tunnel is not drawn, so the street into it ended on bare ground. Where the
 * land rises behind the mouth, or a house stands over it, there is a gate: a
 * frame with a dark opening. On flat ground a gate would stand in a field, and
 * the terrain cannot have a hole, so there a dark ramp lies between low walls.
 *
 * @see tunnel-mouths.ts.md
 */

import {
  featureKey,
  type LatLng,
  type OsmFeature,
  type OsmFeatureKey,
} from "../model/osm-feature.js";
import { segmentCrossesRing } from "../spatial/segment-crossing.js";
import { isBridgeWay, isRaised } from "./bridge-decks.js";
import { isPath, nodeKey } from "./bridge-ramps.js";
import {
  boxOf,
  isInside,
  isNear,
  segmentsOf,
  TRACK_WIDTH_M,
  type Outline,
} from "./bridge-surfaces.js";
import { isBuilding } from "./building-heights.js";
import type { EnuFrame, EnuPoint } from "./enu.js";
import type { DeckCorner, HeightAt } from "./ground-for.js";
import { enuPolygons } from "./ground-tint.js";
import { MeshBuilder, type MeshData } from "./mesh-data.js";
import { isRailTrack } from "./rail-tracks.js";
import type { Rgb } from "./feature-colours.js";
import { isRoad, roadWidthM } from "./roads.js";

type Way = Extract<OsmFeature, { type: "way" }>;

/** The dark of an opening, the same by day and by night, in every scheme. */
export const TUNNEL_DARK_RGB: Rgb = 0x15171a;

/** The height of the opening: a truck, or a train with its wire, metres. */
const OPENING_M = 5;
/** Between the way's edge and the frame on each side, metres. */
const VERGE_M = 0.5;
/** How thick the frame is, metres. */
const FRAME_M = 0.8;
/** How far the gate reaches into the hill, metres. */
export const GATE_DEPTH_M = 4;
/** The land has to rise this much within `RISE_WITHIN_M` for a gate, metres. */
const LEAST_RISE_M = 2.5;
const RISE_WITHIN_M = 20;
/** The dark ramp on flat ground, metres. */
const RAMP_M = 10;
/** A tunnel shorter than this has no mouths, metres. */
const LEAST_TUNNEL_M = 10;
/** The low walls along it, metres. */
const WALL_M = 1;
/** The ramp over the ground, above every road and its markings, metres. */
const RAMP_LIFT_M = 0.2;
/** What meets the tunnel at its mouth, this near, is not over it, metres. */
const AT_MOUTH_M = 0.5;
/** How far all of it goes into the ground, whose mesh is coarser, metres. */
const SINK_M = 0.5;
/** A ramp with the wall at its far end, metres. */
const RAMP_LENGTH_M = RAMP_M + FRAME_M / 2;

export interface TunnelMouth {
  /** The tunnel's way. */
  readonly feature: OsmFeatureKey;
  readonly frame: MeshData;
  readonly dark: MeshData;
}

/** The tags that put a way under the ground. */
const BELOW = new Set(["tunnel", "layer", "level", "location"]);

/** Whether it is a road for more than people on foot or a cycle. */
const isStreet = (way: Way): boolean =>
  isRoad(way) && !isPath(way) && way.tags["highway"] !== "steps";

/** The kind of a way that has mouths, asked as if it ran over the ground. */
function kindOf(way: Way): "road" | "track" | undefined {
  const tags = Object.fromEntries(
    Object.entries(way.tags).filter(([key]) => !BELOW.has(key)),
  );
  const above: Way = { ...way, tags };
  if (isRailTrack(above)) return "track";
  return isStreet(above) ? "road" : undefined;
}

/** A place in a mouth: metres into the tunnel, to the left, and up. */
type Place = readonly [into: number, left: number, up: number];

/** Builds upright and level faces in a mouth's own directions. */
function mouthBuilder(
  at: EnuPoint,
  into: EnuPoint,
  ground: number,
  /** Metres the ground rises per metre into the tunnel. */
  slope: number,
) {
  const builder = new MeshBuilder();
  const cornerOf = ([forward, left, up]: Place): DeckCorner => ({
    x: at.x + into.x * forward - into.y * left,
    y: at.y + into.y * forward + into.x * left,
    height: ground + forward * slope + up,
  });
  return {
    build: () => builder.build(),
    /** A face through four corners in a row, seen from the side of `towards`. */
    face(places: readonly [Place, Place, Place, Place], towards: Place): void {
      const [e, n] = [
        into.x * towards[0] - into.y * towards[1],
        into.y * towards[0] + into.x * towards[1],
      ];
      const corners = places.map(cornerOf);
      const [a, b, c] = corners as [DeckCorner, DeckCorner, DeckCorner];
      const [u, v] = [b, c].map((p) => [p.x - a.x, p.y - a.y, p.height - a.height]) as [number[], number[]]; // prettier-ignore
      const normalUp =
        (u[1]! * v[2]! - u[2]! * v[1]!) * e +
        (u[2]! * v[0]! - u[0]! * v[2]!) * n +
        (u[0]! * v[1]! - u[1]! * v[0]!) * towards[2];
      // CLOCKWISE as seen: `MeshBuilder` reflects north onto -z.
      if (normalUp > 0) corners.reverse();
      const [p, q, r, s] = corners.map((k) =>
        builder.vertex(k.x, k.height, k.y, e, towards[2], n),
      ) as [number, number, number, number];
      builder.triangle(p, q, r);
      builder.triangle(p, r, s);
    },
  };
}

const BACK: Place = [-1, 0, 0];
const FRONT: Place = [1, 0, 0];
const UP: Place = [0, 0, 1];

type Mouth = (
  build: () => ReturnType<typeof mouthBuilder>,
  half: number,
) => Pick<TunnelMouth, "frame" | "dark">;

/** A frame of two posts and a beam, its opening dark. */
const gate: Mouth = (build, half) => {
  const [frame, dark] = [build(), build()];
  const outer = half + FRAME_M;
  const top = OPENING_M + FRAME_M;
  const upright = (
    from: number,
    to: number,
    low: number,
    high: number,
  ): readonly [Place, Place, Place, Place] => [
    [0, from, low],
    [0, to, low],
    [0, to, high],
    [0, from, high],
  ];
  dark.face(upright(-half, half, -SINK_M, OPENING_M), BACK);
  frame.face(upright(-outer, -half, -SINK_M, top), BACK);
  frame.face(upright(half, outer, -SINK_M, top), BACK);
  frame.face(upright(-half, half, OPENING_M, top), BACK);
  for (const side of [-outer, outer]) {
    frame.face(
      [
        [0, side, -SINK_M],
        [GATE_DEPTH_M, side, -SINK_M],
        [GATE_DEPTH_M, side, top],
        [0, side, top],
      ],
      [0, Math.sign(side), 0],
    );
  }
  frame.face(
    [
      [0, -outer, top],
      [0, outer, top],
      [GATE_DEPTH_M, outer, top],
      [GATE_DEPTH_M, -outer, top],
    ],
    UP,
  );
  // SEEN FROM THE HILL where that is lower than the gate.
  frame.face(
    [
      [GATE_DEPTH_M, -outer, -SINK_M],
      [GATE_DEPTH_M, outer, -SINK_M],
      [GATE_DEPTH_M, outer, top],
      [GATE_DEPTH_M, -outer, top],
    ],
    FRONT,
  );
  return { frame: frame.build(), dark: dark.build() };
};

/** A dark patch on the ground, walled on three sides. */
const ramp: Mouth = (build, half) => {
  const [frame, dark] = [build(), build()];
  dark.face(
    [
      [0, -half, RAMP_LIFT_M],
      [0, half, RAMP_LIFT_M],
      [RAMP_M, half, RAMP_LIFT_M],
      [RAMP_M, -half, RAMP_LIFT_M],
    ],
    UP,
  );
  const outer = half + FRAME_M / 2;
  /** A low wall between two corners of its footprint. */
  const wall = (x0: number, y0: number, x1: number, y1: number): void => {
    const side = (a: Place, b: Place, towards: Place) =>
      frame.face([a, b, [b[0], b[1], WALL_M], [a[0], a[1], WALL_M]], towards);
    side([x0, y0, -SINK_M], [x0, y1, -SINK_M], BACK);
    side([x1, y0, -SINK_M], [x1, y1, -SINK_M], FRONT);
    side([x0, y0, -SINK_M], [x1, y0, -SINK_M], [0, -1, 0]);
    side([x0, y1, -SINK_M], [x1, y1, -SINK_M], [0, 1, 0]);
    frame.face(
      [
        [x0, y0, WALL_M],
        [x1, y0, WALL_M],
        [x1, y1, WALL_M],
        [x0, y1, WALL_M],
      ],
      UP,
    );
  };
  wall(0, -outer, RAMP_M, -half);
  wall(0, half, RAMP_M, outer);
  wall(RAMP_M, -outer, RAMP_LENGTH_M, outer);
  return { frame: frame.build(), dark: dark.build() };
};

/** An end of a road's or track's tunnel. */
export interface TunnelEnd {
  readonly at: EnuPoint;
  /** The direction from there into it, a unit vector. */
  readonly into: EnuPoint;
  /** From the middle to the outer edge of its frame, metres. */
  readonly halfM: number;
}

/** Every end of the tunnels among `features` that can have a mouth. */
export function tunnelEnds(
  features: Iterable<OsmFeature>,
  frame: EnuFrame,
): TunnelEnd[] {
  return tunnelsAmong(features).flatMap((tunnel) => {
    const halfM = openingHalfM(tunnel) + FRAME_M;
    return endsOf(tunnel, frame).ends.map(({ at, into }) => ({
      at,
      into,
      halfM,
    }));
  });
}

const tunnelsAmong = (features: Iterable<OsmFeature>): Way[] =>
  [...features].filter(
    (feature): feature is Way =>
      feature.type === "way" &&
      feature.tags["tunnel"] === "yes" &&
      kindOf(feature) !== undefined,
  );

/** From the middle of a road or track to its edge, metres. */
const halfWidthM = (way: Way): number =>
  (kindOf(way) === "road" ? roadWidthM(way.tags) : TRACK_WIDTH_M) / 2;

/** From the middle of a tunnel's opening to its side, metres. */
const openingHalfM = (tunnel: Way): number => halfWidthM(tunnel) + VERGE_M;

/** Where each end of a way lies, and the direction from there into it. */
function endsOf(way: Way, frame: EnuFrame) {
  const line = way.geometry.map((position) => frame.toEnu(position));
  const lengthM = line
    .slice(1)
    .reduce((sum, b, i) => sum + Math.hypot(b.x - line[i]!.x, b.y - line[i]!.y), 0); // prettier-ignore
  const end = (i: number, next: number) => {
    const [at, to] = [line[i]!, line[next]!];
    const length = Math.hypot(to.x - at.x, to.y - at.y);
    return {
      position: way.geometry[i]!,
      at,
      into: { x: (to.x - at.x) / length, y: (to.y - at.y) / length },
    };
  };
  const last = line.length - 1;
  // NO DIRECTION where two nodes lie on each other.
  const ends = last < 1 ? [] : [end(0, 1), end(last, last - 1)];
  return { lengthM, ends: ends.filter(({ into }) => Number.isFinite(into.x)) };
}

/** A place `into` metres into a tunnel from its end, and `left` beside it. */
const placeIn = (
  { at, into }: Pick<TunnelEnd, "at" | "into">,
  forward: number,
  left = 0,
): EnuPoint => ({
  x: at.x + into.x * forward - into.y * left,
  y: at.y + into.y * forward + into.x * left,
});

/**
 * Whether a road or track on the ground runs where a ramp would lie. BY ITS
 * MIDDLE: many a street runs close beside a real ramp, and most widths are
 * guessed. Only at the far end its edge counts, where a wall stands across.
 */
function streetsOnGround(
  features: Iterable<OsmFeature>,
  frame: EnuFrame,
): (end: Pick<TunnelEnd, "at" | "into">, outerM: number) => boolean {
  const streets = [...features]
    .filter(
      (feature): feature is Way =>
        feature.type === "way" &&
        (isStreet(feature) || isRailTrack(feature)) &&
        !isRaised(feature.tags) &&
        !isBridgeWay(feature),
    )
    .map((way) => {
      const line = way.geometry.map((position) => frame.toEnu(position));
      return { line, half: halfWidthM(way) };
    })
    .filter(({ line }) => line.length > 1)
    .map((street) => ({ ...street, box: boxOf(street.line) }));
  return (end, outerM) =>
    streets.some(({ line, half, box }) => {
      const far = RAMP_LENGTH_M + half;
      if (!isNear({ box }, end.at, far + outerM)) return false;
      const ring = [
        placeIn(end, AT_MOUTH_M, -outerM),
        placeIn(end, AT_MOUTH_M, outerM),
        placeIn(end, far, outerM),
        placeIn(end, far, -outerM),
      ];
      return segmentsOf(line).some(([a, b]) => segmentCrossesRing(a, b, ring));
    });
}

/**
 * The mouths of the tunnels among `features`: at every end of a road's or a
 * track's tunnel where one of the same kind goes on over the ground. None on a
 * city without heights. `beyond`: what else runs over them.
 */
export function buildTunnelMouths(
  features: Iterable<OsmFeature>,
  {
    frame,
    groundHeightM,
  }: { readonly frame: EnuFrame; readonly groundHeightM?: HeightAt },
  beyond: Iterable<OsmFeature> = [],
): TunnelMouth[] {
  // AS WITH BRIDGES: without heights nothing says which of the two it is.
  if (groundHeightM === undefined) return [];
  const all = [...features];
  const tunnels = tunnelsAmong(all);
  if (tunnels.length === 0) return [];
  const open = new Set<string>();
  const key = (kind: string | undefined, p: LatLng) => `${kind}/${nodeKey(p)}`;
  for (const feature of all) {
    if (feature.type !== "way") continue;
    if (!isRoad(feature) && !isRailTrack(feature)) continue;
    const kind = kindOf(feature);
    for (const position of feature.geometry) open.add(key(kind, position));
  }
  /** Whether a house stands over a point; the houses are read on first use. */
  let houses: Outline[] | undefined;
  const isUnderHouse = (p: EnuPoint): boolean => {
    houses ??= all
      .filter(isBuilding)
      .flatMap((one) => enuPolygons(one, frame))
      .map((rings) => ({ rings, box: boxOf(rings[0]!) }));
    return houses.some((one) => isNear(one, p, 0) && isInside(one.rings, p));
  };

  const isUnderStreet = streetsOnGround([...all, ...beyond], frame);

  return tunnels.flatMap((tunnel): TunnelMouth[] => {
    const kind = kindOf(tunnel);
    const { lengthM, ends } = endsOf(tunnel, frame);
    if (lengthM < LEAST_TUNNEL_M) return [];
    const isOpen = (position: LatLng) => open.has(key(kind, position));
    const isForTwo =
      lengthM >= 2 * RAMP_LENGTH_M ||
      !ends.every(({ position }) => isOpen(position));
    return ends.flatMap(({ position, at, into }): TunnelMouth[] => {
      const ground = groundHeightM(position);
      if (!isOpen(position) || !Number.isFinite(ground)) return [];
      const inside = (metres: number) => placeIn({ at, into }, metres);
      const rises = [0.5, 0.75, 1].some(
        (part) =>
          groundHeightM(frame.toLatLng(inside(part * RISE_WITHIN_M))) >
          ground + LEAST_RISE_M,
      );
      const isGate = rises || isUnderHouse(inside(GATE_DEPTH_M));
      const half = openingHalfM(tunnel);
      const hasRoom = (): boolean =>
        isForTwo && !isUnderStreet({ at, into }, half + FRAME_M / 2);
      if (!isGate && !hasRoom()) return [];
      const end = groundHeightM(frame.toLatLng(inside(RAMP_M)));
      // A GATE STANDS UPRIGHT, a ramp lies on its ground.
      const slope = isGate || !Number.isFinite(end) ? 0 : (end - ground) / RAMP_M; // prettier-ignore
      const build = () => mouthBuilder(at, into, ground, slope);
      return [
        {
          feature: featureKey(tunnel),
          ...(isGate ? gate : ramp)(build, half),
        },
      ];
    });
  });
}
