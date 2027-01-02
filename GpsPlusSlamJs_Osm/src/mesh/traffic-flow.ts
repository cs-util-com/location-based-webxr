/**
 * The traffic on a network of lanes, a step at a time: cars that keep their
 * distance, stop at red lights, at crossings with people on them and before
 * junctions that are not free, and turn where the map lets them.
 *
 * Pure numbers: no clock of its own, no drawing, the same for the same steps.
 *
 * @see traffic-flow.ts.md
 */

import { mixedBits } from "./stable-jitter.js";
import {
  LANE,
  LANE_END,
  LANE_FIELDS,
  LANE_POINT_FIELDS,
  LINK_FIELDS,
  NODE_FIELDS,
  STOP_FIELDS,
  turnAt,
  type TrafficNetwork,
} from "./traffic-network.js";
import {
  VEHICLE_SIZE_M,
  vehicleFor,
  vehicleNumber,
  type VehicleArea,
  type VehicleKind,
} from "./vehicle-kinds.js";

/**
 * Per vehicle: east, up, minus north, heading, the slopes ahead and to the
 * right, kind, seed (these eight as for a parked car), how much of it is there
 * (0 to 1), 1 while it brakes, and the metres it has gone.
 */
export const MOVING_FIELDS = 11;

/** How far around the eye there is traffic, metres. */
const REACH_M = 370;
/** The most vehicles at once. */
const MOST = 320;
/** Lights go round in this time: two halves, each with amber and a pause, s. */
const ROUND_S = 44;
const GREEN_S = 17;
const AMBER_S = 2.6;
/** Lights of a crossing between junctions: red for so long, seconds. */
const CROSSING_RED_S = 8;
/** People on a crossing without lights, seconds. */
const PEOPLE_S = 4.5;
/** Who has waited so long at a junction is next, seconds. */
const PATIENCE_S = 7;
/** Who is stuck for so long gives up and is taken away, seconds. */
const STUCK_S = 75;
/** Bumper to bumper at rest, metres, and the time kept between, seconds. */
const REST_GAP_M = 1.8;
const HEADWAY_S = 1.25;
const ACCELERATION = 1.6;
const BRAKING = 2.2;
/** Harder than this nobody brakes for a light that just changed. */
const SUDDEN = 3.6;
/** Cars this near to each other's track cannot both cross, metres. */
const TRACKS_APART_M = 2.3;
/** How far a car looks and plans ahead, metres. */
const AHEAD_M = 55;
/** The longest step the cars are moved by, seconds. */
const STEP_S = 0.1;
/** Traffic runs so long before it is first seen, seconds. */
const WARM_UP_S = 14;
const FADE_S = 0.9;
/** Kept free ahead of a car that appears, and behind it, metres. */
const BIRTH_ROOM_M = 13;
/** Comfort in a bend, m/s². */
const SIDEWAYS = 2.4;

/** A line that is driven along: a lane, or the turn between two. */
interface Track {
  readonly number: number;
  /** Per point: metres along, east, up, minus north, slope right. */
  readonly line: Float32Array;
  readonly lengthM: number;
  readonly speed: number;
  /** The speed a bend allows, per point. */
  readonly limits: Float32Array;
  /** The one farthest along is first. */
  readonly cars: Vehicle[];
}
const TRACK_FIELDS = 5;

/** Where a crossing holds the cars of a lane. */
interface Stop {
  readonly atM: number;
  readonly hasLights: boolean;
  readonly crossing: number;
}

interface Vehicle {
  readonly kind: VehicleKind;
  readonly seed: number;
  readonly lengthM: number;
  /** How fast it likes to go, as a share of what is usual. */
  readonly haste: number;
  track: Track;
  /** The tracks behind it that its tail may still be on. */
  behind: Track | undefined;
  route: Track[];
  atM: number;
  speed: number;
  acceleration: number;
  goneM: number;
  shown: number;
  isLeaving: boolean;
  waitedS: number;
  /** The junction it may cross or crosses, its tracks there. */
  junction: number;
  held: readonly Track[];
  draws: number;
}

export interface TrafficFlowOptions {
  readonly area: VehicleArea;
  /** Traffic keeps left. */
  readonly left: boolean;
}

export interface TrafficFlow {
  /** {@link MOVING_FIELDS} numbers for each of the `count` vehicles. */
  readonly vehicles: Float32Array;
  readonly count: number;
  /** Seconds since the traffic began. */
  readonly timeS: number;
  /**
   * Moves the traffic by `seconds` round an eye at `east`, `minusNorth`.
   * `share`: how much of the day's traffic there is, 0 to 1.
   */
  step(
    seconds: number,
    eye: { readonly x: number; readonly z: number },
    share?: number,
  ): void;
}

const chance = (seed: number, draw: number): number =>
  mixedBits(Math.imul(seed | 0, 31) ^ Math.imul(draw + 1, 0x9e37_79b1));

