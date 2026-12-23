/**
 * What a kind looks like, and every value a person can change, in plain words.
 * A kind is told apart by its outline and its symbol first, by colour second.
 */
globalThis.BeforeAfter = {};

(function (app) {
  "use strict";

  const star = (points, outer, inner) => {
    const corners = [];
    for (let i = 0; i < points * 2; i++) {
      const angle = (Math.PI * i) / points - Math.PI / 2;
      const r = i % 2 ? inner : outer;
      corners.push(
        `${(12 + Math.cos(angle) * r).toFixed(2)} ${(12 + Math.sin(angle) * r).toFixed(2)}`,
      );
    }
    return `M${corners.join("L")}Z`;
  };

  const LIGHT = "#fff";
  const DARK = "#1b1f2c";

  /** Outline and symbol are drawn in a box of 24 by 24. */
  const looks = {
    restingArea: {
      short: "Rest",
      one: "resting area",
      many: "resting areas",
      color: "#0f9f86",
      ink: LIGHT,
      size: 1,
      outline: "M12 1.2a10.8 10.8 0 1 1 0 21.6a10.8 10.8 0 1 1 0-21.6Z",
      symbol: {
        fill: "M10.6 5.6a6.6 6.6 0 1 0 7.8 8.6A5.9 5.9 0 0 1 10.6 5.6Z",
      },
    },
    questGiver: {
      short: "Quest",
      one: "quest giver",
      many: "quest givers",
      color: "#6d35c4",
      ink: LIGHT,
      size: 1,
      outline:
        "M5 1.6h14a3.6 3.6 0 0 1 3.6 3.6v9.2A3.6 3.6 0 0 1 19 18h-3.6L12 22.8 8.6 18H5a3.6 3.6 0 0 1-3.6-3.6V5.2A3.6 3.6 0 0 1 5 1.6Z",
      symbol: {
        fill: "M10.5 4.4h3l-.5 6.4h-2ZM12 12.2a1.6 1.6 0 1 1 0 3.2a1.6 1.6 0 1 1 0-3.2Z",
      },
    },
    rareBattle: {
      short: "Rare",
      one: "rare battle",
      many: "rare battles",
      color: "#a81250",
      ink: LIGHT,
      size: 1.4,
      outline: star(8, 11.8, 8.9),
      symbol: {
        line: "M7.4 7.4l8 8M16.6 7.4l-8 8M7.2 13.6l3.2 3.2M16.8 13.6l-3.2 3.2",
      },
    },
    battleArea: {
      short: "Battle",
      one: "battle area",
      many: "battle areas",
      color: "#c26a45",
      ink: LIGHT,
      size: 1.14,
      outline: "M12 1l10 3v7.6c0 5.6-4.2 9.8-10 11.6C6.2 21.4 2 17.2 2 11.6V4Z",
      symbol: { line: "M12 5.4v9.2M8.6 13.8h6.8M12 14.6v4" },
    },
    spawnPoint: {
      short: "Spawn",
      one: "spawn point",
      many: "spawn points",
      color: "#58b0f0",
      ink: DARK,
      size: 0.96,
      outline:
        "M12 1.4c.9 0 1.7.5 2.2 1.3l8.4 15.6c.9 1.7-.3 3.8-2.2 3.8H3.6c-1.9 0-3.1-2.1-2.2-3.8L9.8 2.7c.5-.8 1.3-1.3 2.2-1.3Z",
      symbol: {
        fill: "M12 8.6l1.5 4.5 4.5 1.5-4.5 1.5-1.5 4.5-1.5-4.5L6 14.6l4.5-1.5Z",
      },
    },
    treasureReward: {
      short: "Treasure",
      one: "treasure",
      many: "treasures",
      color: "#c8b400",
      ink: DARK,
      size: 0.92,
      outline: "M12 .8L23.2 12 12 23.2.8 12Z",
      symbol: { fill: "M8.6 7.8h6.8l2.6 3.6L12 17.8 6 11.4Z" },
    },
  };

  /** A symbol as inline SVG, for everything outside the map. */
  function icon(kind, variant = "now") {
    const look = looks[kind];
    const ghost = variant === "went";
    const ink = ghost ? "#5d6272" : look.ink;
    const { fill, line } = look.symbol;
    return (
      `<svg class="icon icon-${variant}" viewBox="-2 -2 28 28" aria-hidden="true">` +
      `<path d="${look.outline}" fill="${ghost ? "#e4e6ec" : look.color}" ` +
      `stroke="${ghost ? "#5d6272" : "#fff"}" stroke-width="2" stroke-linejoin="round" ` +
      `${ghost ? 'stroke-dasharray="3.5 2.5"' : ""}/>` +
      (fill ? `<path d="${fill}" fill="${ink}"/>` : "") +
      (line
        ? `<path d="${line}" fill="none" stroke="${ink}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`
        : "") +
      `</svg>`
    );
  }

  // ----------------------------------------------------------------- words

  function ordinal(n) {
    const tens = n % 100;
    if (tens > 10 && tens < 14) {
      return `${n}th`;
    }
    return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
  }

  const everyField = (n) => (n <= 1 ? "every" : `every ${ordinal(n)}`);
  const capital = (text) => text[0].toUpperCase() + text.slice(1);
  const nameFor = (kind, count) =>
    count === 1 ? looks[kind].one : looks[kind].many;

  const GROUND = {
    restingArea: "resting",
    battleArea: "battles",
    questGiver: "quests",
    spawnPoint: "spawning",
    treasureReward: "treasure",
  };

  // ---------------------------------------------------------------- values

  const range = (from, to, step) => {
    const list = [];
    for (let i = 0; from + i * step <= to + step / 10; i++) {
      list.push(Math.round((from + i * step) * 100) / 100);
    }
    return list;
  };

  const ANY = 999;

  /**
   * One entry per value of a kind. `read` turns a blank cell into the value it
   * stands for, `write` puts a value back; `say` splits a sentence so that the
   * value in the middle can stand out.
   */
  const values = [
    {
      id: "often",
      name: "How often",
      stops: [1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 15, 20, 25, 30, 40],
      read: (rule) => rule.oneFieldIn,
      write: (rule, v) => (rule.oneFieldIn = v),
      short: (v) => everyField(v),
      say: (v) => ["Asks for ", everyField(v), " field with good ground"],
      ends: ["everywhere", "rare"],
    },
    {
      id: "rating",
      name: "Lowest rating",
      stops: range(0, 2.5, 0.1),
      read: (rule) => rule.minRating ?? 1,
      write: (rule, v) => (rule.minRating = v),
      short: (v) => v.toFixed(1),
      say: (v) => ["Ground rated ", v.toFixed(1), " of 3 or better"],
      ends: ["any ground", "only the best"],
      hint: "1 is average.",
    },
    {
      id: "apart",
      name: "To the next one",
      stops: [
        0, 25, 50, 75, 100, 125, 150, 175, 200, 250, 300, 350, 400, 500, 600,
      ],
      read: (rule) => rule.distanceToSame ?? 0,
      write: (rule, v) => (rule.distanceToSame = v || null),
      short: (v) => (v ? `${v} m` : "any"),
      say: (v) =>
        v
          ? ["At least ", `${v} m`, " to the next one"]
          : ["", "Any distance", " to the next one"],
      ends: ["close together", "far apart"],
    },
    {
      id: "size",
      name: "Ground",
      stops: [2, 3, 4, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50, 60, 80, 100],
      read: (rule) => rule.groundSize,
      write: (rule, v) => (rule.groundSize = v),
      short: (v) => `${v} m`,
      say: (v) => ["Needs free ground ", `${v} m`, " across"],
      ends: ["small", "large"],
    },
    {
      id: "promise",
      name: "Promise",
      stops: [ANY, 2, 1, 0.5],
      read: (rule) => rule.atLeastOnePer ?? ANY,
      write: (rule, v) => (rule.atLeastOnePer = v === ANY ? null : v),
      short: (v) => (v === ANY ? "none" : `1 per ${v} km`),
      say: (v) =>
        v === ANY
          ? ["", "No promise", ", only chance"]
          : ["At least one ", `every ${v} km`, ", even if too close"],
      ends: ["only chance", "never far to walk"],
      labels: true,
    },
    {
      id: "slope",
      name: "Steepest slope",
      stops: [5, 10, 15, 20, 25, 30, 40, 50, 60, ANY],
      read: (rule) => rule.maxSlope ?? ANY,
      write: (rule, v) => (rule.maxSlope = v === ANY ? null : v),
      short: (v) => (v === ANY ? "any" : `${v} %`),
      say: (v) =>
        v === ANY
          ? ["", "Any slope", " will do"]
          : ["Not steeper than ", `${v} %`, ""],
      ends: ["flat only", "any slope"],
    },
    {
      id: "best",
      name: "Which spot",
      stops: [false, true],
      read: (rule) => Boolean(rule.bestGroundFirst),
      write: (rule, v) => (rule.bestGroundFirst = v),
      short: (v) => (v ? "the best" : "any good one"),
      say: (v) =>
        v
          ? ["Takes ", "the best spot", " of its field"]
          : ["Takes ", "any good spot", " of its field"],
      ends: ["", ""],
      labels: true,
    },
    {
      id: "ground",
      name: "Good ground for",
      stops: [
        "restingArea",
        "battleArea",
        "questGiver",
        "spawnPoint",
        "treasureReward",
      ],
      read: (rule) => rule.ratingColumn ?? rule.kind,
      write: (rule, v) => (rule.ratingColumn = v === rule.kind ? null : v),
      short: (v) => GROUND[v],
      say: (v) => ["Looks for ground good for ", GROUND[v], ""],
      ends: ["", ""],
      labels: true,
    },
    {
      id: "turn",
      name: "Who picks first",
      stops: [1, 2, 3, 4, 5, 6, 7],
      read: (rule) => rule.priority,
      write: (rule, v) => (rule.priority = v),
      short: (v) => `turn ${v}`,
      say: (v) => ["Picks its ground in ", `turn ${v}`, ""],
      ends: ["picks first", "takes what is left"],
      hint: "Promises come before all.",
    },
  ];

  /** The one value of a pair of kinds, home of everything in `Overlap`. */
  const pairValue = {
    id: "pair",
    stops: ["inside", "apart", 10, 20, 30, 50, 75, 100, 150, 200, 300],
    short: (v) => ({ inside: "inside", apart: "not one field" })[v] ?? `${v} m`,
    say: (v, small, large) => {
      if (v === "inside") {
        return [
          `A ${looks[small].one} may lie `,
          "inside",
          ` a ${looks[large].one}`,
        ];
      }
      return v === "apart"
        ? ["", "Never in the same field", ""]
        : ["At least ", `${v} m`, " between them"];
    },
    ends: ["may overlap", "far apart"],
  };

  const valueOf = (id) => values.find((value) => value.id === id);

  Object.assign(app, {
    looks,
    kinds: Object.keys(looks),
    icon,
    ordinal,
    everyField,
    capital,
    nameFor,
    values,
    valueOf,
    pairValue,
  });
})(globalThis.BeforeAfter);
