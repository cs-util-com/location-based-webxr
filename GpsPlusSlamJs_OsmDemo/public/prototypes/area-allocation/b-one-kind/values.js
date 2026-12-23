/**
 * Every value of the sheet as a sentence with one part that can be dragged.
 * A value knows its stops from left to right, how to read and write itself in
 * the rules, and how to say itself. Nothing here touches the page.
 *
 * A sentence is a list of parts: text, `{ value }` for the part to drag, and
 * `{ kind }` for another kind, shown with its symbol.
 */
(() => {
  const { looks } = globalThis.OneKind;
  const { sheet, pairKey, copyRules } = globalThis.AreaPlaces;

  const ruleOf = (rules, kind) =>
    rules.kinds.find((rule) => rule.kind === kind);

  function nth(n) {
    const tail = n % 100 > 10 && n % 100 < 14 ? 0 : n % 10;
    return `${n}${["th", "st", "nd", "rd"][tail] ?? "th"}`;
  }

  const between = (from, to, step) => {
    const list = [];
    for (let i = 0; from + i * step <= to + 1e-9; i++) {
      list.push(Number((from + i * step).toFixed(2)));
    }
    return list;
  };

  // The sheet's own value is always one of the stops.
  function withSheet(stops, value) {
    if (stops.includes(value)) {
      return stops;
    }
    const at = stops.findIndex((stop) => stop !== null && stop > value);
    return at < 0
      ? [...stops, value]
      : [...stops.slice(0, at), value, ...stops.slice(at)];
  }

  // ------------------------------------------------- the columns of `Kinds`

  /** One value that is one column of a kind's row. `blank` stands for null. */
  function column(kind, field, more) {
    const own = ruleOf(sheet, kind);
    const { blank = null, stops, ...rest } = more;
    const fromSheet = own[field] ?? blank;
    const all = withSheet(stops, fromSheet);
    return {
      id: `${kind}.${field}`,
      kind,
      field,
      stops: () => all,
      read: (rules) => ruleOf(rules, kind)[field] ?? blank,
      write: (rules, value) => {
        ruleOf(rules, kind)[field] =
          value === blank && own[field] === null ? null : value;
      },
      ...rest,
    };
  }

  function columnsOf(kind) {
    const { many } = looks[kind];
    return [
      column(kind, "oneFieldIn", {
        group: "How many",
        title: "How often",
        stops: [...between(1, 12, 1), 14, 16, 18, 20, 25, 30, 40, 50],
        ends: ["everywhere", "rare"],
        short: (v) => (v === 1 ? "every field" : `every ${nth(v)} field`),
        say: (v) =>
          v === 1
            ? [{ value: "Every" }, " field that suits it gets one."]
            : [
                "About every ",
                { value: nth(v) },
                " field that suits it gets one.",
              ],
      }),
      column(kind, "atLeastOnePer", {
        group: "How many",
        title: "The promise",
        stops: [0.3, 1, 2, null],
        ends: ["close to everyone", "no promise"],
        short: (v) => {
          if (v === null) {
            return "no promise";
          }
          return v < 1 ? `one in ${v * 1000} m` : `one in ${v} km`;
        },
        say: (v) =>
          v === null
            ? ["There is ", { value: "no promise" }, " that one is near."]
            : [
                "There is always one within ",
                { value: v < 1 ? `${v * 1000} m` : `${v} km` },
                ".",
              ],
      }),
      column(kind, "groundSize", {
        group: "On what ground",
        title: "Size",
        stops: [2, 3, 4, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50, 60, 80],
        ends: ["tiny", "huge"],
        short: (v) => `${v} m across`,
        say: (v) => ["It takes ", { value: `${v} m` }, " of ground across."],
      }),
      column(kind, "ratingColumn", {
        group: "On what ground",
        title: "Good ground for",
        blank: ruleOf(sheet, kind).ratingColumn ?? kind,
        stops: globalThis.AreaMap.ratings,
        ends: ["", ""],
        short: (v) => looks[v].goodFor,
        say: (v) => [
          "It looks for ground that is good for ",
          { value: looks[v].goodFor },
          ".",
        ],
      }),
      column(kind, "minRating", {
        group: "On what ground",
        title: "Lowest rating",
        blank: 1,
        stops: between(0, 3, 0.1),
        ends: ["any ground", "only the best"],
        short: (v) => (v === 0 ? "any" : v.toFixed(1)),
        say: (v) =>
          v === 0
            ? [{ value: "Any rating" }, " of that ground will do."]
            : ["That ground is rated ", { value: v.toFixed(1) }, " or better."],
      }),
      column(kind, "maxSlope", {
        group: "On what ground",
        title: "Steepest slope",
        stops: [...between(5, 60, 5), null],
        ends: ["flat", "any slope"],
        short: (v) => (v === null ? "any" : `${v} %`),
        say: (v) =>
          v === null
            ? ["It can be ", { value: "any slope" }, "."]
            : ["It slopes ", { value: `${v} %` }, " at most."],
      }),
      column(kind, "bestGroundFirst", {
        group: "On what ground",
        title: "Which spot",
        stops: [false, true],
        ends: ["chance", "the best"],
        short: (v) => (v ? "the best" : "any good one"),
        say: (v) => [
          "In its field it takes ",
          { value: v ? "the best" : "any good" },
          " spot.",
        ],
      }),
      column(kind, "distanceToSame", {
        group: "How far apart",
        title: "To the next one",
        stops: [
          null,
          ...between(25, 100, 25),
          ...between(150, 600, 50),
          800,
          1000,
        ],
        ends: ["side by side", "far apart"],
        short: (v) => (v === null ? "no distance" : `${v} m`),
        say: (v) =>
          v === null
            ? [`Two ${many} can be `, { value: "side by side" }, "."]
            : [`Two ${many} are at least `, { value: `${v} m` }, " apart."],
      }),
    ];
  }

  // -------------------------------------------------- who picks its ground

  /** The place of one kind in the row of all kinds, first is 0. */
  function placeInRow(rules, kind, priority) {
    const at = rules.kinds.findIndex((rule) => rule.kind === kind);
    return rules.kinds.filter(
      (rule, i) =>
        i !== at &&
        (rule.priority < priority || (rule.priority === priority && i < at)),
    ).length;
  }

  /** One priority for every place in the row, whole numbers where they fit. */
  function prioritiesFor(rules, kind) {
    const others = rules.kinds
      .filter((rule) => rule.kind !== kind)
      .map((rule) => rule.priority)
      .sort((a, b) => a - b);
    const wanted = [ruleOf(rules, kind).priority, ruleOf(sheet, kind).priority];
    return [...others, null].map((_, i) => {
      const low = i > 0 ? others[i - 1] : Math.max(0, others[0] - 2);
      const high = others[i] ?? low + 2;
      const tries = [...wanted, Math.floor(low) + 1, (low + high) / 2];
      return tries.find((n) => placeInRow(rules, kind, n) === i) ?? low;
    });
  }

  function priorityOf(kind) {
    const value = {
      id: `${kind}.priority`,
      kind,
      field: "priority",
      group: "Who picks first",
      title: "Its turn",
      ends: ["picks first", "takes what is left"],
      stops: (rules) => prioritiesFor(rules, kind),
      read: (rules) => ruleOf(rules, kind).priority,
      write: (rules, priority) => {
        ruleOf(rules, kind).priority = priority;
      },
      short: (v, rules) => nth(placeInRow(rules, kind, v) + 1),
      say: (v, rules) => {
        const place = placeInRow(rules, kind, v);
        const before = rules.kinds
          .filter((rule) => rule.kind !== kind)
          .sort((a, b) => a.priority - b.priority)[place - 1];
        return [
          "It picks its ground ",
          { value: place === 0 ? "first" : nth(place + 1) },
          ...(before ? [", after the ", { kind: before.kind }] : []),
          ".",
        ];
      },
    };
    return value;
  }

  // ------------------------------------------------------- the pairs

  const PAIR_STOPS = ["inside", "apart", 10, 20, 30, 50, 75, 100, 150, 200];

  function sayPair(kind, other, v) {
    const name = looks[kind].one.replace(/^a/, "A");
    if (v === "inside") {
      return [`${name} `, { value: "may lie inside" }, " a ", { kind: other }];
    }
    if (v === "apart") {
      return [
        `${name} `,
        { value: "shares no field" },
        " with a ",
        { kind: other },
      ];
    }
    return [
      `${name} keeps `,
      { value: `${v} m` },
      " away from a ",
      { kind: other },
    ];
  }

  /** A pair lives with the kind named first in the sheet, the smaller one. */
  function pairValue(key) {
    const [kind, other] = key.split("|");
    return {
      id: key,
      kind,
      other,
      group: "How far apart",
      title: `To the ${looks[other].name}`,
      ends: ["inside", "far away"],
      stops: () => PAIR_STOPS,
      read: (rules) => rules.overlap[key],
      write: (rules, value) => {
        rules.overlap[key] = value;
      },
      short: (v) =>
        ({ inside: "may lie inside", apart: "shares no field" })[v] ?? `${v} m`,
      say: (v) => [...sayPair(kind, other, v), "."],
    };
  }

  // ---------------------------------------------------------- all of them

  const all = new Map();
  for (const { kind } of sheet.kinds) {
    for (const value of columnsOf(kind)) {
      all.set(value.id, value);
    }
    for (const key of Object.keys(sheet.overlap)) {
      if (key.startsWith(`${kind}|`)) {
        all.set(key, pairValue(key));
      }
    }
    all.set(`${kind}.priority`, priorityOf(kind));
  }

  const valuesOf = (kind) =>
    [...all.values()].filter((value) => value.kind === kind);

  /** The pairs of a kind that are changed at the other kind. */
  const pairsElsewhere = (kind) =>
    [...all.values()].filter((value) => value.other === kind);

  /** The value that decides a reason of "why is nothing here". */
  function valueBehind(reason, kind, otherKind, rules) {
    const fields = {
      notDrawn: "oneFieldIn",
      ratingTooLow: "minRating",
      tooSteep: "maxSlope",
      noRoom: "groundSize",
    };
    if (fields[reason.why]) {
      return `${kind}.${fields[reason.why]}`;
    }
    if (otherKind === kind) {
      return `${kind}.${reason.why === "tooNear" ? "distanceToSame" : "oneFieldIn"}`;
    }
    return pairKey(rules, kind, otherKind);
  }

  // ---------------------------------------- the changed values, and a link

  /** The rules of the sheet with the changed values on top. */
  function applyChanges(changes) {
    const rules = copyRules(sheet);
    for (const [id, value] of changes) {
      all.get(id).write(rules, value);
    }
    return rules;
  }

  const toText = (value) => (value === null ? "none" : String(value));

  /** Reads one value from a link; undefined when it makes no sense. */
  function fromText(value, text) {
    if (value.field === "priority") {
      const n = Number(text);
      return text !== "" && n >= 0 && n <= 20 ? n : undefined;
    }
    const stops = value.stops(sheet);
    const exact = stops.find((stop) => toText(stop) === text);
    if (exact !== undefined || text === "" || Number.isNaN(Number(text))) {
      return exact;
    }
    const numbers = stops.filter((stop) => typeof stop === "number");
    const far = (stop) => Math.abs(stop - Number(text));
    return numbers.sort((a, b) => far(a) - far(b))[0];
  }

  function toLink(changes, seed) {
    const params = new URLSearchParams();
    if (seed !== 1) {
      params.set("deal", String(seed));
    }
    for (const [id, value] of changes) {
      params.set(id.replace("|", "~"), toText(value));
    }
    return params.toString();
  }

  function fromLink(text) {
    const params = new URLSearchParams(text);
    const changes = new Map();
    for (const [key, given] of params) {
      const value = all.get(key.replace("~", "|"));
      const read = value && fromText(value, given);
      if (read !== undefined && read !== value.read(sheet)) {
        changes.set(value.id, read);
      }
    }
    const deal = Number(params.get("deal"));
    const isDeal = Number.isInteger(deal) && deal > 0 && deal < 1e6;
    return { changes, seed: isDeal ? deal : 1 };
  }

  Object.assign(globalThis.OneKind, {
    values: all,
    valuesOf,
    pairsElsewhere,
    valueBehind,
    applyChanges,
    toLink,
    fromLink,
    nth,
  });
})();