/** What a light shows: to the cars of its first or second half. */
export function lightAt(
  timeS: number,
  junction: number,
  isSecond: boolean,
): "green" | "amber" | "red" {
  const shift = mixedBits(junction * 7919 + 13) * ROUND_S;
  const half = ROUND_S / 2;
  const at = (timeS + shift + (isSecond ? half : 0)) % ROUND_S;
  if (at < GREEN_S) return "green";
  return at < GREEN_S + AMBER_S ? "amber" : "red";
}

/** Whether cars have to wait at a crossing: its light is red, or people walk. */
export function isCrossingTaken(
  timeS: number,
  crossing: number,
  hasLights: boolean,
): boolean {
  const seed = mixedBits(crossing * 104_729 + 7);
  const roundS = hasLights ? 38 : 18 + 20 * seed;
  const at = (timeS + seed * 977) % roundS;
  return at < (hasLights ? CROSSING_RED_S : PEOPLE_S);
}

/** Traffic on `network`; nothing drives before the first step. */
export function createTrafficFlow(
  network: TrafficNetwork,
  options: TrafficFlowOptions,
): TrafficFlow {
  return new Flow(network, options);
}

class Flow implements TrafficFlow {
  readonly vehicles = new Float32Array(MOST * MOVING_FIELDS);
  count = 0;
  timeS = 0;
  private readonly network: TrafficNetwork;
  private readonly options: TrafficFlowOptions;
  private readonly laneCount: number;
  private readonly tracks = new Map<number, Track>();
  private readonly stopsOf = new Map<number, Stop[]>();
  private readonly boxes: Float32Array;
  private cars: Vehicle[] = [];
  private readonly crossing = new Map<number, Vehicle[]>();
  private near: number[] = [];
  private nearAt: { x: number; z: number } | undefined;
  /** Lanes that had their cars since they came near. */
  private filled = new Set<number>();
  private wanted = 0;
  private born = 0;
  private sinceBirthS = 0;
  private owedS = 0;

  constructor(network: TrafficNetwork, options: TrafficFlowOptions) {
    this.network = network;
    this.options = options;
    this.laneCount = network.lanes.length / LANE_FIELDS;
    this.boxes = this.laneBoxes();
    for (let i = 0; i < network.stops.length; i += STOP_FIELDS) {
      const lane = network.stops[i]!;
      const list = this.stopsOf.get(lane) ?? [];
      list.push({
        atM: network.stops[i + 1]!,
        hasLights: network.stops[i + 2] === 1,
        crossing: network.stops[i + 3]!,
      });
      this.stopsOf.set(lane, list);
    }
  }

  step(
    seconds: number,
    eye: { readonly x: number; readonly z: number },
    share = 1,
  ): void {
    if (!(seconds >= 0) || !Number.isFinite(eye.x + eye.z)) return;
    const isFirst = this.nearAt === undefined;
    if (
      isFirst ||
      Math.hypot(eye.x - this.nearAt!.x, eye.z - this.nearAt!.z) > 30
    ) {
      this.look(eye, share);
    }
    if (isFirst) {
      for (let s = 0; s < WARM_UP_S; s += STEP_S) this.move(STEP_S);
      for (const car of this.cars) car.shown = 1;
    }
    // A PAGE THAT SLEPT does not make up for all the time it missed.
    this.owedS += Math.min(seconds, 0.25);
    while (this.owedS > 0.001) {
      const dt = Math.min(STEP_S, this.owedS);
      this.owedS -= dt;
      this.move(dt);
    }
    this.write();
  }

  private lane(i: number, field: number): number {
    return this.network.lanes[i * LANE_FIELDS + field]!;
  }

  private laneBoxes(): Float32Array {
    const { points } = this.network;
    const out = new Float32Array(this.laneCount * 4);
    for (let i = 0; i < this.laneCount; i += 1) {
      const first = this.lane(i, LANE.firstPoint);
      const box = [Infinity, Infinity, -Infinity, -Infinity];
      for (let k = first; k < first + this.lane(i, LANE.points); k += 1) {
        const [x, z] = [
          points[k * LANE_POINT_FIELDS]!,
          points[k * LANE_POINT_FIELDS + 2]!,
        ];
        box[0] = Math.min(box[0]!, x);
        box[1] = Math.min(box[1]!, z);
        box[2] = Math.max(box[2]!, x);
        box[3] = Math.max(box[3]!, z);
      }
      out.set(box, i * 4);
    }
    return out;
  }

