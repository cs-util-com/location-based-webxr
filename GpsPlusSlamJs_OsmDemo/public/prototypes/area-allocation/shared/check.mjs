// Checks what README.md promises about the shared files of the prototypes.
// Run it with Node, without any package: node check.mjs
import { readFileSync } from "node:fs";
import { runInThisContext } from "node:vm";

for (const name of ["map-data.js", "places.js"]) {
  const file = new URL(name, import.meta.url);
  runInThisContext(readFileSync(file, "utf8"), { filename: name });
}
const { AreaMap: map, AreaPlaces: api } = globalThis;

const SEEDS = Array.from({ length: 12 }, (_, i) => i * 37 + 1);
const SHARES = [1, 2, 3, 5, 8, 10, 20, 40];
let failures = 0;

function check(name, isTrue, detail = "") {
  failures += isTrue ? 0 : 1;
  console.log(`${isTrue ? "ok  " : "FAIL"} ${name}${detail && ` (${detail})`}`);
}

const ruleOf = (rules, kind) => rules.kinds.find((r) => r.kind === kind);

function withRule(kind, change) {
  const rules = api.copyRules(api.sheet);
  Object.assign(ruleOf(rules, kind), change);
  return rules;
}

const idsOf = (result, kind) =>
  result.places.filter((p) => p.kind === kind).map((p) => p.id);

const gapBetween = (a, b) =>
  Math.hypot(a.x - b.x, a.y - b.y) - a.radius - b.radius;

/** The tests run over the sheet and over rules that differ a lot from it. */
const RULE_SETS = [
  api.sheet,
  withRule("questGiver", { oneFieldIn: 1, distanceToSame: 600 }),
  withRule("restingArea", { atLeastOnePer: 0.4, distanceToSame: 300 }),
  withRule("battleArea", { minRating: 1.5, groundSize: 40 }),
];
const RESULTS = RULE_SETS.flatMap((rules) =>
  SEEDS.map((seed) => ({ rules, result: api.allocate({ rules, seed }) })),
);

// ------------------------------------------------------------------- map

const bytes = readFileSync(new URL("map-data.js", import.meta.url)).length;
check("the map file is below 1.5 MB", bytes < 1.5e6, `${bytes} bytes`);
check(
  "neighbours know each other, no field has more than six",
  map.fields.every(
    (f) =>
      f.neighbours.length <= 6 &&
      f.neighbours.every((id) => map.fields[id].neighbours.includes(f.id)),
  ),
  `${map.fields.length} fields`,
);
const whole = map.regions.filter((r) => r.whole).length;
check(
  "no region has more than 49 fields, and whole ones exist",
  whole > 0 && map.regions.every((r) => r.fields.length <= 49),
  `${map.regions.length} regions, ${whole} whole`,
);
check(
  "every rating of a field lies between 0 and 3",
  map.fields.every((f) =>
    map.ratings.every((r) => f.ratings[r] >= 0 && f.ratings[r] <= 3),
  ),
);

// ---------------------------------------------------------------- places

const plain = JSON.stringify(api.sheet);
check(
  "the same input gives the same places",
  RESULTS.every(
    ({ rules, result }) =>
      JSON.stringify(api.allocate({ rules, seed: result.seed })) ===
      JSON.stringify(result),
  ),
);
check(
  "another seed gives other places",
  new Set(SEEDS.map((seed) => JSON.stringify(api.allocate({ seed }).places)))
    .size === SEEDS.length,
);

let lost = 0;
let compared = 0;
for (const { kind } of api.sheet.kinds) {
  for (const seed of SEEDS) {
    let more = null;
    for (const oneFieldIn of SHARES) {
      const rules = withRule(kind, { oneFieldIn });
      const now = idsOf(api.allocate({ rules, seed }), kind);
      lost += more ? now.filter((id) => !more.includes(id)).length : 0;
      compared += more ? 1 : 0;
      more = now;
    }
  }
}
check(
  "a higher share never removes a place of the same kind",
  lost === 0,
  `${compared} steps between shares ${SHARES.join(", ")}`,
);

