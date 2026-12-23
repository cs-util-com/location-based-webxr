/**
 * How the kinds look and how their rules are said: symbols, colours, the stops
 * each value can take, and the words around them. No page, no state.
 * One global, `AreaKinds`.
 */
globalThis.AreaKinds = (function () {
  const map = globalThis.AreaMap;
  const { sheet } = globalThis.AreaPlaces;

  // -------------------------------------------------------------- symbols

  function burst(points, outer, inner) {
    const corners = [];
    for (let i = 0; i < points * 2; i++) {
      const angle = (Math.PI * i) / points - Math.PI / 2;
      const r = i % 2 === 0 ? outer : inner;
      corners.push(
        `${(Math.cos(angle) * r).toFixed(2)} ${(Math.sin(angle) * r).toFixed(2)}`,
      );
    }
    return `M${corners.join("L")}Z`;
  }

  // Drawn around 0,0 in a box of about 26 units. `fill` and `line` make the
  // white sign on the coloured shape.
  const LOOKS = {
    restingArea: {
      short: "Resting",
      many: "resting areas",
      color: "#2c7a4b",
      size: 1,
      shape: "M-11 0a11 11 0 1 0 22 0a11 11 0 1 0-22 0Z",
      fill: "M-5 5C-7.5-2.5-1-7 6.5-6.5C7 1.5 2.5 7-5 5Z",
      line: "M-7 7.5L-4 4",
    },
    questGiver: {
      short: "Quest",
      many: "quest givers",
      color: "#6847b5",
      size: 1.02,
      shape:
        "M-5-11h10a6 6 0 0 1 6 6v6a6 6 0 0 1-6 6h-1.5L0 12.500L-3.500 7H-5a6 6 0 0 1-6-6v-6a6 6 0 0 1 6-6Z",
      fill: "M-1.800-7.500h3.600l-.6 6.300h-2.400ZM-1.700 2.200a1.700 1.700 0 1 0 3.400 0a1.700 1.700 0 1 0-3.400 0Z",
      line: "",
    },
    rareBattle: {
      short: "Rare",
      many: "rare battles",
      color: "#2d2036",
      size: 1.3,
      shape: burst(9, 13.5, 10.2),
      fill: "M-6.500 5V-4L-3-.500L0-6L3-.500L6.500-4V5Z",
      line: "",
    },
    battleArea: {
      short: "Battle",
      many: "battle areas",
      color: "#b2352c",
      size: 1.12,
      shape:
        "M0-12C3-9.800 6.500-9 10-9V0C10 6.500 5.500 10.500 0 13C-5.500 10.500-10 6.500-10 0V-9C-6.500-9-3-9.800 0-12Z",
      fill: "",
      line: "M-5-5.500L4.500 5M5-5.500L-4.500 5M1.800 5.500L5.500 2M-1.800 5.500L-5.500 2",
    },
    spawnPoint: {
      short: "Spawn",
      many: "spawn points",
      color: "#1a6f9e",
      size: 0.96,
      shape: "M0-13L13 0L0 13L-13 0Z",
      fill: "M0-7.500L1.900-1.900L7.500 0L1.900 1.900L0 7.500L-1.900 1.900L-7.500 0L-1.900-1.900Z",
      line: "",
    },
    treasureReward: {
      short: "Treasure",
      many: "treasures",
      color: "#8a6a10",
      size: 0.88,
      shape:
        "M-7.500-10.500h15a3 3 0 0 1 3 3v15a3 3 0 0 1-3 3h-15a3 3 0 0 1-3-3v-15a3 3 0 0 1 3-3Z",
      fill: "M-6.500-1.800L-3.500-6H3.500L6.500-1.800L0 6.500Z",
      line: "",
    },
  };

  /** The symbol as inline SVG, for cards and lists. */
  function icon(kind, className = "") {
    const look = LOOKS[kind];
    return `<svg class="sym ${className}" viewBox="-15 -15 30 30" aria-hidden="true">
      <path d="${look.shape}" fill="${look.color}" stroke="#fff" stroke-width="1.8" stroke-linejoin="round" />
      ${look.fill ? `<path d="${look.fill}" fill="#fff" />` : ""}
      ${look.line ? `<path d="${look.line}" fill="none" stroke="#fff" stroke-width="1.9" stroke-linecap="round" />` : ""}
    </svg>`;
  }

  // ---------------------------------------------------------------- words

  const labelOf = (kind) =>
    sheet.kinds.find((rule) => rule.kind === kind).label;
  const lower = (kind) => labelOf(kind).toLowerCase();
  const withArticle = (kind) =>
    `${/^[aeiou]/i.test(labelOf(kind)) ? "an" : "a"} ${lower(kind)}`;
  const howMany = (n, kind) =>
    `${n} ${n === 1 ? lower(kind) : LOOKS[kind].many}`;

  function nth(n) {
    const tens = n % 100;
    if (tens > 10 && tens < 14) {
      return `${n}th`;
    }
    return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
  }
  const every = (n) => (n <= 1 ? "every" : `every ${nth(n)}`);

  const range = (from, to, step) => {
    const list = [];
    for (let v = from; v <= to + step / 1000; v += step) {
      list.push(Math.round(v * 100) / 100);
    }
    return list;
  };

  // --------------------------------------------------------------- values

  /** Who chooses right after this kind, by turn. */
  function nextInTurn(rule, rules) {
    const order = [...rules.kinds].sort((a, b) => a.priority - b.priority);
    return order[order.findIndex((one) => one.kind === rule.kind) + 1];
  }

  /**
   * One entry per value of a kind, in the order they matter.
   * - `stops`: what the dial can stand on. `null` is a blank cell.
   * - `blank`: what a blank cell means, when that is one of the stops.
   * - `tile`: the value in two words. `say`: the whole sentence, the value in
   *   <b>. `tick`: the short text under a mark of the dial.
   */
  const VALUES = {
    oneFieldIn: {
      name: "How often",
      stops: [...range(1, 12, 1), 14, 16, 18, 20, 25, 30, 40],
      tile: (v) => (v === 1 ? "every field" : every(v)),
      tick: (v) => String(v),
      major: (v) => [1, 3, 5, 10, 20, 30, 40].includes(v),
      say: (v) => `Asks for <b>${every(v)}</b> field with good ground.`,
    },
    minRating: {
      name: "Good ground",
      stops: range(0, 3, 0.1),
      blank: 1,
      tile: (v) => `from ${v.toFixed(1)}`,
      tick: (v) => v.toFixed(1),
      major: (v) => v % 0.5 === 0,
      say: (v) =>
        v === 0
          ? "Any ground will do, <b>good or bad</b>."
          : `Ground must rate <b>${v.toFixed(1)}</b> or more, of 3.`,
    },
    distanceToSame: {
      name: "Next one",
      stops: [null, ...range(50, 400, 25), ...range(450, 1000, 50)],
      tile: (v) => (v ? `${v} m off` : "any distance"),
      tick: (v) => (v ? `${v} m` : "none"),
      major: (v) => !v || v % 100 === 0,
      say: (v, rule) =>
        v
          ? `At least <b>${v} m</b> to the next ${lower(rule.kind)}.`
          : `The next ${lower(rule.kind)} may be <b>at any distance</b>.`,
    },
    groundSize: {
      name: "Size",
      stops: [...range(2, 10, 1), ...range(12, 30, 2), 35, 40, 45, 50, 60],
      tile: (v) => `${v} m wide`,
      tick: (v) => `${v} m`,
      major: (v) => [2, 6, 10, 20, 30, 40, 60].includes(v),
      say: (v) => `Needs a free round spot, <b>${v} m</b> across.`,
    },
    maxSlope: {
      name: "Steepness",
      stops: [...range(2, 60, 2), null],
      tile: (v) => (v === null ? "any slope" : `up to ${v} %`),
      tick: (v) => (v === null ? "any" : `${v} %`),
      major: (v) => v === null || v % 10 === 0,
      say: (v) =>
        v === null
          ? "May stand on <b>any slope</b>."
          : `Not where the ground is steeper than <b>${v} %</b>.`,
    },
    atLeastOnePer: {
      name: "Promise",
      stops: [null, 2, 1, 0.4],
      tile: (v) => (v ? `1 per ${v === 0.4 ? "400 m" : `${v} km`}` : "none"),
      tick: (v) => (v ? (v === 0.4 ? "400 m" : `${v} km`) : "none"),
      major: () => true,
      say: (v) =>
        v
          ? `At least one in <b>every ${v === 0.4 ? "400 m" : `${v} km`}</b>, even if a distance gets shorter.`
          : "<b>No promise:</b> some parts of town may have none.",
    },
    priority: {
      name: "Turn",
      stops: range(1, 8, 1),
      tile: (v) => `chooses ${nth(v)}`,
      tick: (v) => nth(v),
      major: () => true,
      say: (v, rule, rules) => {
        const next = nextInTurn(rule, rules);
        return next
          ? `Chooses its ground <b>before ${lower(next.kind)}</b>.`
          : "Chooses its ground <b>last</b>, from what is left.";
      },
    },
    bestGroundFirst: {
      name: "Spot",
      stops: [false, true],
      tile: (v) => (v ? "the best one" : "any good one"),
      tick: (v) => (v ? "best" : "any good"),
      major: () => true,
      say: (v) =>
        v
          ? "Takes <b>the best spot</b> in its field."
          : "Takes <b>any good spot</b> in its field.",
    },
    ratingColumn: {
      name: "Judged as",
      stops: map.ratings,
      tile: (v) => LOOKS[v].short.toLowerCase(),
      tick: (v) => LOOKS[v].short.toLowerCase(),
      major: () => true,
      say: (v) => `Ground is judged as ground for <b>${LOOKS[v].many}</b>.`,
    },
  };

  /** What a cell stands for on the dial: blanks become their meaning. */
  function readValue(rule, key) {
    if (key === "ratingColumn") {
      return rule.ratingColumn ?? rule.kind;
    }
    return rule[key] ?? VALUES[key].blank ?? null;
  }

  /** The cell for a stop: back to a blank when the sheet has a blank there. */
  function writeValue(rules, kind, key, value) {
    const rule = rules.kinds.find((one) => one.kind === kind);
    const original = sheet.kinds.find((one) => one.kind === kind);
    rule[key] = readValue(original, key) === value ? original[key] : value;
  }

  // ------------------------------------------------- the pairs of `Overlap`

  const PAIR = {
    stops: [
      "inside",
      "apart",
      ...range(10, 100, 10),
      ...range(125, 300, 25),
      ...range(350, 500, 50),
    ],
    tick: (v) =>
      v === "inside" ? "inside" : v === "apart" ? "other field" : `${v} m`,
    major: (v) =>
      typeof v === "string" || v === 50 || (v % 100 === 0 && v < 1000),
    say: (v, key) => {
      const [small, large] = key.split("|");
      if (v === "inside") {
        return `One ${lower(small)} <b>may lie inside</b> ${withArticle(large)}.`;
      }
      return v === "apart"
        ? "Never both in <b>the same field</b>. No distance beyond that."
        : `At least <b>${v} m</b> between them.`;
    },
  };

  const sayPair = (v) =>
    v === "inside"
      ? "may lie inside"
      : v === "apart"
        ? "not in one field"
        : `${v} m`;

  return {
    LOOKS,
    VALUES,
    PAIR,
    order: sheet.kinds.map((rule) => rule.kind),
    icon,
    labelOf,
    lower,
    withArticle,
    howMany,
    every,
    sayPair,
    readValue,
    writeValue,
  };
})();