  /** Finds the lanes round the eye, and gives new ones their cars. */
  private look({ x, z }: { x: number; z: number }, share: number): void {
    this.nearAt = { x, z };
    this.near = [];
    let expected = 0;
    for (let i = 0; i < this.laneCount; i += 1) {
      const dx = Math.max(
        this.boxes[i * 4]! - x,
        0,
        x - this.boxes[i * 4 + 2]!,
      );
      const dz = Math.max(
        this.boxes[i * 4 + 1]! - z,
        0,
        z - this.boxes[i * 4 + 3]!,
      );
      if (dx * dx + dz * dz > REACH_M * REACH_M) continue;
      this.near.push(i);
      expected +=
        (this.lane(i, LANE.perKm) * this.lane(i, LANE.lengthM)) / 1000;
    }
    const part =
      share * Math.min(1, (MOST * 0.9) / Math.max(1, expected * share));
    this.wanted = Math.round(expected * part);
    const filled = new Set<number>();
    for (const i of this.near) {
      filled.add(i);
      if (this.filled.has(i) || this.isInner(i)) continue;
      const seed = this.lane(i, LANE.seed);
      const lengthM = this.lane(i, LANE.lengthM);
      const many = (this.lane(i, LANE.perKm) * lengthM * part) / 1000;
      const count = Math.floor(many + chance(seed, 0));
      for (let k = 0; k < count; k += 1) {
        const atM = ((k + 0.2 + 0.6 * chance(seed, k + 1)) * lengthM) / count;
        this.add(i, atM, Math.imul(seed, 131) + k);
      }
    }
    this.filled = filled;
  }

  /** Whether a lane lies inside one junction. */
  private isInner(i: number): boolean {
    const { nodes } = this.network;
    const a = nodes[this.lane(i, LANE.startNode) * NODE_FIELDS + 3]!;
    return a >= 0 && a === nodes[this.lane(i, LANE.endNode) * NODE_FIELDS + 3];
  }

  /** A new vehicle on a lane, where there is room for it. */
  private add(lane: number, atM: number, seed: number, roomM = 3): void {
    if (this.cars.length >= MOST) return;
    const track = this.trackOf(lane);
    const kind = this.kindFor(lane, seed);
    const lengthM = VEHICLE_SIZE_M[kind][0];
    if (track.lengthM < lengthM * 0.8) return;
    const at = track.cars.findIndex((other) => other.atM < atM);
    const [ahead, behind] =
      at === -1
        ? [track.cars.at(-1), undefined]
        : [track.cars[at - 1], track.cars[at]];
    const needs = (other: Vehicle | undefined): boolean =>
      other === undefined ||
      Math.abs(other.atM - atM) > (other.lengthM + lengthM) / 2 + roomM;
    if (!needs(ahead) || !needs(behind)) return;
    const haste = 0.86 + 0.24 * chance(seed, 91);
    const vehicle: Vehicle = {
      kind,
      seed: chance(seed, 92),
      lengthM,
      haste,
      track,
      behind: undefined,
      route: [],
      atM,
      speed: track.speed * haste * 0.7,
      acceleration: 0,
      goneM: chance(seed, 93) * 100,
      shown: 0,
      isLeaving: false,
      waitedS: 0,
      junction: -1,
      held: [],
      draws: Math.floor(chance(seed, 94) * 1e6),
    };
    track.cars.splice(at === -1 ? track.cars.length : at, 0, vehicle);
    this.cars.push(vehicle);
  }

  private kindFor(lane: number, seed: number): VehicleKind {
    if (this.lane(lane, LANE.isCycle) === 1) return "bicycle";
    // BUSES AND TRUCKS keep to the larger streets.
    if (this.lane(lane, LANE.perKm) >= 10) {
      const large = chance(seed, 95);
      if (large < 0.045) return "bus";
      if (large < 0.095) return "truck";
    }
    return vehicleFor(this.options.area, chance(seed, 96));
  }

  /** A lane by its number; a turn by its link's number after all lanes. */
  private trackOf(number: number): Track {
    let track = this.tracks.get(number);
    if (track === undefined) {
      track =
        number < this.laneCount
          ? this.laneTrack(number)
          : this.turnTrack(number - this.laneCount);
      this.tracks.set(number, track);
    }
    return track;
  }

  private laneTrack(i: number): Track {
    const { points } = this.network;
    const first = this.lane(i, LANE.firstPoint);
    const count = this.lane(i, LANE.points);
    const line = new Float32Array(count * TRACK_FIELDS);
    for (let k = 0; k < count; k += 1) {
      const from = (first + k) * LANE_POINT_FIELDS;
      line.set(points.subarray(from, from + LANE_POINT_FIELDS), k * 5 + 1);
    }
    return finishedTrack(i, line, this.lane(i, LANE.speed));
  }

