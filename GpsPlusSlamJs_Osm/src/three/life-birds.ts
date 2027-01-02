/**
 * The birds of a city in motion: flocks in the air, pigeons that fly up from
 * a square and come down again, ducks and swans that swim.
 *
 * @see life-birds.ts.md
 */

import { BIRDS, type Bird } from "../mesh/bird-kinds.js";
import type { CityLife } from "../mesh/city-life.js";
import {
  BIRD_GROUP_FIELDS,
  DUCK_ROW,
  FLOCK_FIELDS,
  PERCH_FIELDS,
  type Birds,
} from "../mesh/life-birds.js";
import { lifeRandom } from "../mesh/life-random.js";
import {
  AT_REST,
  BIRD_AT_REST,
  BIRD_IN_AIR,
  BIRD_LOOKS,
} from "./bird-models.js";
import { beatAt, loopAt, newLoop, upAt } from "./bird-flight.js";
import { pickOne, type LifeColours, type LifeShadow } from "./life-swarm.js";
import {
  besideTrack,
  forTravellers,
  lifePose,
  lifeTrack,
  onTrack,
  type LifeTrack,
} from "./life-track.js";
import type { LifeActor, LifeStage } from "./life-view.js";

/** How a kind flies. */
interface Flight {
  /** Metres a second. */
  readonly speed: number;
  /** Strokes a second, and for how much of the time it beats its wings. */
  readonly strokes: number;
  readonly busy: number;
  /** All close together in one cloud, or each on its own. */
  readonly isTight: boolean;
}

const FLIGHT: Readonly<Record<Bird, Flight>> = {
  gull: { speed: 7, strokes: 2.3, busy: 0.38, isTight: false },
  tern: { speed: 7.5, strokes: 3, busy: 0.75, isTight: false },
  pigeon: { speed: 11, strokes: 5, busy: 0.9, isTight: true },
  crow: { speed: 7, strokes: 2.9, busy: 0.8, isTight: false },
  soarer: { speed: 9, strokes: 1.6, busy: 0.12, isTight: false },
  duck: { speed: 11, strokes: 5, busy: 1, isTight: true },
  swan: { speed: 11, strokes: 2, busy: 1, isTight: true },
  egret: { speed: 7, strokes: 1.9, busy: 0.85, isTight: false },
  heron: { speed: 7, strokes: 1.6, busy: 0.85, isTight: false },
};

/** A bird leans this far into a bend at most, radians. */
const LEANS = 0.75;
const GRAVITY = 9.81;

const SHADOW: LifeShadow = {
  halfWidthM: 0.06,
  halfLengthM: 0.13,
  heightM: 0.2,
};
const TALL_SHADOW: LifeShadow = {
  halfWidthM: 0.08,
  halfLengthM: 0.2,
  heightM: 0.8,
};

/** Small ones behind their mother, yellow and brown. */
const DUCKLING: LifeColours = [0xc9a95e, 0x8c6d45, 0xb8954f, 0x7a5c3a];

interface Near {
  readonly birds: Birds;
  readonly flocks: readonly number[];
  readonly groups: readonly number[];
  readonly rows: readonly LifeTrack[];
}

const birdAt = (index: number): Bird => BIRDS[index] ?? "gull";

export function birdActor(): LifeActor {
  let near: Near | undefined;
  let tracks: readonly LifeTrack[] = [];
  let of: CityLife | undefined;
  return {
    choose(life, stage) {
      if (life !== of) {
        of = life;
        tracks = life.paths
          .filter(({ kind }) => kind === DUCK_ROW)
          .map(lifeTrack);
      }
      const { birds } = life;
      const close = (
        numbers: Float32Array,
        fields: number,
        radiusAt: (o: number) => number,
        reachM: number,
      ): number[] => {
        const found: (readonly [o: number, awayM: number])[] = [];
        for (let o = 0; o < numbers.length; o += fields) {
          const [x, y, z] = [numbers[o]!, numbers[o + 1]!, numbers[o + 2]!];
          if (stage.isNear(x, y, z, radiusAt(o), reachM))
            found.push([o, stage.awayM(x, y, z)]);
        }
        // NEAREST FIRST: when a model has no room left, the far ones go.
        return found.sort((a, b) => a[1] - b[1]).map(([o]) => o);
      };
      near = {
        birds,
        flocks: close(
          birds.flocks,
          FLOCK_FIELDS,
          (o) => birds.flocks[o + 3]! + birds.flocks[o + 4]! + 20,
          BIRD_IN_AIR.reachM,
        ),
        groups: close(
          birds.groups,
          BIRD_GROUP_FIELDS,
          (o) => birds.groups[o + 3]! + 2,
          BIRD_AT_REST.reachM,
        ),
        rows: tracks.filter(({ middle: { x, y, z }, radiusM }) =>
          stage.isNear(x, y, z, radiusM + 3, BIRD_AT_REST.reachM),
        ),
      };
    },
    act(stage) {
      if (near === undefined) return;
      const { birds } = near;
      for (const o of near.flocks) putFlock(stage, birds, o);
      for (const o of near.groups) putGroup(stage, birds.groups, o);
      for (const track of near.rows) putRows(stage, track);
    },
  };
}