function brokenDistances({ rules, result }) {
  return result.places.filter((place, i) =>
    result.places.slice(0, i).some((other) => {
      const pair =
        place.kind === other.kind
          ? ruleOf(rules, place.kind).distanceToSame
          : api.pairRule(rules, place.kind, other.kind);
      const isFree = typeof pair !== "number" || place.guestOf === other.id;
      const isMarked = place.missing > 0 && place.by === "promise";
      return !isFree && !isMarked && gapBetween(place, other) < pair - 1e-6;
    }),
  ).length;
}
check(
  "every distance is kept, or the place is marked as shortened",
  RESULTS.every((run) => brokenDistances(run) === 0),
);
check(
  "a field holds one place, plus at most one guest that may lie inside it",
  RESULTS.every(({ rules, result }) =>
    map.fields.every((field) => {
      const here = result.places.filter((p) => p.field === field.id);
      const [host, guest] = here;
      return (
        here.length < 2 ||
        (here.length === 2 &&
          guest.guestOf === host.id &&
          host.guest === guest.id &&
          rules.overlap[`${guest.kind}|${host.kind}`] === "inside")
      );
    }),
  ),
);
function isClear({ x, y, radius }) {
  for (let i = 0; i < 32; i++) {
    const angle = (i * Math.PI) / 16;
    const px = x + Math.cos(angle) * radius;
    const py = y + Math.sin(angle) * radius;
    if (map.roomAt(px, py) === 0) {
      return false;
    }
  }
  return map.roomAt(x, y) > radius;
}
check(
  "no place stands on water, on a building or on ground that does not fit",
  RESULTS.every(({ rules, result }) =>
    result.places.every((p) => {
      const rule = ruleOf(rules, p.kind);
      return (
        isClear(p) &&
        p.rating >= (rule.minRating ?? 1) &&
        p.slope <= (rule.maxSlope ?? Infinity)
      );
    }),
  ),
);
check(
  "a kind that is not in a field has exactly one reason there",
  RESULTS.every(({ rules, result }) =>
    map.fields.every((field) =>
      rules.kinds.every(({ kind }) => {
        const isHere = result.places.some(
          (p) => p.kind === kind && p.field === field.id,
        );
        return isHere !== Boolean(result.reasons[field.id][kind]);
      }),
    ),
  ),
);
const seen = new Set(
  RESULTS.flatMap(({ result }) =>
    result.reasons.flatMap((r) => Object.values(r).map((x) => x.why)),
  ),
);
check("every reason occurs", seen.size === 6, [...seen].sort().join(", "));

const base = api.allocate({ seed: 1 });
const raised = [1, 1.5, 2].map((minRating) =>
  api.allocate({ rules: withRule("restingArea", { minRating }), seed: 1 }),
);
const fitting = raised.map((r) => r.counts.restingArea.fitting);
check(
  "a higher lowest rating leaves fewer fields that fit",
  fitting[0] > fitting[1] && fitting[1] > fitting[2],
  `resting area at 1, 1.5, 2: ${fitting.join(", ")} fields, ` +
    `${raised.map((r) => r.counts.restingArea.reached).join(", ")} places`,
);
const change = api.diff(base, raised[2]);
check(
  "diff adds up",
  change.went.length + change.stayed.length === base.places.length &&
    change.came.length + change.stayed.length === raised[2].places.length,
  `${change.went.length} went, ${change.came.length} came, ` +
    `${change.stayed.length} stayed, ${change.moved.length} of them moved`,
);
check("no call changes the sheet", JSON.stringify(api.sheet) === plain);

// --------------------------------------------------------------- loading

const steps = Array.from({ length: 21 }, (_, i) => api.loadingState(i / 20));
check(
  "loading goes from nothing to everything and takes nothing back",
  steps[0].decided.length === 0 &&
    steps[20].waiting.length === 0 &&
    steps.every(
      (s, i) =>
        i === 0 || steps[i - 1].decided.every((id) => s.decided.includes(id)),
    ),
  steps
    .filter((_, i) => i % 4 === 0)
    .map((s) => s.decided.length)
    .join(", "),
);

// ------------------------------------------------------------------ time

function timeOf(run, count) {
  const times = [];
  for (let i = 0; i < count; i++) {
    const start = performance.now();
    run(i);
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  return { middle: times[count >> 1], slowest: times[count - 1] };
}
const ms = (t) =>
  `middle ${t.middle.toFixed(1)} ms, slowest ${t.slowest.toFixed(1)} ms`;
// Every call here has a value never seen before, so nothing is remembered.
const dragGround = timeOf(
  (i) =>
    api.allocate({
      rules: withRule("restingArea", { minRating: 1 + (i + 0.5) / 100 }),
      seed: 1,
    }),
  60,
);
const dragShare = timeOf(
  (i) =>
    api.allocate({
      rules: withRule("restingArea", { oneFieldIn: 1 + (i % 20) }),
      seed: 1,
    }),
  60,
);
const dragSize = timeOf(
  (i) =>
    api.allocate({
      rules: withRule("restingArea", { groundSize: 5 + i / 2 }),
      seed: 1,
    }),
  60,
);
const newSeed = timeOf((i) => api.allocate({ seed: 5000 + i }), 60);
check(
  "dragging the lowest rating: below 30 ms",
  dragGround.middle < 30,
  ms(dragGround),
);
check("dragging the share: below 30 ms", dragShare.middle < 30, ms(dragShare));
check(
  "dragging the ground size: below 30 ms",
  dragSize.middle < 30,
  ms(dragSize),
);
check("a new seed: below 30 ms", newSeed.middle < 30, ms(newSeed));

// A busy computer slows every call down, so say how fast it is right now.
const fixedWork = timeOf(() => {
  let sum = 0;
  for (let i = 0; i < 1e7; i++) {
    sum += i % 7;
  }
  return sum;
}, 9);
console.log(`     (ten million additions take ${ms(fixedWork)} right now)`);

console.log("\nThe sheet with seed 1:");
for (const [kind, c] of Object.entries(base.counts)) {
  console.log(
    `  ${kind}: ${c.fitting} of ${c.fields} fields fit, asked ${c.asked}, ` +
      `reached ${c.reached} (${c.byPromise} by promise, ` +
      `${c.shortened} shortened, ${c.guests} guests)`,
  );
}
console.log(failures === 0 ? "\nAll checks passed." : `\n${failures} failed.`);
process.exitCode = failures === 0 ? 0 : 1;