  private turnTrack(link: number): Track {
    const { links } = this.network;
    const from = this.trackOf(this.fromLaneOf(link)).line;
    const to = this.trackOf(links[link * LINK_FIELDS]!).line;
    const end = (line: Float32Array, k: number) => ({
      x: line[k * 5 + 1]!,
      y: line[k * 5 + 3]!,
    });
    const last = from.length / TRACK_FIELDS - 1;
    const [a, b] = [end(from, last), end(to, 0)];
    const fromD = directionOf(end(from, last - 1), a);
    const toD = directionOf(b, end(to, 1));
    const steps = LINK_FIELDS - 1;
    const line = new Float32Array((steps + 1) * TRACK_FIELDS);
    const [slopeA, slopeB] = [from[last * 5 + 4]!, to[4]!];
    for (let k = 0; k <= steps; k += 1) {
      const t = k / steps;
      const p = turnAt(a, fromD, b, toD, t);
      const up =
        k === 0
          ? from[last * 5 + 2]!
          : k === steps
            ? to[2]!
            : links[link * LINK_FIELDS + 1 + k]!;
      line.set([0, p.x, up, p.y, slopeA + (slopeB - slopeA) * t], k * 5);
    }
    return finishedTrack(
      this.laneCount + link,
      line,
      Math.max(
        this.lane(this.fromLaneOf(link), LANE.speed),
        this.lane(links[link * LINK_FIELDS]!, LANE.speed),
      ),
    );
  }

  private linkFrom: Uint32Array | undefined;

  /** The lane a link leaves. */
  private fromLaneOf(link: number): number {
    if (this.linkFrom === undefined) {
      this.linkFrom = new Uint32Array(this.network.links.length / LINK_FIELDS);
      for (let i = 0; i < this.laneCount; i += 1) {
        const first = this.lane(i, LANE.firstLink);
        this.linkFrom.fill(i, first, first + this.lane(i, LANE.links));
      }
    }
    return this.linkFrom[link]!;
  }

  /** Adds the turn after the last lane of a route and the lane behind it. */
  private extend(car: Vehicle): boolean {
    const last = (car.route.at(-1) ?? car.track).number;
    const count = this.lane(last, LANE.links);
    if (count === 0) return false;
    const first = this.lane(last, LANE.firstLink);
    const { links } = this.network;
    const isLarge = car.lengthM > 7;
    const weightOf = (k: number): number => {
      const at = (first + k) * LINK_FIELDS;
      const isSmall = this.lane(links[at]!, LANE.perKm) < 10;
      if (!isLarge) return links[at + 1]!;
      // LONG ONES keep to large streets and need room for every corner.
      const isTurn = this.trackOf(this.laneCount + first + k).limits.some(
        (limit) => limit < 7,
      );
      return links[at + 1]! * (isSmall ? 0.001 : 1) * (isTurn ? 0.02 : 1);
    };
    let sum = 0;
    for (let k = 0; k < count; k += 1) sum += weightOf(k);
    car.draws += 1;
    let left = chance(car.draws, 97) * sum;
    let pick = 0;
    for (let k = 0; k < count; k += 1) {
      left -= weightOf(k);
      pick = k;
      if (left < 0) break;
    }
    car.route.push(
      this.trackOf(this.laneCount + first + pick),
      this.trackOf(links[(first + pick) * LINK_FIELDS]!),
    );
    return true;
  }

  private move(dt: number): void {
    this.timeS += dt;
    for (const car of this.cars) this.decide(car, dt);
    for (const car of this.cars) this.advance(car, dt);
    if (this.cars.some((car) => car.isLeaving && car.shown <= 0)) {
      this.cars = this.cars.filter((car) => {
        if (!car.isLeaving || car.shown > 0) return true;
        car.track.cars.splice(car.track.cars.indexOf(car), 1);
        this.release(car);
        return false;
      });
    }
    this.sinceBirthS += dt;
    if (this.sinceBirthS > 0.4) {
      this.sinceBirthS = 0;
      if (this.cars.length < this.wanted) this.bear();
    }
  }

  /** A car for one that left, far from the eye. */
  private bear(): void {
    const { x, z } = this.nearAt!;
    for (let tries = 0; tries < 12; tries += 1) {
      this.born += 1;
      const lane =
        this.near[Math.floor(chance(this.born, 98) * this.near.length)];
      if (lane === undefined || this.isInner(lane)) continue;
      if (chance(this.born, 99) * 15 > this.lane(lane, LANE.perKm)) continue;
      // NOT BESIDE A JUNCTION, where another is about to come round.
      const freeM = this.lane(lane, LANE.lengthM) - 2 * BIRTH_ROOM_M;
      if (freeM < 0) continue;
      const atM = BIRTH_ROOM_M + chance(this.born, 100) * freeM;
      const p = placeOn(this.trackOf(lane), atM);
      const away = Math.hypot(p.x - x, p.z - z);
      if (away < REACH_M * 0.62 || away > REACH_M) continue;
      const before = this.cars.length;
      this.add(lane, atM, this.born * 7919, BIRTH_ROOM_M);
      if (this.cars.length > before) return;
    }
  }

