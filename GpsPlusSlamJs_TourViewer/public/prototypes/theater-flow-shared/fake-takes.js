// Takes as plain data, made up in code, and the clock that plays them back.
// No take holds sound: its voice is a curve of levels that moves the mouth.
// Metres, seconds, radians. README.md shows how a variant uses this.
import { KING_LAYOUT } from "../theater-rig-shared/king-sheet.js";
import { stagePoseAt } from "../theater-rig-shared/tracks.js";
import { BENCH, HALF } from "./room-plan.js";

/** Who can be played. `motion` is what a take of that character does unless
 *  told otherwise, `colour` marks the character in a page's controls. */
export const CHARACTERS = Object.freeze({
  king: { name: "King", sizeM: 1.7, motion: "walk", colour: "#c8374a" },
  jester: { name: "Jester", sizeM: 1.7, motion: "look", colour: "#2f8f6b" },
  squirrel: { name: "Squirrel", sizeM: 0.3, motion: "hop", colour: "#b8692e" },
});

/** Voice levels a second. */
export const LEVEL_HZ = 20;

/** A repeatable stand-in for Math.random. */
function dice(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** Phrases of about four syllables a second with pauses between, 0 to 1. */
function voiceLevels(lengthS, seed) {
  const roll = dice(seed);
  const levels = [];
  let from = 0.2;
  let to = from + 1.2 + roll();
  for (let i = 0; i <= Math.ceil(lengthS * LEVEL_HZ); i++) {
    const t = i / LEVEL_HZ;
    if (t > to) {
      from = to + 0.4 + 0.6 * roll();
      to = from + 1.2 + 1.4 * roll();
    }
    const loud = t < from ? 0 : Math.abs(Math.sin(Math.PI * 4 * (t - from))) * (0.75 + 0.25 * roll());
    levels.push(Math.round(loud * 100) / 100);
  }
  return levels;
}

let made = 0;

/**
 * @param {{ character: keyof typeof CHARACTERS, lengthS: number, startS?: number,
 *   place?: { x: number, y?: number, z: number, yaw: number }, motion?: string, id?: string }} what
 *   `startS` is the scene's time at the take's start; `place` is where the
 *   person stood then and which way they looked, with `y` the height of what
 *   the figure stands on (0, the floor, unless given)
 * @returns a frozen object that JSON can hold
 */
export function createTake({ character, lengthS, startS = 0, place = { x: 0, z: 0, yaw: 0 }, motion, id }) {
  made += 1;
  return Object.freeze({
    id: id ?? `take-${made}`,
    character,
    motion: motion ?? CHARACTERS[character].motion,
    startS,
    lengthS,
    place: { x: place.x, y: place.y ?? 0, z: place.z, yaw: place.yaw },
    levels: voiceLevels(lengthS, made * 7919),
  });
}

/** The picture of the sheet that a voice level shows. */
export function talkFrame(level) {
  if (level < 0.15) return "idle";
  return level < 0.6 ? "talk-a" : "talk-b";
}

/** The ground a take may cover: `gap` is left to its edge. */
const ROOM = { x: 0, z: 0, w: 2 * HALF.x, d: 2 * HALF.z, gap: 0.3 };
const BENCH_TOP = { ...BENCH, gap: 0.05 };

/** `v` within `size` around `middle`, less `gap`; a start nearer to the edge
 *  stays where it was acted. */
function within(v, start, middle, size, gap) {
  const half = size / 2 - gap;
  return Math.min(Math.max(v, Math.min(start, middle - half)), Math.max(start, middle + half));
}

/**
 * The figure of `take` at the scene's time `t`, held at the take's ends.
 * @returns {{ head: { position, quaternion }, place: { x, y, z, yaw }, level: number, frame: string }}
 *   `head` is the head pose a rig takes; `place` is the spot it stands on
 *   by then. A walk goes round in a circle, and along a wall or the bench's
 *   edge where the circle would lead through it.
 */
export function takeStateAt(take, t) {
  const own = Math.min(take.lengthS, Math.max(0, t - take.startS));
  const size = CHARACTERS[take.character].sizeM;
  const headY = size * (1 - KING_LAYOUT.headCentre);
  const { travel, ...head } = stagePoseAt(take.motion, own, { size, headY });
  const radius = 0.48 * size;
  const { x, y, z, yaw } = take.place;
  const now = yaw + travel / radius;
  const ground = y > 0 ? BENCH_TOP : ROOM;
  const place = {
    x: within(x + radius * (Math.cos(now) - Math.cos(yaw)), x, ground.x, ground.w, ground.gap),
    y,
    z: within(z - radius * (Math.sin(now) - Math.sin(yaw)), z, ground.z, ground.d, ground.gap),
    yaw: now,
  };
  // After its take the figure stands silent, whatever the last word was.
  const level = own < take.lengthS ? take.levels[Math.floor(own * LEVEL_HZ)] : 0;
  return { head, place, level, frame: talkFrame(level) };
}

/** What `watch` of the room needs to show all of a take: the middle of the
 *  ground it covers and how far it gets from there, the spots on its way, its
 *  size, how high it hops, and its first look. */
export function takeFrame(take) {
  const states = Array.from({ length: 41 }, (_, i) => takeStateAt(take, take.startS + (take.lengthS * i) / 40));
  const spots = states.map((s) => ({ x: s.place.x, z: s.place.z }));
  const { sizeM } = CHARACTERS[take.character];
  const riseM = Math.max(...states.map((s) => s.head.position.y)) - sizeM * (1 - KING_LAYOUT.headCentre);
  const middle = (key) => {
    const values = spots.map((s) => s[key]);
    return (Math.min(...values) + Math.max(...values)) / 2;
  };
  const x = middle("x");
  const z = middle("z");
  const reachM = Math.max(...spots.map((s) => Math.hypot(s.x - x, s.z - z)));
  return { id: take.id, x, y: take.place.y, z, yaw: take.place.yaw, reachM, sizeM, riseM: Math.max(0, riseM), spots };
}

const endOf = (take) => take.startS + take.lengthS;

/** When the last take ends; 0 without takes. */
export function sceneLength(takes) {
  return Math.max(0, ...takes.map(endOf));
}

/** The figures on stage at `t`: each from its take's start on. After its end
 *  it stands in its last pose, until the same character's next take starts. */
export function takesOn(takes, t) {
  const started = takes.filter((take) => take.startS <= t);
  return started.filter(
    (take) => !started.some((o) => o !== take && o.character === take.character && o.startS >= endOf(take)),
  );
}

/** The scene's clock. It knows no figures: a page calls `tick` once a frame
 *  and hands `on()` and `time` to the cast. */
export function createPlayer(startTakes = []) {
  let takes = startTakes;
  let until = 0;
  const player = {
    time: 0,
    playing: false,
    on: () => takesOn(takes, player.time),
    setTakes(next) {
      takes = next;
    },
    /** Plays from `fromS` to `untilS`: the scene's end unless given, and
     *  `Infinity` while a take is recorded. */
    play(fromS = player.time, untilS = sceneLength(takes)) {
      player.time = fromS;
      until = untilS;
      player.playing = true;
    },
    pause() {
      player.playing = false;
    },
    seek(s) {
      player.time = Math.max(0, s);
    },
    /** @returns {boolean} true in the one frame that reaches the end */
    tick(dt) {
      if (!player.playing) return false;
      player.time = Math.min(until, player.time + dt);
      if (player.time < until) return false;
      player.playing = false;
      return true;
    },
  };
  return player;
}

/**
 * What the page starts with. `?interrupt=1`: the king's take is kept, and the
 * jester's was cut off while it was recorded.
 * @returns {{ stage: { x, z } | null, takes: object[],
 *   interrupted: { take: object, reason: string } | null }}
 */
export function startingScene(search = location.search) {
  if (new URLSearchParams(search).get("interrupt") !== "1") {
    return { stage: null, takes: [], interrupted: null };
  }
  const king = createTake({ character: "king", lengthS: 9, place: { x: -0.4, z: -0.6, yaw: -2.2 } });
  const cutOff = createTake({ character: "jester", lengthS: 6.4, place: { x: 1, z: -0.9, yaw: 1.9 } });
  return {
    stage: { x: 0, z: -0.8 },
    takes: [king],
    interrupted: { take: cutOff, reason: "A phone call or a closed tab stopped the recording." },
  };
}

const failed = new Set();

/** Waits like real work; the first try fails when the address has `?fail=<kind>`. */
async function pretend(kind, message, { search = location.search, delayMs = 1200 } = {}) {
  await new Promise((resolve) => setTimeout(resolve, delayMs));
  if (new URLSearchParams(search).get("fail") === kind && !failed.has(kind)) {
    failed.add(kind);
    throw new Error(message);
  }
}

/** Resolves with the take once it is "saved"; rejects with a sentence. */
export async function saveTake(take, options) {
  await pretend("save", "The phone's storage is full. Free some space, then try again.", options);
  return take;
}

/** Resolves with the made-up file's name; rejects with a sentence. */
export async function exportScene(takes, options) {
  await pretend("export", "The file could not be written. The takes are still here; try again.", options);
  const d = new Date();
  const two = (n) => String(n).padStart(2, "0");
  const stamp = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}`;
  return { name: `${stamp}-scene-${takes.length}-take${takes.length === 1 ? "" : "s"}.zip` };
}
