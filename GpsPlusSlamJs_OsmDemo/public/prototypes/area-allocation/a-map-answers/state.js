/**
 * What the page remembers: the rules as they stand, the seed, and what was
 * changed. It answers with places and counts; it draws nothing.
 * One global, `AreaState`.
 */
globalThis.AreaState = (function () {
  const map = globalThis.AreaMap;
  const { sheet, copyRules, allocate, diff, loadingState } =
    globalThis.AreaPlaces;
  const { VALUES, PAIR, order, readValue, writeValue } = globalThis.AreaKinds;

  const state = {
    rules: copyRules(sheet),
    seed: 1,
    seedsBefore: [],
    // Fields whose map data is still on its way; null when all are there.
    waiting: null,
  };

  const ruleOf = (kind, rules = state.rules) =>
    rules.kinds.find((rule) => rule.kind === kind);

  // -------------------------------------------------------------- results

  const kept = new Map();

  /** The places for these rules; the last ones are remembered. */
  function resultOf(rules = state.rules, seed = state.seed) {
    const key = JSON.stringify([seed, rules]);
    let result = kept.get(key);
    kept.delete(key);
    result ??= allocate({ rules, seed });
    kept.set(key, result);
    if (kept.size > 40) {
      kept.delete(kept.keys().next().value);
    }
    return state.waiting ? onlyDecided(result) : result;
  }

  const NO_SPOT = new Set(["noRoom", "ratingTooLow", "tooSteep"]);

  /** The same result, counted over the fields that are decided so far. */
  function onlyDecided(result) {
    const isWaiting = state.waiting;
    const places = result.places.filter(({ field }) => !isWaiting.has(field));
    const decided = map.fields.filter(({ id }) => !isWaiting.has(id));
    const counts = {};
    for (const kind of order) {
      const all = result.counts[kind];
      const fitting = decided.filter(
        ({ id }) => !NO_SPOT.has(result.reasons[id][kind]?.why),
      ).length;
      const reached = places.filter((place) => place.kind === kind).length;
      counts[kind] = {
        ...all,
        fitting,
        reached,
        asked: Math.round(fitting / all.askedOneIn),
        reachedOneIn: reached ? fitting / reached : null,
      };
    }
    return { ...result, places, counts };
  }

  function setLoading(progress) {
    const { waiting } = loadingState(progress);
    state.waiting = waiting.length ? new Set(waiting) : null;
  }

  // -------------------------------------------------------------- changes

  /** Every value that differs from the sheet, in the order of the sheet. */
  function changes() {
    const list = [];
    for (const kind of order) {
      for (const key of Object.keys(VALUES)) {
        const was = readValue(ruleOf(kind, sheet), key);
        const now = readValue(ruleOf(kind), key);
        if (was !== now) {
          list.push({ kind, key, was, now });
        }
      }
    }
    for (const [pair, was] of Object.entries(sheet.overlap)) {
      const now = state.rules.overlap[pair];
      if (was !== now) {
        list.push({ pair, was, now });
      }
    }
    return list;
  }

  /** `at` is `{ kind, key }` or `{ pair }`, here and below. */
  function valueAt(at, rules = state.rules) {
    return at.pair
      ? rules.overlap[at.pair]
      : readValue(ruleOf(at.kind, rules), at.key);
  }

  function change(at, value, rules = state.rules) {
    if (at.pair) {
      rules.overlap[at.pair] = value;
    } else {
      writeValue(rules, at.kind, at.key, value);
    }
  }

  const sheetValue = (at) => valueAt(at, sheet);
  const putBack = (at) => change(at, sheetValue(at));

  /**
   * What a change is compared with: the rules as they stand, with only this
   * one value as the sheet has it. "sheet" compares with the whole sheet.
   * Null when there is no difference.
   */
  function before(at) {
    if (!at) {
      return null;
    }
    if (at === "sheet") {
      return changes().length ? resultOf(sheet) : null;
    }
    if (valueAt(at) === sheetValue(at)) {
      return null;
    }
    const rules = copyRules(state.rules);
    change(at, sheetValue(at), rules);
    return resultOf(rules);
  }

  // ----------------------------------------------------------------- seed

  function setSeed(seed) {
    if (seed !== state.seed) {
      state.seedsBefore.push(state.seed);
      state.seed = seed;
    }
  }

  function seedBack() {
    if (state.seedsBefore.length) {
      state.seed = state.seedsBefore.pop();
    }
  }

  // ----------------------------------------------------------------- link

  const asText = (value) => (value === null ? "blank" : String(value));

  /** Seed and changed values as the end of an address. */
  function toHash() {
    const parts = changes().map(
      (one) =>
        `${one.pair ? one.pair.replace("|", "~") : `${one.kind}.${one.key}`}=${asText(one.now)}`,
    );
    if (state.seed !== 1) {
      parts.unshift(`seed=${state.seed}`);
    }
    return parts.length ? `#${parts.join("&")}` : "";
  }

  function placeInRules(name) {
    const pair = name.replace("~", "|");
    if (pair in sheet.overlap) {
      return { at: { pair }, stops: PAIR.stops };
    }
    const [kind, key] = name.split(".");
    return order.includes(kind) && Object.hasOwn(VALUES, key ?? "")
      ? { at: { kind, key }, stops: VALUES[key].stops }
      : null;
  }

  /** Reads such an address; what it does not know is left as in the sheet. */
  function fromHash(hash) {
    // Some programs write the ~ of a link as %7E.
    for (const part of hash.slice(1).replace(/%7e/gi, "~").split("&")) {
      const [name, text = ""] = part.split("=");
      if (name === "seed" && /^\d{1,6}$/.test(text)) {
        state.seed = Number(text);
        continue;
      }
      const found = placeInRules(name);
      const value = found?.stops.find((stop) => asText(stop) === text);
      if (value !== undefined) {
        change(found.at, value);
      }
    }
  }

  return {
    state,
    ruleOf,
    resultOf,
    setLoading,
    changes,
    valueAt,
    change,
    sheetValue,
    putBack,
    putAllBack: () => {
      state.rules = copyRules(sheet);
    },
    before,
    diff,
    setSeed,
    seedBack,
    toHash,
    fromHash,
  };
})();