  /** How much a car speeds up or slows down for what is ahead of it. */
  private decide(car: Vehicle, dt: number): void {
    const { track } = car;
    const front = car.atM + car.lengthM / 2;
    this.plan(car);
    const wish = track.speed * car.haste;
    let pull = ACCELERATION * (1 - (car.speed / wish) ** 4);
    const holdAt = (gapM: number, theirs: number): void => {
      pull = Math.min(pull, following(car.speed, wish, gapM, theirs));
    };

    const inLane = track.cars.indexOf(car);
    let leader: Vehicle | undefined = track.cars[inLane - 1];
    if (leader) {
      holdAt(leader.atM - leader.lengthM / 2 - front, leader.speed);
    }
    pull = Math.min(pull, slowingFor(track, car.atM, car.speed, car.haste));
    this.holdAtStops(track, car, front, holdAt);

    let startM = track.lengthM - car.atM;
    let from = track;
    for (let i = 0; i <= car.route.length; i += 1) {
      if (startM > AHEAD_M) break;
      const gapM = startM - car.lengthM / 2;
      if (this.hasToWait(car, from, i, gapM)) {
        // A car whose nose is over the line already rolls no farther.
        holdAt(Math.max(0.05, gapM) + REST_GAP_M - 0.4, 0);
        break;
      }
      const next = car.route[i];
      if (next === undefined) break;
      const into = car.route[i + 1];
      this.holdAtMerge(car, next, into, startM + next.lengthM, holdAt);
      if (!leader) {
        leader = lastBut(car, next);
        if (leader) {
          holdAt(gapM + leader.atM - leader.lengthM / 2, leader.speed);
        }
      }
      pull = Math.min(pull, slowingFor(next, -startM, car.speed, car.haste));
      this.holdAtStops(next, car, car.lengthM / 2 - startM, holdAt);
      startM += next.lengthM;
      from = next;
    }
    car.acceleration = Math.max(-7, pull);
    const isStill = car.speed < 0.25;
    car.waitedS = isStill ? car.waitedS + dt : 0;
    if (car.waitedS > STUCK_S) car.isLeaving = true;
  }

  /** Plans a car's way as far ahead as it looks. */
  private plan(car: Vehicle): void {
    let plannedM = car.track.lengthM - car.atM;
    for (const ahead of car.route) plannedM += ahead.lengthM;
    while (plannedM < AHEAD_M && this.extend(car)) {
      plannedM += car.route.at(-1)!.lengthM + car.route.at(-2)!.lengthM;
    }
  }

  /** Where lanes become one, who is nearer to it goes first. */
  private holdAtMerge(
    car: Vehicle,
    link: Track,
    into: Track | undefined,
    awayM: number,
    holdAt: (gapM: number, theirs: number) => void,
  ): void {
    if (into === undefined || link.number < this.laneCount) return;
    for (const other of this.linksInto(into.number)) {
      if (this.laneCount + other === link.number) continue;
      for (const { rival, theirsM } of this.rivalsOn(other)) {
        const isFirst =
          theirsM < awayM || (theirsM === awayM && rival.seed <= car.seed);
        if (rival === car || !isFirst) continue;
        holdAt(
          awayM - theirsM - (rival.lengthM + car.lengthM) / 2,
          rival.speed,
        );
      }
    }
  }

  /** The cars that come over a link, and how far they are from its end. */
  private rivalsOn(link: number): { rival: Vehicle; theirsM: number }[] {
    const number = this.laneCount + link;
    const turn = this.tracks.get(number);
    const out = (turn?.cars ?? []).map((rival) => ({
      rival,
      theirsM: turn!.lengthM - rival.atM,
    }));
    const from = this.tracks.get(this.fromLaneOf(link));
    const first = from?.cars[0];
    // AT A JUNCTION whoever still waits at the line lets others by.
    if (
      from !== undefined &&
      first?.route[0]?.number === number &&
      this.isOpen(from.number)
    ) {
      const theirsM = from.lengthM - first.atM + this.trackOf(number).lengthM;
      out.push({ rival: first, theirsM });
    }
    return out;
  }

  private isOpen(lane: number): boolean {
    return this.lane(lane, LANE.end) === LANE_END.open;
  }

  private feeders: Map<number, number[]> | undefined;

  /** The links that lead to a lane. */
  private linksInto(lane: number): readonly number[] {
    if (this.feeders === undefined) {
      this.feeders = new Map();
      const { links } = this.network;
      for (let i = 0; i < links.length / LINK_FIELDS; i += 1) {
        const to = links[i * LINK_FIELDS]!;
        const list = this.feeders.get(to);
        if (list) list.push(i);
        else this.feeders.set(to, [i]);
      }
    }
    return this.feeders.get(lane) ?? [];
  }

  private holdAtStops(
    track: Track,
    car: Vehicle,
    front: number,
    holdAt: (gapM: number, theirs: number) => void,
  ): void {
    if (car.kind === "bicycle") return;
    for (const { atM, crossing, hasLights } of this.stopsOf.get(track.number) ??
      []) {
      const gapM = atM - front;
      if (gapM < -0.4 || gapM > AHEAD_M) continue;
      if (!isCrossingTaken(this.timeS, crossing, hasLights)) continue;
      if (car.speed ** 2 > 2 * SUDDEN * Math.max(0.3, gapM)) continue;
      holdAt(Math.max(0.05, gapM) + REST_GAP_M - 0.4, 0);
    }
  }

