/**
 * A small stand-in that puts places on the map of `map-data.js` from a rule
 * sheet, so that every changed value has a true effect in the prototypes. Pure
 * functions, no page needed. One global, `AreaPlaces`; see README.md.
 *
 * How it works: every kind has one fixed spot and one fixed random number per
 * field. First the promises are kept, region by region; then every kind, by
 * priority, takes the fields whose number is low enough and whose spot keeps
 * all distances. Because the numbers are fixed, a changed value changes only
 * what depends on it.
 */
globalThis.AreaPlaces = (function () {
  const map = globalThis.AreaMap;

  // ------------------------------------------------------------- the sheet

  const NO_LIMITS = {
    distanceToSame: null,
    atLeastOnePer: null,
    ratingColumn: null,
    minRating: null,
    maxSlope: null,
    bestGroundFirst: false,
  };

  const sheet = {
    kinds: [
      {
        ...NO_LIMITS,
        kind: "restingArea",
        label: "Resting area",
        note: "a quiet corner",
        priority: 2,
        groundSize: 10,
        oneFieldIn: 3,
        atLeastOnePer: 1,
        maxSlope: 30,
      },
      {
        ...NO_LIMITS,
        kind: "questGiver",
        label: "Quest giver",
        note: "someone has a task here",
        priority: 3,
        groundSize: 6,
        oneFieldIn: 10,
        distanceToSame: 150,
        atLeastOnePer: 1,
        bestGroundFirst: true,
      },
      {
        ...NO_LIMITS,
        kind: "rareBattle",
        label: "Rare battle",
        note: "rare, needs a lot of room",
        priority: 4,
        groundSize: 40,
        oneFieldIn: 20,
        distanceToSame: 300,
        ratingColumn: "battleArea",
      },
      {
        ...NO_LIMITS,
        kind: "battleArea",
        label: "Battle area",
        note: "open ground for a fight",
        priority: 5,
        groundSize: 20,
        oneFieldIn: 3,
        maxSlope: 30,
      },
      {
        ...NO_LIMITS,
        kind: "spawnPoint",
        label: "Spawn point",
        note: "something appears here",
        priority: 6,
        groundSize: 4,
        oneFieldIn: 5,
        minRating: 1.5,
      },
      {
        ...NO_LIMITS,
        kind: "treasureReward",
        label: "Treasure",
        note: "a small reward",
        priority: 7,
        groundSize: 3,
        oneFieldIn: 5,
      },
    ],
    // "row|column" of the tab: the smaller kind first, the larger one second.
    overlap: {
      "battleArea|rareBattle": "apart",
      "restingArea|rareBattle": 30,
      "restingArea|battleArea": 30,
      "questGiver|rareBattle": "apart",
      "questGiver|battleArea": "apart",
      "questGiver|restingArea": "apart",
      "spawnPoint|rareBattle": "apart",
      "spawnPoint|battleArea": "apart",
      "spawnPoint|restingArea": "apart",
      "spawnPoint|questGiver": "apart",
      "treasureReward|rareBattle": "inside",
      "treasureReward|battleArea": "inside",
      "treasureReward|restingArea": "apart",
      "treasureReward|questGiver": "apart",
      "treasureReward|spawnPoint": "apart",
    },
  };

  const copyRules = (rules) => ({
    kinds: rules.kinds.map((rule) => ({ ...rule })),
    overlap: { ...rules.overlap },
  });

  /** The key in `overlap` of two kinds, whichever way round they are given. */
  function pairKey(rules, a, b) {
    return `${a}|${b}` in rules.overlap ? `${a}|${b}` : `${b}|${a}`;
  }

  const pairRule = (rules, a, b) =>
    rules.overlap[pairKey(rules, a, b)] ?? "apart";

  // -------------------------------------------------------- fixed numbers

  /** A number from 0 to 1 that is always the same for the same text. */
  function numberFor(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) {
      h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    }
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  // --------------------------------------------------------------- spots

  const POINTS_PER_FIELD = 80;
  const FIELD_MARGIN = 6;
  const pointCache = new Map();
  const spotCache = new Map();

  /** The points one kind tries in one field, always the same ones. */
  function pointsFor(kind, field) {
    const key = `${kind}/${field.id}`;
    if (!pointCache.has(key)) {
      const points = [];
      for (let i = 0; i < POINTS_PER_FIELD; i++) {
        const angle = 2 * Math.PI * numberFor(`${key}/${i}/angle`);
        const out = Math.sqrt(numberFor(`${key}/${i}/out`));
        points.push([Math.cos(angle) * out, Math.sin(angle) * out]);
      }
      pointCache.set(key, points);
    }
    return pointCache.get(key);
  }

  const groundCache = new Map();

  /**
   * What lies under each tried point of one kind, per field, filled when it is
   * first asked for. Kept apart from the limits, so that dragging a lowest
   * rating or a steepest slope does not measure the ground again.
   */
  function groundsFor(rule) {
    const key = `${rule.kind}/${rule.groundSize}/${ratingOf(rule)}`;
    if (!groundCache.has(key)) {
      if (groundCache.size > 60) {
        groundCache.clear();
      }
      groundCache.set(
        key,
        map.fields.map(() => []),
      );
    }
    return groundCache.get(key);
  }

  /** The spot of one kind in one field, or the reason why there is none. */
  function findSpot(rule, field, grounds) {
    const radius = rule.groundSize / 2;
    const reach = map.fieldWidth / 2 - FIELD_MARGIN - radius;
    const minRating = rule.minRating ?? 1;
    const maxSlope = rule.maxSlope ?? Infinity;
    let spot = null;
    let bestRating = null;
    let flattest = null;
    const points = reach > 0 ? pointsFor(rule.kind, field) : [];
    const rating = ratingOf(rule);
    for (let i = 0; i < points.length; i++) {
      const x = field.x + points[i][0] * reach;
      const y = field.y + points[i][1] * reach;
      if (grounds[i] === undefined) {
        grounds[i] = map.groundUnder(rating, x, y, radius);
      }
      const ground = grounds[i];
      if (!ground) {
        continue;
      }
      bestRating = Math.max(bestRating ?? 0, ground.rating);
      if (ground.rating < minRating) {
        continue;
      }
      flattest = Math.min(flattest ?? Infinity, ground.slope);
      if (ground.slope > maxSlope) {
        continue;
      }
      if (!spot || ground.rating > spot.rating) {
        spot = { x, y, ...ground };
      }
      if (!rule.bestGroundFirst) {
        break;
      }
    }
    if (spot) {
      return { spot };
    }
    if (bestRating === null) {
      return { reason: { why: "noRoom", needed: rule.groundSize } };
    }
    if (flattest === null) {
      return {
        reason: { why: "ratingTooLow", best: bestRating, needed: minRating },
      };
    }
    return {
      reason: { why: "tooSteep", flattest, allowed: rule.maxSlope },
    };
  }

  const ratingOf = (rule) => rule.ratingColumn ?? rule.kind;

  /** All spots of one kind; kept, because most changes do not touch them. */
  function spotsFor(rule) {
    const key = [
      rule.kind,
      rule.groundSize,
      ratingOf(rule),
      rule.minRating ?? 1,
      rule.maxSlope,
      rule.bestGroundFirst,
    ].join("/");
    if (!spotCache.has(key)) {
      if (spotCache.size > 300) {
        spotCache.clear();
      }
      const grounds = groundsFor(rule);
      spotCache.set(
        key,
        map.fields.map((field) => findSpot(rule, field, grounds[field.id])),
      );
    }
    return spotCache.get(key);
  }

  // ------------------------------------------------------------ distances

  /** Free metres between the edges of two grounds. */
  const gapBetween = (a, b) =>
    Math.hypot(a.x - b.x, a.y - b.y) - a.radius - b.radius;

  function neededGap(rules, rule, otherKind) {
    if (rule.kind === otherKind) {
      return rule.distanceToSame ?? 0;
    }
    const pair = pairRule(rules, rule.kind, otherKind);
    return typeof pair === "number" ? pair : 0;
  }

  /** The place that is most too near, with the missing metres; null if none. */
  function worstNeighbour(rules, rule, candidate, places) {
    let worst = null;
    for (const place of places) {
      const needed = neededGap(rules, rule, place.kind);
      if (needed === 0) {
        continue;
      }
      const gap = gapBetween(candidate, place);
      const missing = Math.ceil(needed - gap);
      if (missing > 0 && (!worst || missing > worst.missing)) {
        worst = { place, needed, missing, distance: Math.max(0, gap) };
      }
    }
    return worst;
  }

  // ------------------------------------------------------------- allocate

  /**
   * The groups of fields a promise is counted in. A region cut by the rim of
   * the map counts only when at least half of it is there.
   */
  function promiseGroups(kilometres) {
    if (kilometres > 1.6) {
      return [map.fields];
    }
    if (kilometres >= 0.6) {
      return map.regions
        .filter((region) => region.fields.length >= 25)
        .map((region) => region.fields.map((id) => map.fields[id]));
    }
    const groups = new Map();
    for (const field of map.fields) {
      const group = groups.get(field.smallGroup) ?? [];
      group.push(field);
      groups.set(field.smallGroup, group);
    }
    return [...groups.values()].filter((group) => group.length >= 4);
  }

  function makePlace(rule, field, spot, by) {
    return {
      id: `${rule.kind}-${field.id}`,
      kind: rule.kind,
      field: field.id,
      x: spot.x,
      y: spot.y,
      radius: rule.groundSize / 2,
      rating: spot.rating,
      slope: spot.slope,
      by,
      missing: 0,
      missingTo: null,
      guestOf: null,
      guest: null,
    };
  }

  function keepPromises(state, rule) {
    const spots = spotsFor(rule);
    for (const group of promiseGroups(rule.atLeastOnePer)) {
      let best = null;
      for (const field of group) {
        const { spot } = spots[field.id];
        if (!spot || state.holder[field.id]) {
          continue;
        }
        const place = makePlace(rule, field, spot, "promise");
        const near = worstNeighbour(state.rules, rule, place, state.places);
        const missing = near?.missing ?? 0;
        const draw = state.draw(rule.kind, field.id);
        const isBetter =
          !best ||
          missing < best.missing ||
          (missing === best.missing && draw < best.draw);
        if (isBetter) {
          best = { place, near, missing, draw };
        }
      }
      if (!best) {
        state.brokenPromises.push({
          kind: rule.kind,
          fields: group.map((field) => field.id),
        });
        continue;
      }
      best.place.missing = best.missing;
      best.place.missingTo = best.near?.place.id ?? null;
      state.places.push(best.place);
      state.holder[best.place.field] = best.place;
    }
  }

  /** Null when the kind may stand in this field, else why it may not. */
  function checkHolder(state, rule, fieldId) {
    const host = state.holder[fieldId];
    if (!host) {
      return null;
    }
    const mayLieInside =
      state.rules.overlap[`${rule.kind}|${host.kind}`] === "inside";
    return mayLieInside && !host.guest
      ? null
      : { why: "takenBy", place: host.guest ?? host.id };
  }

  function tryChance(state, rule, field, spot) {
    const taken = checkHolder(state, rule, field.id);
    if (taken) {
      return taken;
    }
    const host = state.holder[field.id];
    const place = makePlace(rule, field, spot, "chance");
    const others = host
      ? state.places.filter((other) => other !== host)
      : state.places;
    const near = worstNeighbour(state.rules, rule, place, others);
    if (near) {
      return {
        why: "tooNear",
        place: near.place.id,
        distance: Math.round(near.distance),
        needed: near.needed,
      };
    }
    if (host) {
      place.guestOf = host.id;
      host.guest = place.id;
    } else {
      state.holder[field.id] = place;
    }
    state.places.push(place);
    return null;
  }

  function giveChances(state, rule) {
    const spots = spotsFor(rule);
    const share = 1 / Math.max(1, rule.oneFieldIn);
    const drawn = [];
    for (const field of map.fields) {
      const { spot, reason } = spots[field.id];
      const draw = state.draw(rule.kind, field.id);
      if (reason) {
        state.reasons[field.id][rule.kind] = reason;
      } else if (state.holder[field.id]?.kind === rule.kind) {
        continue;
      } else if (draw >= share) {
        state.reasons[field.id][rule.kind] = { why: "notDrawn" };
      } else {
        drawn.push({ field, spot, draw });
      }
    }
    // The lowest number goes first. A higher share only adds candidates at
    // the end of this row, so it never takes a place of the same kind away.
    drawn.sort((a, b) => a.draw - b.draw);
    for (const { field, spot } of drawn) {
      const reason = tryChance(state, rule, field, spot);
      if (reason) {
        state.reasons[field.id][rule.kind] = reason;
      }
    }
  }

  function countKind(state, rule) {
    const own = state.places.filter((place) => place.kind === rule.kind);
    const fitting = spotsFor(rule).filter((entry) => entry.spot).length;
    return {
      fields: map.fields.length,
      fitting,
      askedOneIn: rule.oneFieldIn,
      asked: Math.round(fitting / Math.max(1, rule.oneFieldIn)),
      reached: own.length,
      reachedOneIn: own.length > 0 ? fitting / own.length : null,
      byPromise: own.filter((place) => place.by === "promise").length,
      shortened: own.filter((place) => place.missing > 0).length,
      guests: own.filter((place) => place.guestOf).length,
    };
  }

  const drawCache = new Map();

  /** The random numbers of one seed: one per kind and field. */
  function drawsOf(seed) {
    if (!drawCache.has(seed)) {
      if (drawCache.size > 20) {
        drawCache.clear();
      }
      drawCache.set(seed, new Map());
    }
    const byKind = drawCache.get(seed);
    return (kind, fieldId) => {
      if (!byKind.has(kind)) {
        byKind.set(
          kind,
          map.fields.map((field) => numberFor(`${seed}/${kind}/${field.id}`)),
        );
      }
      return byKind.get(kind)[fieldId];
    };
  }

  function allocate({ rules = sheet, seed = 1 } = {}) {
    const state = {
      rules,
      draw: drawsOf(seed),
      places: [],
      holder: map.fields.map(() => null),
      reasons: map.fields.map(() => ({})),
      brokenPromises: [],
    };
    const inOrder = [...rules.kinds].sort((a, b) => a.priority - b.priority);
    for (const rule of inOrder) {
      if (rule.atLeastOnePer) {
        keepPromises(state, rule);
      }
    }
    for (const rule of inOrder) {
      giveChances(state, rule);
    }
    const counts = {};
    for (const rule of rules.kinds) {
      counts[rule.kind] = countKind(state, rule);
    }
    return {
      seed,
      places: state.places,
      counts,
      reasons: state.reasons,
      brokenPromises: state.brokenPromises,
    };
  }

  /** What changed from one result to another; a place is a kind in a field. */
  function diff(before, after) {
    const old = new Map(before.places.map((place) => [place.id, place]));
    const now = new Set(after.places.map((place) => place.id));
    const stayed = after.places.filter((place) => old.has(place.id));
    return {
      went: before.places.filter((place) => !now.has(place.id)),
      came: after.places.filter((place) => !old.has(place.id)),
      stayed,
      moved: stayed
        .map((place) => ({ from: old.get(place.id), to: place }))
        .filter(({ from, to }) => from.x !== to.x || from.y !== to.y),
    };
  }

  // -------------------------------------------------------- other states

  const NEAR_THE_MIDDLE = 450;

  /** When each field is decided: near ones one by one, then whole regions. */
  const decidedAt = (() => {
    const near = map.fields.map((field) => Math.hypot(field.x, field.y));
    const times = map.fields.map((field) => {
      if (near[field.id] < NEAR_THE_MIDDLE) {
        return near[field.id];
      }
      const { fields } = map.regions[field.region];
      const all = fields.reduce((sum, id) => sum + near[id], 0);
      return NEAR_THE_MIDDLE + all / fields.length;
    });
    const last = Math.max(...times);
    return times.map((time) => Math.max(0.001, time / last));
  })();

  function loadingState(progress) {
    const ids = map.fields.map((field) => field.id);
    return {
      decided: ids.filter((id) => decidedAt[id] <= progress),
      waiting: ids.filter((id) => decidedAt[id] > progress),
    };
  }

  const brokenSheet = [
    {
      tab: "Kinds",
      cell: "D7",
      found: "40 m",
      write: "write a number without a unit, for example 40",
    },
    {
      tab: "Kinds",
      cell: "E9",
      found: "often",
      write: "write a whole number of 1 or more, for example 5",
    },
    {
      tab: "Overlap",
      cell: "C7",
      found: "near",
      write: "write apart, inside, or a number of metres",
    },
  ];

  return {
    sheet,
    brokenSheet,
    copyRules,
    pairKey,
    pairRule,
    allocate,
    diff,
    loadingState,
  };
})();