const own = newLoop();
const shared = newLoop();

function putFlock(stage: LifeStage, birds: Birds, o: number): void {
  const [x, y, z, radiusM, heightM, kind, count, seed, first, perches] =
    birds.flocks.subarray(o, o + FLOCK_FIELDS) as unknown as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
  const top = heightM + 14;
  if (!stage.sees(x, y + top / 2, z, radiusM + top / 2, BIRD_IN_AIR.reachM))
    return;
  // ASLEEP AT NIGHT: a few gulls are still about over the harbour.
  const out = 1 - stage.night * (perches > 0 ? 1 : 0.8);
  const bird = birdAt(kind);
  for (let i = 0; i < count; i += 1) {
    const me = seed + 1 + i * 17;
    const share = Math.min(
      1,
      Math.max(0, (out - lifeRandom(me, 51)) * 5 + out),
    );
    if (share <= 0) continue;
    const up =
      perches === 0 ? 1 : radiusM === 0 ? 0 : upAt(seed, me, stage.seconds);
    const perch = (first + i) * PERCH_FIELDS;
    if (up <= 0) {
      const [px, py, pz] = birds.perches.subarray(perch, perch + 3);
      putOnGround(stage, bird, me, px!, py!, pz!, share);
    } else {
      putInAir(stage, bird, me, {
        ...{ x, y, z, radiusM, heightM, seed, up, seen: share },
        from:
          perches === 0 ? undefined : birds.perches.subarray(perch, perch + 3),
      });
    }
  }
}

/** One bird of a flock, `up` of the way from its perch into the circle. */
function putInAir(
  stage: LifeStage,
  bird: Bird,
  me: number,
  flock: {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly radiusM: number;
    readonly heightM: number;
    readonly seed: number;
    readonly up: number;
    readonly seen: number;
    readonly from: Float32Array | undefined;
  },
): void {
  const { speed, strokes, busy, isTight } = FLIGHT[bird];
  const { seconds } = stage;
  const { up, from } = flock;
  const inCloud = isTight ? Math.min(4, flock.radiusM * 0.3) : 0;
  const placeAt = (t: number, out: typeof own): readonly number[] => {
    let [dx, dz] = [0, 0];
    if (isTight) {
      // ONE CLOUD: all follow the same loop, each a little behind or beside.
      loopAt(
        flock.seed,
        flock.radiusM - inCloud,
        speed,
        t - lifeRandom(me, 52) * 0.5,
        out,
      );
      const a = lifeRandom(me, 53) * 2 * Math.PI + t * 0.3;
      const away = inCloud * lifeRandom(me, 54);
      [dx, dz] = [Math.sin(a) * away, Math.cos(a) * away];
    } else {
      loopAt(
        me,
        flock.radiusM,
        speed * (0.85 + 0.3 * lifeRandom(me, 55)),
        t,
        out,
      );
    }
    const spread = isTight ? 3 : 14;
    const high =
      flock.y +
      flock.heightM +
      spread * lifeRandom(me, 56) * (0.75 + 0.25 * Math.sin(t * 0.23 + me));
    const [x, z] = [flock.x + out.x + dx, flock.z + out.z + dz];
    if (from === undefined) return [x, high, z];
    const share = upOf(t);
    return [
      from[0]! + (x - from[0]!) * share,
      from[1]! + 0.1 + (high - from[1]!) * share,
      from[2]! + (z - from[2]!) * share,
    ];
  };
  const upOf = (t: number): number =>
    from === undefined ? 1 : upAt(flock.seed, me, t);
  const [x, y, z] = placeAt(seconds, own) as [number, number, number];
  const [nx, ny, nz] = placeAt(seconds + 0.15, shared) as [
    number,
    number,
    number,
  ];
  const level = Math.hypot(nx - x, nz - z);
  const lean = Math.atan((speed * own.turning) / GRAVITY);
  // Up and down it works hard; only in the flock it glides.
  const beat = Math.max(
    beatAt(me, busy, seconds),
    from === undefined ? 0 : 1 - up,
  );
  const look = BIRD_LOOKS[bird];
  stage.put(BIRD_IN_AIR, {
    ...{ x, y, z },
    heading: Math.atan2(nx - x, z - nz),
    pitch: Math.atan2(ny - y, Math.max(level, 0.2)) * 0.7,
    roll: Math.max(-LEANS, Math.min(LEANS, lean)) * up,
    colours: pickOne(look.air, me, 57),
    scale: look.scale[0] * (0.92 + 0.16 * lifeRandom(me, 58)),
    shape: look.inAir,
    phase:
      seconds * strokes * 2 * Math.PI * (0.92 + 0.16 * lifeRandom(me, 59)) + me,
    beat,
    seen: flock.seen,
  });
}