  /**
   * Whether a car has to wait at the end of a lane, `gapM` before its nose.
   * Takes the junction for it when that is free.
   */
  private hasToWait(
    car: Vehicle,
    lane: Track,
    at: number,
    gapM: number,
  ): boolean {
    if (lane.number >= this.laneCount || this.isOpen(lane.number)) return false;
    const junction = this.junctionAfter(lane.number);
    if (car.junction === junction && car.held.includes(car.route[at]!))
      return false;
    if (this.stopsForLight(car, lane.number, junction, gapM)) return true;
    const needM = car.speed ** 2 / (2 * BRAKING);
    if (gapM > needM + 9) return true;
    // ONE AFTER THE OTHER: who stands behind cannot go first.
    const mine = lane.cars.indexOf(car);
    const ahead = mine === -1 ? lane.cars : lane.cars.slice(0, mine);
    if (ahead.some((other) => other.junction !== junction)) return true;
    // ONE JUNCTION AT A TIME, or two cars hold what the other needs.
    return car.junction !== -1 || !this.takes(car, junction, at);
  }

  /** Takes a junction for a car if its way over it is free. */
  private takes(car: Vehicle, junction: number, at: number): boolean {
    const held = this.wayAcross(car, at);
    if (held === undefined) return true;
    if (!this.isFree(car, junction, held)) return false;
    car.junction = junction;
    car.held = held.slice(0, -1);
    const list = this.crossing.get(junction);
    if (list) list.push(car);
    else this.crossing.set(junction, [car]);
    return true;
  }

  /** The number of the junction a lane ends at. */
  private junctionAfter(lane: number): number {
    const node = this.lane(lane, LANE.endNode);
    return this.network.nodes[node * NODE_FIELDS + 3]!;
  }

  /** Whether the light at the end of a lane, if any, holds a car. */
  private stopsForLight(
    car: Vehicle,
    lane: number,
    junction: number,
    gapM: number,
  ): boolean {
    const end = this.lane(lane, LANE.end);
    if (end === LANE_END.yield) return false;
    const light = lightAt(this.timeS, junction, end === LANE_END.lightB);
    const isTooLate = car.speed ** 2 > 2 * SUDDEN * Math.max(0.3, gapM);
    if (light === "red") return !(isTooLate && gapM < 3);
    return light === "amber" && !isTooLate;
  }

  /** The tracks of a route over a junction, and the lane behind it. */
  private wayAcross(car: Vehicle, at: number): Track[] | undefined {
    const held: Track[] = [];
    for (let i = at; i < at + 14; i += 1) {
      if (car.route[i] === undefined && !this.extend(car)) {
        return held.length > 0 ? held : undefined;
      }
      const track = car.route[i]!;
      held.push(track);
      if (track.number < this.laneCount && !this.isInner(track.number)) break;
    }
    return held;
  }

  private isFree(
    car: Vehicle,
    junction: number,
    held: readonly Track[],
  ): boolean {
    if (!hasRoom(held.at(-1), car)) return false;
    const over = held.slice(0, -1);
    const isOver = (this.crossing.get(junction) ?? []).some(
      (other) => other !== car && this.meets(over, other),
    );
    // WHO HAS WAITED LONGEST goes first, or a full street never ends.
    return (
      !isOver &&
      !this.waitingAt(junction).some(
        (other) => other.waitedS > car.waitedS && this.isNext(other, car, over),
      )
    );
  }

  /** Whether `other` has waited its time and its way lies over that of `car`. */
  private isNext(
    other: Vehicle,
    car: Vehicle,
    over: readonly Track[],
  ): boolean {
    return (
      other !== car &&
      other.waitedS > PATIENCE_S &&
      other.route.length > 0 &&
      this.hasGreen(other) &&
      // WHO COULD NOT GO either holds up nobody.
      hasRoom(this.behindJunction(other), other) &&
      crosses(over, other.route.slice(0, 1))
    );
  }

  /** The lane a waiting car goes to. */
  private behindJunction({ route }: Vehicle): Track | undefined {
    return route.find(
      ({ number }) => number < this.laneCount && !this.isInner(number),
    );
  }

  private readonly arriving = new Map<number, number[]>();

  /** The first car of every lane that ends at a junction. */
  private waitingAt(junction: number): Vehicle[] {
    if (this.arriving.size === 0) {
      for (let i = 0; i < this.laneCount; i += 1) {
        if (this.lane(i, LANE.end) === LANE_END.open) continue;
        const root = this.junctionAfter(i);
        const list = this.arriving.get(root);
        if (list) list.push(i);
        else this.arriving.set(root, [i]);
      }
    }
    return (this.arriving.get(junction) ?? []).flatMap((lane) => {
      const first = this.tracks.get(lane)?.cars[0];
      return first === undefined ? [] : [first];
    });
  }

