/**
 * The state of the page: the rules now, the rules before, the deal, and what
 * is picked. "Before" is one state for the whole page, either the sheet or the
 * rules before the last change, and it always has the same deal as "now", so
 * that a difference can only come from the rules.
 */
(function (app) {
  "use strict";

  const places = globalThis.AreaPlaces;
  const map = globalThis.AreaMap;

  const state = {
    rules: places.copyRules(places.sheet),
    seed: 1,
    olderSeeds: [],
    /** The rules before each change, the newest last. */
    history: [],
    base: "sheet",
    /** Rules at the start of a drag that is still going on. */
    dragStart: null,
    pick: { type: "all" },
    valueId: "often",
    panel: null,
    field: null,
    mode: "normal",
    decided: null,
  };

  const keyOf = (rules) => JSON.stringify(rules);
  const sheetKey = keyOf(places.sheet);

  // --------------------------------------------------------------- results

  const results = new Map();
  const timings = [];

  /** One result; kept, because a drag comes by the same values again. */
  function resultFor(rules, seed = state.seed) {
    const key = `${seed}/${keyOf(rules)}`;
    let result = results.get(key);
    if (result) {
      results.delete(key);
    } else {
      const start = performance.now();
      result = places.allocate({ rules, seed });
      timings.push(performance.now() - start);
    }
    results.set(key, result);
    if (results.size > 120) {
      results.delete(results.keys().next().value);
    }
    return result;
  }

  const isKnown = (rules) => results.has(`${state.seed}/${keyOf(rules)}`);

  const NO_GROUND = new Set(["ratingTooLow", "tooSteep", "noRoom"]);

  /** Counts over the decided fields only, while the map is still loading. */
  function countsSoFar(result) {
    const counts = {};
    for (const kind of app.kinds) {
      const { askedOneIn } = result.counts[kind];
      let fitting = 0;
      for (const id of state.decided) {
        const reason = result.reasons[id][kind];
        fitting += reason && NO_GROUND.has(reason.why) ? 0 : 1;
      }
      const reached = result.places.filter(
        (place) => place.kind === kind && state.decided.has(place.field),
      ).length;
      counts[kind] = {
        ...result.counts[kind],
        fitting,
        asked: Math.round(fitting / Math.max(1, askedOneIn)),
        reached,
        reachedOneIn: reached ? fitting / reached : null,
      };
    }
    return counts;
  }

  const countsOf = (result) =>
    state.decided ? countsSoFar(result) : result.counts;

  const isDecided = (place) => !state.decided || state.decided.has(place.field);

  // ---------------------------------------------------------------- before

  const lastRules = () => state.dragStart ?? state.history.at(-1) ?? null;

  /** Only worth a choice when the two possible "befores" differ. */
  function canCompareLast() {
    const last = lastRules();
    return Boolean(last) && keyOf(last) !== sheetKey;
  }

  const comparesLast = () => state.base === "last" && canCompareLast();

  const beforeRules = () => (comparesLast() ? lastRules() : places.sheet);

  let compared = null;

  /** Everything the page shows about now and before, worked out once. */
  function compare() {
    const now = resultFor(state.rules);
    const before = resultFor(beforeRules());
    if (
      compared?.now === now &&
      compared.before === before &&
      compared.decided === state.decided
    ) {
      return compared;
    }
    const diff = places.diff(before, now);
    compared = {
      now,
      before,
      decided: state.decided,
      nowPlaces: now.places.filter(isDecided),
      beforePlaces: before.places.filter(isDecided),
      nowCounts: countsOf(now),
      beforeCounts: countsOf(before),
      went: diff.went.filter(isDecided),
      came: diff.came.filter(isDecided),
      moved: diff.moved.filter(({ to }) => isDecided(to)),
      changed: keyOf(state.rules) !== keyOf(beforeRules()),
    };
    compared.cameIds = new Set(compared.came.map((place) => place.id));
    compared.wentIds = new Set(compared.went.map((place) => place.id));
    return compared;
  }

  // ---------------------------------------------------------------- values

  const ruleOf = (rules, kind) =>
    rules.kinds.find((rule) => rule.kind === kind);

  /** The two kinds of a pair as the sheet has them: smaller one, larger one. */
  const pairParts = (a, b) => places.pairKey(places.sheet, a, b).split("|");

  /** The value that is open: how to read it, write it, and whom it touches. */
  function openValue() {
    const { pick } = state;
    if (pick.type === "pair") {
      const [small, large] = pairParts(...pick.kinds);
      const key = `${small}|${large}`;
      const turn = (kind) => ruleOf(state.rules, kind).priority;
      return {
        value: app.pairValue,
        key,
        subject: turn(small) >= turn(large) ? small : large,
        read: (rules) => rules.overlap[key],
        write: (rules, v) => (rules.overlap[key] = v),
        say: (v) => app.pairValue.say(v, small, large),
      };
    }
    if (pick.type !== "kind") {
      return null;
    }
    const value = app.valueOf(state.valueId);
    return {
      value,
      key: `${pick.kind}.${value.id}`,
      subject: pick.kind,
      read: (rules) => value.read(ruleOf(rules, pick.kind)),
      write: (rules, v) => value.write(ruleOf(rules, pick.kind), v),
      say: value.say,
    };
  }

  /** The stops of the open value; a value between two stops gets its own. */
  function stopsOf(open) {
    const stops = [...open.value.stops];
    const inUse = [state.rules, beforeRules(), state.dragStart ?? state.rules];
    for (const v of inUse.map(open.read)) {
      if (!stops.includes(v)) {
        const at = stops.findIndex((s) => typeof s === "number" && s > v);
        stops.splice(at < 0 ? stops.length : at, 0, v);
      }
    }
    return stops;
  }

  const withValue = (open, v) => {
    const rules = places.copyRules(state.rules);
    open.write(rules, v);
    return rules;
  };

  /** Counts of the open value at one stop, or null when not known yet. */
  function countsAt(open, v, workItOut) {
    const rules = withValue(open, v);
    if (!workItOut && !isKnown(rules)) {
      return null;
    }
    return countsOf(resultFor(rules))[open.subject];
  }

  const sameRules = (a, b) => keyOf(a) === keyOf(b);

  function remember(before) {
    state.history.push(before);
    if (state.history.length > 60) {
      state.history.shift();
    }
  }

  /** One finished change of the rules. */
  function changeRules(rules) {
    if (!sameRules(rules, state.rules)) {
      remember(state.rules);
      state.rules = rules;
      saveToAddress();
    }
  }

  function endDrag() {
    const start = state.dragStart;
    state.dragStart = null;
    if (start && !sameRules(start, state.rules)) {
      remember(start);
      saveToAddress();
    }
  }

  // --------------------------------------------------- changes to the sheet

  /** Every value that differs from the sheet, with a way to put it back. */
  function changes() {
    const list = [];
    for (const kind of app.kinds) {
      const own = ruleOf(state.rules, kind);
      const asked = ruleOf(places.sheet, kind);
      for (const value of app.values) {
        const [from, to] = [value.read(asked), value.read(own)];
        if (from !== to) {
          list.push({
            kinds: [kind],
            name: value.name,
            from: value.short(from),
            to: value.short(to),
            code: [`${kind}.${value.id}`, String(to)],
            open: { pick: { type: "kind", kind }, valueId: value.id },
            putBack: (rules) => value.write(ruleOf(rules, kind), from),
          });
        }
      }
    }
    for (const [key, from] of Object.entries(places.sheet.overlap)) {
      const to = state.rules.overlap[key];
      if (from !== to) {
        const kinds = key.split("|");
        list.push({
          kinds,
          name: "Between them",
          from: app.pairValue.short(from),
          to: app.pairValue.short(to),
          code: [key, String(to)],
          open: { pick: { type: "pair", kinds } },
          putBack: (rules) => (rules.overlap[key] = from),
        });
      }
    }
    return list;
  }

  function putBack(change) {
    const rules = places.copyRules(state.rules);
    change.putBack(rules);
    changeRules(rules);
  }

  // -------------------------------------------------------------- the link

  function linkText() {
    const parts = new URLSearchParams();
    parts.set("no", String(state.seed));
    for (const { code } of changes()) {
      parts.set(...code);
    }
    return `#${parts}`;
  }

  function saveToAddress() {
    try {
      history.replaceState(null, "", linkText());
    } catch {
      // Some browsers forbid this for a page opened from disk; the link in
      // the list of changes still works there.
    }
  }

  /** A value from a link counts only when the slider could have made it. */
  function parseStop(value, text) {
    const stop = value.stops.find((s) => String(s) === text);
    if (stop !== undefined) {
      return stop;
    }
    const numbers = value.stops.filter((s) => typeof s === "number");
    const n = Number(text);
    const fits =
      numbers.length > 0 &&
      text.trim() !== "" &&
      n >= Math.min(...numbers) &&
      n <= Math.max(...numbers);
    return fits ? n : null;
  }

  function readPart(rules, name, text) {
    if (name in rules.overlap) {
      const v = parseStop(app.pairValue, text);
      if (v !== null) {
        rules.overlap[name] = v;
      }
      return;
    }
    const [kind, id] = name.split(".");
    const rule = ruleOf(rules, kind);
    const value = app.valueOf(id);
    const v = rule && value ? parseStop(value, text) : null;
    if (v !== null) {
      value.write(rule, v);
    }
  }

  const cleanSeed = (text) => {
    const n = Number.parseInt(text, 10);
    return Number.isFinite(n) && n >= 0 ? Math.min(n, 999999) : null;
  };

  function readFromAddress() {
    const rules = places.copyRules(places.sheet);
    for (const [name, text] of new URLSearchParams(location.hash.slice(1))) {
      if (name === "no") {
        state.seed = cleanSeed(text) ?? state.seed;
      } else {
        readPart(rules, name, text);
      }
    }
    state.rules = rules;
  }

  // -------------------------------------------------------------- the deal

  function deal(seed) {
    if (seed === null || seed === state.seed) {
      return false;
    }
    state.olderSeeds.push(state.seed);
    state.seed = seed;
    saveToAddress();
    return true;
  }

  function dealBack() {
    if (state.olderSeeds.length === 0) {
      return false;
    }
    state.seed = state.olderSeeds.pop();
    saveToAddress();
    return true;
  }

  function setProgress(progress) {
    state.decided =
      progress === null ? null : new Set(places.loadingState(progress).decided);
  }

  // --------------------------------------------------------------- reasons

  const nameWithA = (kind) => `a ${app.looks[kind].one}`;

  /** Never "1.0, needs 1.0": more digits when the short form looks equal. */
  const twoRatings = (best, needed) =>
    best.toFixed(1) === needed.toFixed(1)
      ? [best.toFixed(2), needed.toFixed(2)]
      : [best.toFixed(1), needed.toFixed(1)];

  const kindOfId = (id) => id.split("-")[0];

  const reasonTexts = {
    notDrawn: (r, rule) => ({
      text: `Good ground, but not drawn. It asks for ${app.everyField(rule.oneFieldIn)} field.`,
      valueId: "often",
    }),
    ratingTooLow: (r) => {
      const [best, needed] = twoRatings(r.best, r.needed);
      return {
        text: `Ground not good enough: ${best}, needs ${needed}.`,
        valueId: "rating",
      };
    },
    tooSteep: (r) => ({
      text: `Too steep: ${Math.ceil(r.flattest)} %, at most ${r.allowed} %.`,
      valueId: "slope",
    }),
    noRoom: (r) => ({
      text: `No free ground ${r.needed} m across.`,
      valueId: "size",
    }),
    takenBy: (r, rule) => ({
      text: `Taken by ${nameWithA(kindOfId(r.place))}.`,
      pair: [rule.kind, kindOfId(r.place)],
      place: r.place,
    }),
    tooNear: (r, rule) => {
      const other = kindOfId(r.place);
      const same = other === rule.kind;
      return {
        text: `Too near to ${same ? "the next one" : nameWithA(other)}: ${r.distance} m, needs ${r.needed} m.`,
        ...(same ? { valueId: "apart" } : { pair: [rule.kind, other] }),
        place: r.place,
        distance: r.distance,
      };
    },
  };

  /** Why a kind is not in a field, in words, and which value decides it. */
  function reasonFor(fieldId, kind) {
    const reason = compare().now.reasons[fieldId][kind];
    return reason
      ? reasonTexts[reason.why](reason, ruleOf(state.rules, kind))
      : null;
  }

  const placeById = (id) =>
    compare().nowPlaces.find((place) => place.id === id) ?? null;

  readFromAddress();

  /** A link opened in a page that is already open brings its own town. */
  window.addEventListener("hashchange", () => {
    state.history.push(state.rules);
    state.olderSeeds.push(state.seed);
    state.seed = 1;
    readFromAddress();
    app.render();
  });

  Object.assign(app, {
    state,
    map,
    compare,
    canCompareLast,
    comparesLast,
    beforeRules,
    openValue,
    stopsOf,
    withValue,
    countsAt,
    isKnown,
    resultFor,
    ruleOf,
    pairParts,
    changeRules,
    endDrag,
    changes,
    putBack,
    linkText,
    deal,
    dealBack,
    cleanSeed,
    setProgress,
    reasonFor,
    placeById,
    kindOfId,
    timings,
  });
})(globalThis.BeforeAfter);