/** A bird that walks about its perch, and picks at the ground. */
function putOnGround(
  stage: LifeStage,
  bird: Bird,
  me: number,
  x: number,
  y: number,
  z: number,
  seen: number,
): void {
  const look = BIRD_LOOKS[bird];
  const { seconds } = stage;
  // It stands for a while and walks for a while.
  const walked =
    seconds * 0.5 + 1.6 * Math.sin(seconds * 0.31 + lifeRandom(me, 61) * 40);
  loopAt(me, 0.4, 0.16, walked, own);
  const isTall = look.atRest === AT_REST.egret;
  stage.put(
    BIRD_AT_REST,
    {
      ...{ x: x + own.x, y, z: z + own.z, heading: own.heading, seen },
      colours: pickOne(look.rest, me, 57),
      scale: look.scale[1] * (0.92 + 0.16 * lifeRandom(me, 58)),
      shape: look.atRest,
      phase: seconds * 2.6 + me,
      beat: look.atRest === AT_REST.pigeon ? 1 : 0,
    },
    { shadow: isTall ? TALL_SHADOW : SHADOW },
  );
}

/** Ducks, swans or gulls on the water, or one bird on a bank. */
function putGroup(stage: LifeStage, groups: Float32Array, o: number): void {
  const [x, y, z, roamM, kind, count, seed] = groups.subarray(
    o,
    o + BIRD_GROUP_FIELDS,
  ) as unknown as [number, number, number, number, number, number, number];
  if (!stage.sees(x, y, z, roamM + 1, BIRD_AT_REST.reachM)) return;
  const bird = birdAt(kind);
  const look = BIRD_LOOKS[bird];
  const { seconds } = stage;
  if (roamM === 0) {
    const turn = Math.sin(seconds * 0.07 + seed) * 0.5;
    stage.put(
      BIRD_AT_REST,
      {
        ...{ x, y, z, heading: lifeRandom(seed, 62) * 2 * Math.PI + turn },
        colours: pickOne(look.rest, seed, 57),
        scale: look.scale[1],
        shape: look.atRest,
        beat: 0,
      },
      // It turns so slowly that no frame is worth it.
      { shadow: TALL_SHADOW, isStill: true },
    );
    return;
  }
  const spread = Math.min(1.6, roamM * 0.3) * (bird === "swan" ? 1.2 : 1);
  for (let i = 0; i < count; i += 1) {
    const me = seed + 1 + i * 17;
    // They follow the first, each to its side and a little later.
    loopAt(seed, roamM - spread, 0.22, seconds - lifeRandom(me, 63) * 9, own);
    const a = lifeRandom(me, 64) * 2 * Math.PI + seconds * 0.02;
    const away = count === 1 ? 0 : spread * (0.3 + 0.7 * lifeRandom(me, 65));
    putAfloat(
      stage,
      bird,
      me,
      x + own.x + Math.sin(a) * away,
      y,
      z + own.z + Math.cos(a) * away,
      own.heading + 0.5 * Math.sin(seconds * 0.17 + me),
    );
  }
}

/** One bird that swims, and rocks a little. */
function putAfloat(
  stage: LifeStage,
  bird: Bird,
  me: number,
  x: number,
  y: number,
  z: number,
  heading: number,
  small?: { readonly colours: LifeColours; readonly scale: number },
): void {
  const look = BIRD_LOOKS[bird];
  const rock = stage.seconds * 1.7 + me;
  stage.put(BIRD_AT_REST, {
    ...{ x, z, heading },
    y: y + 0.012 * Math.sin(rock),
    pitch: 0.03 * Math.sin(rock * 0.8),
    roll: 0.04 * Math.sin(rock * 0.63),
    colours: small?.colours ?? pickOne(look.rest, me, 57),
    scale:
      (small?.scale ?? 1) * look.scale[1] * (0.92 + 0.16 * lifeRandom(me, 58)),
    shape: look.atRest,
    beat: 0,
  });
}

const pose = lifePose();

/** A duck with her ducklings, or a few grown ones, one behind the other. */
function putRows(stage: LifeStage, track: LifeTrack): void {
  forTravellers(track, stage.seconds, { turns: true }, (row) => {
    const isFamily = lifeRandom(row.seed, 71) < 0.5;
    const count = 2 + Math.floor(lifeRandom(row.seed, 72) * (isFamily ? 6 : 3));
    for (let i = 0; i < count; i += 1) {
      const me = row.seed + i;
      const isSmall = isFamily && i > 0;
      const behind = i * (isFamily ? 0.42 : 1.1) + (isSmall ? 0.25 : 0);
      const metres = row.metres - row.way * behind;
      // ALL OF A ROW TURNS AT THE END of the way: nobody swims on over land.
      onTrack(track, Math.max(0, Math.min(track.lengthM, metres)), pose);
      if (row.way < 0) pose.heading += Math.PI;
      const wobble = 0.12 * Math.sin(stage.seconds * 0.5 - behind + row.seed);
      besideTrack(pose, pose.side + wobble);
      putAfloat(
        stage,
        "duck",
        // The mother is brown: the first look of the kind is the drake's.
        isFamily ? me + 7919 : me,
        pose.x,
        pose.y,
        pose.z,
        pose.heading,
        isSmall
          ? { colours: DUCKLING, scale: 0.42 }
          : isFamily
            ? { colours: BIRD_LOOKS.duck.rest[1]!, scale: 1 }
            : undefined,
      );
    }
  });
}