  private hasGreen({ track }: Vehicle): boolean {
    const end = this.lane(track.number, LANE.end);
    if (end === LANE_END.yield) return true;
    const junction = this.junctionAfter(track.number);
    return lightAt(this.timeS, junction, end === LANE_END.lightB) === "green";
  }

  /** Whether tracks come near to where another car on the junction still goes. */
  private meets(over: readonly Track[], other: Vehicle): boolean {
    const at = other.held.indexOf(other.track);
    // OVER IT ALREADY, and only its tail is left on the junction.
    const rest =
      at === -1 && other.held.at(-1) === other.behind
        ? other.held.slice(-1)
        : other.held.slice(Math.max(0, at));
    return over.some((mine) =>
      rest.some((theirs, k) => {
        if (mine === theirs) return false;
        const tailM =
          k > 0
            ? 0
            : at === -1
              ? other.track === theirs
                ? other.atM - other.lengthM / 2
                : other.behind === theirs
                  ? theirs.lengthM + other.atM - other.lengthM / 2
                  : 0
              : other.atM - other.lengthM / 2;
        return tracksMeet(mine, theirs, tailM - 0.5);
      }),
    );
  }

  private release(car: Vehicle): void {
    if (car.junction === -1) return;
    const list = this.crossing.get(car.junction)!;
    list.splice(list.indexOf(car), 1);
    car.junction = -1;
    car.held = [];
  }

  private advance(car: Vehicle, dt: number): void {
    const before = car.speed;
    car.speed = Math.max(0, before + car.acceleration * dt);
    const byM = ((before + car.speed) / 2) * dt;
    car.atM += byM;
    car.goneM += byM;
    this.moveOn(car);
    if (
      car.junction !== -1 &&
      !car.held.includes(car.track) &&
      car.held.includes(car.behind!) &&
      car.atM > car.lengthM / 2 + 0.4
    ) {
      this.release(car);
    }
    if (this.isEnding(car) || this.isFar(car)) car.isLeaving = true;
    car.shown = Math.min(
      1,
      Math.max(0, car.shown + (car.isLeaving ? -dt : dt) / FADE_S),
    );
  }

  /** Puts a car that came to the end of its track on the next one. */
  private moveOn(car: Vehicle): void {
    while (car.atM > car.track.lengthM) {
      const next = car.route.shift();
      if (next === undefined) {
        car.atM = car.track.lengthM;
        car.speed = 0;
        car.isLeaving = true;
        break;
      }
      car.atM -= car.track.lengthM;
      car.track.cars.splice(car.track.cars.indexOf(car), 1);
      car.behind = car.track;
      car.track = next;
      next.cars.push(car);
    }
  }

  /** THE ROAD ENDS: gone before the last metre, not through the house there. */
  private isEnding({ route, track, atM, speed }: Vehicle): boolean {
    return (
      route.length === 0 &&
      track.number < this.laneCount &&
      this.lane(track.number, LANE.links) === 0 &&
      track.lengthM - atM < speed * FADE_S + 1
    );
  }

  private isFar(car: Vehicle): boolean {
    const p = placeOn(car.track, car.atM);
    const { x, z } = this.nearAt!;
    return Math.hypot(p.x - x, p.z - z) > REACH_M + 60;
  }

  private write(): void {
    this.count = this.cars.length;
    this.cars.forEach((car, i) => {
      // BOTH AXLES on the road: a bus follows its front wheels round a corner.
      const half = car.lengthM * 0.3;
      const front = this.along(car, half);
      const back = this.along(car, -half);
      const [dx, dz] = [front.x - back.x, front.z - back.z];
      const flatM = Math.hypot(dx, dz);
      const isLost = flatM < 0.05;
      const o = i * MOVING_FIELDS;
      const out = this.vehicles;
      out[o] = (front.x + back.x) / 2;
      out[o + 1] = (front.up + back.up) / 2;
      out[o + 2] = (front.z + back.z) / 2;
      if (!isLost) {
        out[o + 3] = Math.atan2(dx, -dz);
        out[o + 4] = (front.up - back.up) / flatM;
      }
      out[o + 5] = (front.right + back.right) / 2;
      out[o + 6] = vehicleNumber(car.kind);
      out[o + 7] = car.seed;
      out[o + 8] = car.shown;
      out[o + 9] = Number(car.acceleration < -0.5 || car.speed < 0.3);
      out[o + 10] = car.goneM;
    });
  }

  /** The place `byM` ahead of a car's middle on its way, or behind it. */
  private along(car: Vehicle, byM: number): Place {
    let atM = car.atM + byM;
    if (atM < 0 && car.behind) {
      return placeOn(car.behind, car.behind.lengthM + atM);
    }
    let { track } = car;
    for (const next of car.route) {
      if (atM <= track.lengthM) break;
      atM -= track.lengthM;
      track = next;
    }
    return placeOn(track, atM);
  }
}

interface Place {
  readonly x: number;
  readonly up: number;
  readonly z: number;
  readonly right: number;
}

