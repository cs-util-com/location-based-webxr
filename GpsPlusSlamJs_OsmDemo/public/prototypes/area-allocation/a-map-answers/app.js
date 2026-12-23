/**
 * The page: what is touched opens its card, what is changed is computed at
 * most once per frame and shown on the map, the card and the dock.
 */
(function () {
  const map = globalThis.AreaMap;
  const { sheet, pairKey, brokenSheet } = globalThis.AreaPlaces;
  const { LOOKS, order, icon, howMany, labelOf } = globalThis.AreaKinds;
  const memory = globalThis.AreaState;
  const cards = globalThis.AreaCards;
  const { put, kindOfId } = cards;
  const { state } = memory;

  const $ = (id) => document.getElementById(id);
  const deck = $("deck");
  const holder = $("card");
  const isCalm = matchMedia("(prefers-reduced-motion: reduce)");

  let card = null;
  let built = null;
  let trail = [];
  // The value whose effect the map shows; it outlives a look at a field.
  let compare = null;
  let lastKey = "oneFieldIn";
  let isHeld = false;
  let isPeeking = false;
  let isBroken = false;
  let lastDeal = null;
  // Where the map was before it drew back to show the whole town.
  let home = null;
  let hasSeenDial = false;
  let hasDrawnBack = false;
  let loadingSince = null;
  let model = null;
  let isStale = true;
  let frame = 0;

  // ------------------------------------------------------------ one frame

  function wake() {
    frame ||= requestAnimationFrame(tick);
  }

  /** Something the picture depends on has changed. */
  function refresh() {
    isStale = true;
    wake();
  }

  function tick(now) {
    frame = 0;
    if (loadingSince !== null) {
      stepLoading(now);
    }
    if (isStale) {
      isStale = false;
      model = makeModel(now);
      built?.update(model);
      updateDock();
      updateTop();
      view.setScene(makeScene());
    }
    const isMoving = view.draw(now);
    if (isMoving || fillAreas()) {
      wake();
    }
  }

  const born = new Map();
  let shownIds = null;
  let dealtAt = -Infinity;

  /** Remembers since when a place is there, so that new ones pop up. */
  function noteNewOnes(places, now) {
    const ids = new Set(places.map((place) => place.id));
    for (const place of places) {
      if (!shownIds || !shownIds.has(place.id)) {
        const isDeal = now - dealtAt < 60 || !shownIds;
        const wait = isDeal ? Math.hypot(place.x, place.y) * 0.4 : 0;
        born.set(place.id, isCalm.matches ? -Infinity : now + wait);
      }
    }
    shownIds = ids;
  }

  function makeModel(now) {
    const result = memory.resultOf();
    const before = memory.before(compare);
    noteNewOnes(result.places, now);
    const place = result.places.find((one) => one.id === card?.place) ?? null;
    return {
      now: result,
      before,
      change: before && memory.diff(before, result),
      place,
      area: place && areaOf(place, !isHeld || areaCost < 14),
      metres: metresOfPair(result),
      lastDeal,
    };
  }

  function metresOfPair(result) {
    const [a, b] = (card?.ids ?? []).map((id) =>
      result.places.find((place) => place.id === id),
    );
    return a && b ? view.gap(a, b) : undefined;
  }

  // ----------------------------------------------- the ground behind them

  const areas = new Map();
  let areaCost = 10;
  let lastArea = null;

  /** The joined good ground of a place; the last one while there is no time. */
  function areaOf(place, mayMeasure) {
    const rule = memory.ruleOf(place.kind);
    const rating = rule.ratingColumn ?? rule.kind;
    const minRating = rule.minRating ?? 1;
    const key = [place.x, place.y, rating, minRating, rule.maxSlope].join("/");
    if (!areas.has(key) && mayMeasure) {
      const start = performance.now();
      const area = map.areaAt(place.x, place.y, {
        rating,
        minRating,
        maxSlope: rule.maxSlope,
      });
      areaCost = 0.7 * areaCost + 0.3 * (performance.now() - start);
      if (areas.size > 400) {
        areas.clear();
      }
      areas.set(key, area);
    }
    if (areas.has(key)) {
      const area = areas.get(key);
      if (card?.place === place.id) {
        lastArea = { id: place.id, area };
      }
      return area;
    }
    return lastArea?.id === place.id ? lastArea.area : null;
  }

  const areaKind = () =>
    card?.type === "kind" && card.only ? card.kind : null;

  /** A few more grounds per frame, while one kind is shown alone. */
  function fillAreas() {
    const kind = areaKind();
    if (!kind || isHeld || isPeeking) {
      return false;
    }
    const until = performance.now() + 8;
    const known = areas.size;
    let isDone = true;
    for (const place of model.now.places) {
      if (place.kind === kind) {
        areaOf(place, true);
        if (performance.now() > until) {
          isDone = false;
          break;
        }
      }
    }
    if (areas.size !== known) {
      view.setScene(makeScene());
      return true;
    }
    return !isDone;
  }

  // ------------------------------------------------------- what is drawn

  function focusKinds() {
    if (card?.type === "kind") {
      return [card.kind];
    }
    return card?.type === "pair" ? [card.a, card.b] : null;
  }

  function lookOf(kind) {
    const focus = focusKinds();
    if (!focus || focus.includes(kind)) {
      return { alpha: 1 };
    }
    return card.place && !isHeld && !model.change
      ? { alpha: 0.62 }
      : { isDot: true };
  }

  function placeItems(shown, change) {
    const came = new Set(change?.came.map((place) => place.id));
    const items = shown.places.map((place) => {
      const { alpha, isDot } = lookOf(place.kind);
      const isFresh = came.has(place.id);
      return {
        place,
        look: isDot ? "dot" : isFresh ? "fresh" : "plain",
        alpha,
        selected: place.id === card?.place,
        since: isPeeking ? 0 : born.get(place.id),
      };
    });
    const ghosts = (change?.went ?? [])
      .filter((place) => !lookOf(place.kind).isDot)
      .map((place) => ({
        place,
        look: "ghost",
        selected: place.id === card?.place,
      }));
    return [...ghosts, ...items];
  }

  function areaShapes(shown) {
    const kind = areaKind();
    const shapes = [];
    if (kind) {
      for (const place of shown.places) {
        const area = place.kind === kind && areaOf(place, false);
        if (area && place.id !== card.place) {
          shapes.push({ rings: area.rings, color: LOOKS[kind].color });
        }
      }
    }
    if (model.place && model.area && !isPeeking) {
      shapes.push({
        rings: model.area.rings,
        color: LOOKS[model.place.kind].color,
        strong: true,
      });
    }
    return shapes;
  }

  /** Half of the free distance around each: two circles may just touch. */
  function reachCircles(shown) {
    let distance = null;
    if (card?.type === "kind" && card.key === "distanceToSame") {
      distance = memory.valueAt(card);
    } else if (card?.type === "pair") {
      distance = memory.valueAt(compareOf(card));
    }
    if (typeof distance !== "number" || isPeeking) {
      return [];
    }
    const focus = focusKinds();
    return shown.places
      .filter((place) => focus.includes(place.kind))
      .map((place) => ({
        x: place.x,
        y: place.y,
        r: place.radius + distance / 2,
        color: LOOKS[place.kind].color,
      }));
  }

  /** The edges that only one field of a group has: the rim of the group. */
  function rimOf(fields) {
    const edges = new Map();
    for (const { corners } of fields) {
      corners.forEach((from, i) => {
        const to = corners[(i + 1) % corners.length];
        const key = `${Math.round(from[0] + to[0])}/${Math.round(from[1] + to[1])}`;
        edges.set(key, edges.has(key) ? null : [from, to]);
      });
    }
    return [...edges.values()].filter(Boolean);
  }

  const rims = new Map();

  function promiseRims(kilometres) {
    if (!rims.has(kilometres)) {
      const groups = new Map();
      for (const field of map.fields) {
        const id = kilometres < 0.6 ? field.smallGroup : field.region;
        groups.set(id, [...(groups.get(id) ?? []), field]);
      }
      const least = kilometres < 0.6 ? 4 : 25;
      const whole = kilometres > 1.6 ? [map.fields] : [...groups.values()];
      rims.set(
        kilometres,
        whole.filter((fields) => fields.length >= least).flatMap(rimOf),
      );
    }
    return rims.get(kilometres);
  }

  function outlines() {
    if (card?.type !== "kind" || card.key !== "atLeastOnePer") {
      return [];
    }
    const promise = memory.valueAt(card);
    return promise
      ? [{ rings: promiseRims(promise), color: LOOKS[card.kind].color }]
      : [];
  }

  /** From the touched place to the nearest one of each kind. */
  function stretches(place, places) {
    const nearest = new Map();
    for (const other of places) {
      if (other === place || state.waiting?.has(other.field)) {
        continue;
      }
      const metres = view.gap(place, other);
      if (!nearest.has(other.kind) || metres < nearest.get(other.kind).metres) {
        nearest.set(other.kind, { other, metres });
      }
    }
    return [...nearest.values()]
      .sort((a, b) => a.metres - b.metres)
      .slice(0, 3)
      .map(({ other, metres }) => ({
        a: place,
        b: other,
        label: `${metres} m`,
        tap: true,
      }));
  }

  function shortenedLink(place, places) {
    const other = places.find((one) => one.id === place.missingTo);
    return other
      ? [
          {
            a: place,
            b: other,
            label: `${place.missing} m missing`,
            warn: true,
            tap: true,
          },
        ]
      : [];
  }

  /** From an empty field to each place that is too near. */
  function nearLinks(result) {
    const field = map.fields[card.field];
    return Object.values(result.reasons[card.field])
      .filter((reason) => reason.why === "tooNear")
      .map((reason) => ({
        a: field,
        b: result.places.find((place) => place.id === reason.place),
        label: `${reason.distance} m`,
        warn: true,
      }))
      .filter((link) => link.b);
  }

  function links() {
    const { now, place } = model;
    if (isPeeking) {
      return [];
    }
    if (card?.type === "field") {
      return nearLinks(now);
    }
    if (card?.type === "pair" && model.metres !== undefined) {
      const [a, b] = card.ids.map((id) =>
        now.places.find((one) => one.id === id),
      );
      return [{ a, b, label: `${model.metres} m` }];
    }
    if (!place || isHeld) {
      return [];
    }
    const missing = place.missing > 0 ? shortenedLink(place, now.places) : [];
    return missing.length || model.change
      ? missing
      : stretches(place, now.places);
  }

  const wantsGrid = () =>
    card?.type === "field" ||
    card?.type === "waiting" ||
    (card?.type === "kind" && card.key === "oneFieldIn" && !card.place);

  function makeScene() {
    const shown = isPeeking && model.before ? model.before : model.now;
    const change = isPeeking ? null : model.change;
    const focus = focusKinds();
    return {
      places: placeItems(shown, change),
      shifts: (change?.moved ?? []).filter(
        ({ to }) => !focus || focus.includes(to.kind),
      ),
      areas: areaShapes(shown),
      reach: reachCircles(shown),
      outlines: outlines(),
      links: links(),
      grid: wantsGrid(),
      field: card?.field === undefined ? null : map.fields[card.field],
      waiting: state.waiting && [...state.waiting].map((id) => map.fields[id]),
      calm: isCalm.matches,
      quiet: Boolean(card),
      isBusy: isHeld,
      canStretch: Boolean(model.place),
    };
  }

  // ------------------------------------------------------------ the cards

  /** Which value a card holds, and so what its effect is compared with. */
  function compareOf(one) {
    switch (one?.type) {
      case "kind":
        return { kind: one.kind, key: one.key };
      case "pair":
        return { pair: pairKey(sheet, one.a, one.b) };
      case "changes":
        return "sheet";
      case "field":
        return compare;
      default:
        return null;
    }
  }

  function show(next, { keepTrail = false } = {}) {
    built?.dial?.stop();
    isHeld = false;
    isPeeking = false;
    const scrolled = holder.querySelector(".tiles")?.scrollLeft ?? 0;
    const isSameKind = card?.type === "kind" && card.kind === next?.kind;
    if (!keepTrail) {
      trail = [];
    }
    card = next;
    compare = compareOf(card);
    deck.classList.remove("is-folded");
    hasDrawnBack = false;
    deck.classList.toggle("is-open", Boolean(card));
    built = card
      ? cards.build(card, {
          canGoBack: trail.length > 0,
          onChange: changeValue,
          onHold: holdDial,
        })
      : null;
    holder.replaceChildren(...(built ? [built.root] : []));
    if (card) {
      $("hint").hidden = true;
    }
    if (built?.dial && !hasSeenDial) {
      // The first dial moves a little, to show that it can be pulled.
      hasSeenDial = true;
      built.dial.root.classList.add("is-new");
    }
    refresh();
    // The first texts must be there before the size of the card is known.
    model = makeModel(performance.now());
    built?.update(model);
    const tiles = holder.querySelector(".tiles");
    if (tiles) {
      tiles.scrollLeft = isSameKind ? scrolled : 0;
      const active = tiles.querySelector("[aria-selected=true]");
      const over =
        active.offsetLeft + active.offsetWidth + 40 - tiles.clientWidth;
      tiles.scrollLeft = Math.min(
        Math.max(tiles.scrollLeft, over),
        Math.max(0, active.offsetLeft - 40),
      );
    }
    measure();
  }

  function close() {
    show(null);
    comeBack();
  }

  /** Opens a card on top of this one, with a way back. */
  function showNext(next) {
    trail.push(card);
    show(next, { keepTrail: true });
  }

  function changeValue(value) {
    memory.change(compare, value);
    refresh();
  }

  /** The map draws back until the town is in view; closing brings it back. */
  function drawBack() {
    if (!home || view.isTouched()) {
      home = { ...view.camera };
    }
    const spot = model.place ?? (card.place && placeFrom(card.place));
    view.overview(spot ? [spot.x, spot.y] : undefined);
  }

  const placeFrom = (id) => map.fields[Number(id.split("-")[1])];

  function comeBack() {
    // Without a home it only makes sure that the town fills the screen.
    view.glideTo(home && !view.isTouched() ? home : {});
    home = null;
  }

  /** Under the finger the card is small, so that the map has the room. */
  function holdDial(held) {
    isHeld = held;
    if (held && !hasDrawnBack) {
      hasDrawnBack = true;
      deck.classList.toggle("is-folded", !isBeside());
      measure();
      drawBack();
    }
    if (!held) {
      keepAddress();
    }
    refresh();
  }

  function openPlace(place) {
    const isSame = card?.type === "kind" && card.kind === place.kind;
    show({
      type: "kind",
      kind: place.kind,
      key: isSame ? card.key : lastKey,
      place: place.id,
      only: isSame && card.only,
    });
    // A shortened distance is only clear with both of its ends in view.
    const other =
      place.missing > 0 &&
      model.now.places.find((one) => one.id === place.missingTo);
    const ends = other ? [place, other] : [place];
    view.show(
      ends.map((one) => [one.x, one.y]),
      other ? 60 : 100,
    );
  }

  function openField(field, options) {
    if (state.waiting?.has(field)) {
      show({ type: "waiting", field });
      return;
    }
    show({ type: "field", field }, options);
    const { reasons, places } = model.now;
    const near = Object.values(reasons[field])
      .filter((reason) => reason.why === "tooNear")
      .map((reason) => places.find((place) => place.id === reason.place))
      .filter(Boolean);
    const { x, y } = map.fields[field];
    view.show([[x, y], ...near.map((place) => [place.x, place.y])]);
  }

  function openPair(from, to) {
    if (from.kind === to.kind) {
      showNext({
        type: "kind",
        kind: from.kind,
        key: "distanceToSame",
        place: from.id,
      });
      return;
    }
    showNext({
      type: "pair",
      a: from.kind,
      b: to.kind,
      ids: [from.id, to.id],
    });
    view.show([
      [from.x, from.y],
      [to.x, to.y],
    ]);
  }

  const DECIDES = {
    notDrawn: "oneFieldIn",
    ratingTooLow: "minRating",
    tooSteep: "maxSlope",
    noRoom: "groundSize",
  };

  /** A reason leads to the one value that decides it. */
  function openReason(kind) {
    const { field } = card;
    const reason = model.now.reasons[field][kind];
    const other = reason.place && kindOfId(reason.place);
    if (reason.why === "takenBy" && other !== kind) {
      showNext({ type: "pair", a: kind, b: other, field });
    } else if (reason.why === "tooNear" && other !== kind) {
      showNext({ type: "pair", a: kind, b: other, field });
    } else {
      const key = DECIDES[reason.why] ?? "distanceToSame";
      showNext({ type: "kind", kind, key, field });
    }
  }

  // -------------------------------------------------- what a button does

  let changeList = [];

  const DO = {
    close,
    back: () => show(trail.pop(), { keepTrail: true }),
    fold: () => {
      deck.classList.toggle("is-folded");
      measure();
    },
    value: ({ key }) => {
      lastKey = key;
      show({ ...card, key }, { keepTrail: true });
      holder.querySelector("[aria-selected=true]")?.focus({
        preventScroll: true,
      });
    },
    others: () => {
      const other = order.find((kind) => kind !== card.kind);
      showNext({ type: "pair", a: card.kind, b: other, field: card.field });
    },
    putBack: () => built.dial.rollTo(memory.sheetValue(compare)),
    whyGone: () => {
      trail.push(card);
      openField(placeFrom(card.place).id, { keepTrail: true });
    },
    place: ({ kind }) =>
      openPlace(
        model.now.places.find(
          (one) => one.field === card.field && one.kind === kind,
        ),
      ),
    reason: ({ kind }) => openReason(kind),
    deal: () => deal(() => memory.setSeed(anotherSeed())),
    seedBack: () => deal(memory.seedBack),
    openChange: ({ at }) => {
      const one = changeList[at];
      if (one.pair) {
        const [a, b] = one.pair.split("|");
        showNext({ type: "pair", a, b });
      } else {
        showNext({ type: "kind", kind: one.kind, key: one.key, only: true });
      }
    },
    undoChange: ({ at }) => {
      memory.putBack(changeList[at]);
      keepAddress();
      refresh();
    },
    putAllBack: () => {
      const { rules } = state;
      const count = changeList.length;
      memory.putAllBack();
      keepAddress();
      refresh();
      toast(
        `${count} ${count === 1 ? "value" : "values"} put back`,
        "Undo",
        () => {
          state.rules = rules;
          keepAddress();
          show(card);
        },
      );
    },
    copyLink,
    readAgain,
  };

  holder.addEventListener("click", (event) => {
    const button = event.target.closest("[data-do]");
    if (button) {
      DO[button.dataset.do](button.dataset, button);
    }
  });

  const anotherSeed = () => {
    const seed = 1 + Math.floor(Math.random() * 9999);
    return seed === state.seed ? seed + 1 : seed;
  };

  function deal(change) {
    lastDeal = model.now.places.length;
    change();
    dealtAt = performance.now();
    shownIds = null;
    keepAddress();
    refresh();
  }

  holder.addEventListener("change", (event) => {
    const { target } = event;
    if (target.matches("[data-slot=seed]")) {
      const seed = Number(target.value.replace(/\D/g, ""));
      target.blur();
      if (target.value.trim() && seed !== state.seed) {
        deal(() => memory.setSeed(seed));
      }
      refresh();
    } else if (target.matches("[data-side]")) {
      const { a, b, field } = card;
      show(
        { type: "pair", a, b, field, [target.dataset.side]: target.value },
        { keepTrail: true },
      );
    }
  });
  holder.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && event.target.matches("[data-slot=seed]")) {
      event.target.blur();
    }
  });

  // Press and hold: the map as it was before the change. A short tap shows it
  // for a moment, too.
  let peekedAt = 0;
  let peekTimer = 0;

  function stopPeek() {
    clearTimeout(peekTimer);
    const left = 1100 - (performance.now() - peekedAt);
    peekTimer = setTimeout(() => peek(false), Math.max(0, left));
  }

  function peek(on) {
    if (isPeeking !== on) {
      isPeeking = on;
      peekedAt = performance.now();
      clearTimeout(peekTimer);
      $("plate").hidden = !on;
      if (on) {
        const kind = focusKinds()?.[0];
        const { before } = model;
        put(
          $("plate"),
          kind && card.type === "kind"
            ? `Before: ${howMany(before.counts[kind].reached, kind)}`
            : `Before: ${before.places.length} places in all`,
        );
      }
      refresh();
    }
  }
  holder.addEventListener("pointerdown", (event) => {
    if (event.target.closest("[data-hold]")) {
      event.preventDefault();
      peek(true);
    }
  });
  for (const name of ["pointerup", "pointercancel", "blur"]) {
    window.addEventListener(name, stopPeek);
  }
  holder.addEventListener("keydown", (event) => {
    if (
      event.target.closest("[data-hold]") &&
      [" ", "Enter"].includes(event.key)
    ) {
      event.preventDefault();
      peek(true);
    }
  });
  holder.addEventListener("keyup", stopPeek);
  holder.addEventListener("contextmenu", (event) => {
    if (event.target.closest("[data-hold]")) {
      event.preventDefault();
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && card) {
      close();
    }
  });

  // ------------------------------------------------------- link and toast

  /** The address always carries the changes, so a reload loses nothing. */
  function keepAddress() {
    try {
      history.replaceState(
        null,
        "",
        location.pathname + location.search + memory.toHash(),
      );
    } catch {
      // Some browsers do not allow this for a file on the disk.
    }
  }

  async function copyLink(_, button) {
    const link = location.href.split(/[?#]/)[0] + memory.toHash();
    const old = button.textContent;
    button.disabled = true;
    try {
      await navigator.clipboard.writeText(link);
      button.textContent = "Link copied";
    } catch {
      const box = holder.querySelector("[data-slot=link]");
      box.value = link;
      box.hidden = false;
      box.focus();
      box.select();
      button.textContent = "Copy the marked text";
    }
    button.disabled = false;
    setTimeout(() => (button.textContent = old), 2600);
  }

  function readAgain(_, button) {
    button.disabled = true;
    button.textContent = "Reading the sheet";
    setTimeout(() => {
      button.disabled = false;
      button.textContent = "Read the sheet again";
      toast(`Still the same ${brokenSheet.length} mistakes`);
    }, 900);
  }

  let toastTimer = 0;

  function toast(text, action = "", onAction = null) {
    const box = $("toast");
    $("toast-text").textContent = text;
    const button = $("toast-do");
    button.hidden = !action;
    button.textContent = action;
    button.onclick = () => {
      box.hidden = true;
      onAction();
    };
    box.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (box.hidden = true), action ? 7000 : 3200);
  }

  // ------------------------------------------------------------- the dock

  const cells = new Map();

  function buildDock() {
    for (const kind of order) {
      const cell = document.createElement("button");
      cell.className = "cell";
      cell.innerHTML = `${icon(kind)}<span class="cell-count"><b></b><small></small></span>
        <span class="cell-name">${LOOKS[kind].short}</span><i></i><em hidden></em>`;
      cell.addEventListener("click", () => toggleKind(kind));
      $("dock").append(cell);
      cells.set(kind, {
        cell,
        reached: cell.querySelector("b"),
        asked: cell.querySelector("small"),
        bar: cell.querySelector("i"),
        delta: cell.querySelector("em"),
      });
    }
  }

  function toggleKind(kind) {
    const isOn = card?.type === "kind" && card.only && card.kind === kind;
    if (isOn) {
      close();
      return;
    }
    show({ type: "kind", kind, key: lastKey, only: true });
    drawBack();
  }

  function updateDock() {
    const focus = focusKinds();
    for (const [kind, one] of cells) {
      const { reached, asked } = model.now.counts[kind];
      put(one.reached, String(reached));
      put(one.asked, `/${asked}`);
      one.bar.style.setProperty(
        "--part",
        Math.min(1, reached / Math.max(1, asked)),
      );
      const by = model.before ? reached - model.before.counts[kind].reached : 0;
      one.delta.hidden = by === 0;
      put(one.delta, by > 0 ? `+${by}` : `−${-by}`);
      one.cell.setAttribute(
        "aria-label",
        `${labelOf(kind)}: ${reached} on the map, ${asked} asked for. Show only this kind.`,
      );
      const isOn = focus?.includes(kind) ?? false;
      one.cell.setAttribute("aria-pressed", String(isOn));
      one.cell.classList.toggle("is-off", Boolean(focus) && !isOn);
    }
  }

  function updateTop() {
    changeList = memory.changes();
    const count = changeList.length;
    put($("seed-text"), `Seed ${state.seed}`);
    put(
      $("changes-text"),
      count
        ? `${count} ${count === 1 ? "change" : "changes"}`
        : "As in the sheet",
    );
    $("changes").classList.toggle("is-changed", count > 0);
    $("seed").setAttribute("aria-expanded", String(card?.type === "seed"));
    $("changes").setAttribute(
      "aria-expanded",
      String(card?.type === "changes"),
    );
    $("status-broken").hidden = !isBroken || card?.type === "problems";
  }

  const toggleCard = (type) => () => {
    lastDeal = null;
    if (card?.type === type) {
      close();
    } else {
      show({ type });
    }
  };
  $("seed").addEventListener("click", toggleCard("seed"));
  $("changes").addEventListener("click", toggleCard("changes"));
  $("status-broken").addEventListener("click", toggleCard("problems"));

  // --------------------------------------------- the states to look at

  const LOADING_TIME = 24000;

  function tellLoading() {
    const total = map.fields.length;
    const decided = total - (state.waiting?.size ?? 0);
    put(
      $("loading-text"),
      `<b>The map is still coming in.</b> ${decided} of ${total} fields decided, the nearest first.`,
    );
    $("status-loading").style.setProperty("--part", decided / total);
  }

  function stepLoading(now) {
    const passed = now - loadingSince;
    const progress = Math.min(1, 0.16 + (0.84 * passed) / LOADING_TIME);
    const was = state.waiting?.size;
    memory.setLoading(progress);
    const left = state.waiting?.size ?? 0;
    if (left === was) {
      return;
    }
    isStale = true;
    tellLoading();
    if (card?.type === "waiting" && !state.waiting?.has(card.field)) {
      const { field } = card;
      setTimeout(() => openField(field));
    }
    if (!left) {
      setMode("normal");
      toast("All fields are decided");
    }
  }

  function setMode(mode) {
    $("mode").value = mode;
    loadingSince = mode === "loading" ? performance.now() : null;
    state.waiting = null;
    isBroken = mode === "broken";
    $("status-loading").hidden = mode !== "loading";
    if (mode === "loading") {
      memory.setLoading(0.16);
      shownIds = null;
      show(null);
      tellLoading();
    } else if (isBroken) {
      show({ type: "problems" });
    } else if (card?.type === "problems" || card?.type === "waiting") {
      close();
    }
    refresh();
  }
  $("mode").addEventListener("change", (event) => setMode(event.target.value));

  // -------------------------------------------------------------- layout

  let safe = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };

  const isBeside = () => deck.offsetWidth < innerWidth * 0.75;

  /** The part of the screen where the map is free. */
  function measure() {
    const box = deck.getBoundingClientRect();
    const top = $("top").getBoundingClientRect();
    safe = isBeside()
      ? {
          left: box.right,
          top: top.bottom,
          right: innerWidth,
          bottom: innerHeight,
          isFloating: box.top > 0,
        }
      : { left: 0, top: top.bottom, right: innerWidth, bottom: box.top };
    document.body.style.setProperty(
      "--deck-top",
      `${isBeside() ? 12 : innerHeight - box.top + 10}px`,
    );
    document.body.style.setProperty(
      "--deck-side",
      `${isBeside() ? box.right : 0}px`,
    );
  }

  const view = globalThis.AreaView.create($("map"), {
    getSafe: () => safe,
    onCamera: () => wake(),
    onStretch: openPair,
    onTap: ({ link, place, field }) => {
      if (link) {
        openPair(link.a, link.b);
      } else if (place) {
        openPlace(place);
      } else if (field === null) {
        close();
      } else {
        openField(field);
      }
    },
  });

  buildDock();
  memory.fromHash(location.hash);
  $("credit").textContent = map.credit;
  new ResizeObserver(() => {
    if (!isHeld) {
      measure();
    }
  }).observe(deck);
  measure();
  // Around the middle of town, in the part of the screen that is free.
  const START = innerWidth > 900 ? 0.78 : 0.43;
  view.lookAt({
    s: START,
    x: (innerWidth / 2 - (safe.left + safe.right) / 2) / START,
    y: ((safe.top + safe.bottom) / 2 - innerHeight / 2) / START,
  });
  window.addEventListener("hashchange", () => location.reload());
  const asked = new URLSearchParams(location.search).get("state");
  setMode(["loading", "broken"].includes(asked) ? asked : "normal");
})();