/** A place on a track; beyond its ends straight on. */
function placeOn({ line, lengthM }: Track, atM: number): Place {
  const last = line.length / TRACK_FIELDS - 1;
  let k = 1;
  if (atM >= lengthM) k = last;
  else while (k < last && line[k * 5]! < atM) k += 1;
  const [a, b] = [(k - 1) * 5, k * 5];
  const t = (atM - line[a]!) / (line[b]! - line[a]! || 1);
  const at = (f: number): number =>
    line[a + f]! + (line[b + f]! - line[a + f]!) * t;
  return { x: at(1), up: at(2), z: at(3), right: at(4) };
}

const directionOf = (
  a: { x: number; y: number },
  b: { x: number; y: number },
): { x: number; y: number } => {
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
};

/** Measures a line and the speed its bends allow. */
function finishedTrack(
  number: number,
  line: Float32Array,
  speed: number,
): Track {
  const count = line.length / TRACK_FIELDS;
  const limits = new Float32Array(count).fill(Infinity);
  const step = (k: number): [number, number] => [
    line[k * 5 + 1]! - line[(k - 1) * 5 + 1]!,
    line[k * 5 + 3]! - line[(k - 1) * 5 + 3]!,
  ];
  for (let k = 1; k < count; k += 1) {
    const [dx, dz] = step(k);
    line[k * 5] = line[(k - 1) * 5]! + Math.hypot(dx, dz);
    if (k < 2) continue;
    const [ex, ez] = step(k - 1);
    const bend = Math.abs(Math.atan2(ex * dz - ez * dx, ex * dx + ez * dz));
    if (bend < 0.04) continue;
    const radius = (Math.hypot(dx, dz) + Math.hypot(ex, ez)) / 2 / bend;
    limits[k - 1] = Math.max(2.2, Math.sqrt(SIDEWAYS * radius));
  }
  return {
    number,
    line,
    lengthM: line[(count - 1) * 5]!,
    speed,
    limits,
    cars: [],
  };
}

/** Following the one ahead: the "intelligent driver" of traffic research. */
function following(
  speed: number,
  wish: number,
  gapM: number,
  theirs: number,
): number {
  const closing =
    (speed * (speed - theirs)) / (2 * Math.sqrt(ACCELERATION * BRAKING));
  const keepM = REST_GAP_M + Math.max(0, speed * HEADWAY_S + closing);
  return (
    ACCELERATION *
    (1 - (speed / wish) ** 4 - (keepM / Math.max(0.1, gapM)) ** 2)
  );
}

/** The pull that brings a car to a bend as slowly as that needs. */
function slowingFor(
  { line, limits }: Track,
  atM: number,
  speed: number,
  haste: number,
): number {
  let pull = Infinity;
  for (let k = 0; k < limits.length; k += 1) {
    if (limits[k] === Infinity) continue;
    const gapM = line[k * 5]! - atM;
    if (gapM < -2) continue;
    if (gapM > AHEAD_M) break;
    const limit = limits[k]! * haste;
    if (speed <= limit) continue;
    pull = Math.min(pull, (limit ** 2 - speed ** 2) / (2 * Math.max(1, gapM)));
  }
  return pull > -0.8 ? Infinity : pull;
}

/** The last car on a track, unless it is the one who asks. */
function lastBut(car: Vehicle, { cars }: Track): Vehicle | undefined {
  const last = cars.at(-1);
  return last === car ? undefined : last;
}

/** Whether a car fits on a lane behind the last one there. */
function hasRoom(lane: Track | undefined, { lengthM }: Vehicle): boolean {
  const last = lane?.cars.at(-1);
  return (
    last === undefined ||
    last.speed > 2.5 ||
    last.atM - last.lengthM / 2 > lengthM + 1.5
  );
}

const crosses = (a: readonly Track[], b: readonly Track[]): boolean =>
  a.some((mine) => b.some((its) => mine !== its && tracksMeet(mine, its, 0)));

/** Whether two tracks come near each other, the second from `fromM` on. */
function tracksMeet(mine: Track, theirs: Track, fromM: number): boolean {
  const isNear = (x: number, z: number): boolean => {
    const { line } = mine;
    for (let k = 5; k < line.length; k += 5) {
      const [ax, az] = [line[k - 4]!, line[k - 2]!];
      const [dx, dz] = [line[k + 1]! - ax, line[k + 3]! - az];
      const t = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1);
      const c = Math.min(1, Math.max(0, t));
      if (Math.hypot(ax + dx * c - x, az + dz * c - z) < TRACKS_APART_M)
        return true;
    }
    return false;
  };
  const steps = Math.max(2, Math.ceil((theirs.lengthM - fromM) / 1.5));
  for (let k = 0; k <= steps; k += 1) {
    const atM =
      Math.max(0, fromM) + ((theirs.lengthM - Math.max(0, fromM)) * k) / steps;
    if (atM > theirs.lengthM + 0.01) break;
    const p = placeOn(theirs, atM);
    if (isNear(p.x, p.z)) return true;
  }
  return false;
}
