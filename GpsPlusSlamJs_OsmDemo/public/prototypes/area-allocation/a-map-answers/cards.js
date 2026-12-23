/**
 * The small cards at the bottom edge, one for each thing that can be touched.
 * A card is built once when it opens; `update` then only changes its texts, so
 * that the dial under the finger is never rebuilt.
 * One global, `AreaCards`.
 */
globalThis.AreaCards = (function () {
  const kinds = globalThis.AreaKinds;
  const memory = globalThis.AreaState;
  const { sheet, brokenSheet, pairKey } = globalThis.AreaPlaces;
  const { LOOKS, VALUES, PAIR, icon, lower } = kinds;

  const SIGNS = {
    close: "M6 6L18 18M18 6L6 18",
    back: "M14.5 5.500L8 12L14.5 18.500",
    fold: "M5.500 9L12 15.500L18.500 9",
    next: "M9.500 6L15.500 12L9.500 18",
    undo: "M8.500 5L4.500 9L8.500 13M4.500 9H14a5 5 0 0 1 0 10H9",
    arrow: "M4 12H19M13.500 6.500L19 12L13.500 17.500",
  };
  const sign = (name) =>
    `<svg class="sign" viewBox="0 0 24 24" aria-hidden="true"><path d="${SIGNS[name]}" /></svg>`;

  const number = (n) => n.toLocaleString("en-US");
  const upper = (text) => text[0].toUpperCase() + text.slice(1);
  const kindOfId = (id) => id.split("-")[0];

  // A number and its unit stay on one line.
  const UNITS = /(\d) (?=(?:m²?|km|%)(?![a-z]))/g;

  /** Sets a text or a piece of HTML only when it is a new one. */
  function put(node, html) {
    if (node && node.shown !== html) {
      node.shown = html;
      node.innerHTML = html.replace(UNITS, "$1\u00a0");
    }
  }

  function header({ symbol = "", title, canGoBack, canFold = true }) {
    return `<header class="card-head ${symbol ? "kind-head" : ""}">
      ${canGoBack ? `<button class="round" data-do="back" aria-label="Back">${sign("back")}</button>` : ""}
      ${symbol}
      <div class="card-name"><h2>${title}</h2><p data-slot="sub"></p></div>
      ${canFold ? `<button class="round" data-do="fold" aria-label="Make this card small or large">${sign("fold")}</button>` : ""}
      <button class="round" data-do="close" aria-label="Close">${sign("close")}</button>
    </header>`;
  }

  /** "45 -> 27 resting areas", or only the number when nothing changed. */
  function countLine(kind, now, was, where = " on the map") {
    const count = now.counts[kind].reached;
    const word = count === 1 ? lower(kind) : LOOKS[kind].many;
    const old = was?.counts[kind].reached;
    if (old === count) {
      return `<span class="num">${count}</span> <span class="word">${word}${where && ", as before"}</span>`;
    }
    return was
      ? `<span class="num was">${old}</span>${sign("arrow")}<span class="num new">${count}</span> <span class="word">${word}</span>`
      : `<span class="num">${count}</span> <span class="word">${word}${where}</span>`;
  }

  function legendLine(change, kind) {
    if (!change) {
      return "";
    }
    const own = (list) => list.filter((one) => one.kind === kind).length;
    const moved = own(change.moved.map(({ to }) => to));
    return `<span class="mark went"></span>${own(change.went)} went
      <span class="mark came"></span>${own(change.came)} came
      ${moved ? `<span class="mark moved"></span>${moved} moved` : ""}`;
  }

  /** The same for all kinds together. */
  function legendOfAll({ went, came }, more = "") {
    return went.length + came.length === 0
      ? "No place went, none came."
      : `<span class="mark went"></span>${went.length} went
        <span class="mark came"></span>${came.length} came${more}`;
  }

  const effect = `<div class="effect" data-slot="effect">
      <p class="count" data-slot="count" aria-live="polite"></p>
      <div class="effect-row" data-slot="row" hidden>
        <p class="legend" data-slot="legend"></p>
        <button class="hold" data-hold>See before</button>
      </div>
    </div>`;

  function putEffect(slot, model, kind) {
    put(slot.count, countLine(kind, model.now, model.before));
    slot.effect.classList.toggle("is-same", !model.before);
    slot.row.hidden = !model.before;
    put(slot.legend, legendLine(model.change, kind));
  }

  const slotsOf = (root) =>
    Object.fromEntries(
      [...root.querySelectorAll("[data-slot]")].map((node) => [
        node.dataset.slot,
        node,
      ]),
    );

  const putBackButton = (text) =>
    `<button class="put-back" data-do="putBack" aria-label="Put back what the sheet says: ${text}">${sign("undo")}${text}</button>`;

  // ------------------------------------------------------ a kind, a place

  function asksAndGets(kind, now) {
    const { asked, reached, askedOneIn, reachedOneIn } = now.counts[kind];
    const most = Math.max(asked, reached, 1);
    const bar = (count, className) =>
      `<i class="${className}" style="--part:${count / most}"></i>`;
    const row = (name, count, share, bars) =>
      `<li><span>${name}</span><div>${bars}</div><b>${count}</b><em>${share}</em></li>`;
    const gap = Math.max(0, asked - reached);
    const got = reachedOneIn
      ? `${kinds.every(Math.round(reachedOneIn))} good field`
      : "none at all";
    return (
      row(
        "Asked for",
        asked,
        `${kinds.every(askedOneIn)} good field`,
        bar(asked, "asked"),
      ) + row("On the map", reached, got, bar(reached, "got") + bar(gap, "gap"))
    );
  }

  function placeStory(place) {
    if (place.guestOf) {
      return `Lies inside ${kinds.withArticle(kindOfId(place.guestOf))}.`;
    }
    if (place.missing > 0) {
      return `Here to keep a promise. <mark>${place.missing} m too near</mark> to the ${place.kind === kindOfId(place.missingTo) ? "next " : ""}${lower(kindOfId(place.missingTo))}.`;
    }
    return place.by === "promise"
      ? "Here to keep a promise: one in this part of town."
      : "Put here by chance.";
  }

  function areaText(area) {
    if (!area) {
      return "";
    }
    const digits = 10 ** Math.max(0, String(area.squareMetres | 0).length - 2);
    const size = number(Math.round(area.squareMetres / digits) * digits);
    return `, <b>${area.goesOn ? "over " : ""}${size} m²</b> in one piece`;
  }

  function placeFacts(place, area) {
    return `Ground <b>${place.rating.toFixed(1)}</b> of 3, <b>${Math.round(place.slope)} %</b> steep${areaText(area)}`;
  }

  /** The line under the name: what this card stands on right now. */
  function kindStory(card, model) {
    const { kind } = card;
    if (model.place) {
      return placeStory(model.place);
    }
    if (card.place) {
      return `<mark>This one is gone now.</mark> <button class="in-text" data-do="whyGone">Why?</button>`;
    }
    if (card.field !== undefined) {
      const reason = model.now.reasons[card.field][kind];
      return reason
        ? `In this field: ${sayReason(reason, kind, false)}`
        : `<mark>Now one stands in this field.</mark>`;
    }
    return "Only this kind is shown.";
  }

  function tiles(kind, activeKey) {
    const list = Object.entries(VALUES).map(([key, value]) => {
      const now = memory.valueAt({ kind, key });
      const isChanged = now !== memory.sheetValue({ kind, key });
      return `<button class="tile ${isChanged ? "is-changed" : ""}" role="tab" data-do="value" data-key="${key}" aria-selected="${key === activeKey}">
        <span>${value.name}</span><b>${value.tile(now)}</b></button>`;
    });
    const pairs = memory
      .changes()
      .some((one) => one.pair?.split("|").includes(kind));
    list.push(`<button class="tile leads ${pairs ? "is-changed" : ""}" data-do="others">
      <span>Other kinds</span><b>how near ${sign("next")}</b></button>`);
    return list.join("");
  }

  function kindCard(card, { canGoBack, onChange, onHold }) {
    const { kind, key } = card;
    const at = { kind, key };
    const value = VALUES[key];
    const rule = () => memory.ruleOf(kind);
    const root = document.createElement("section");
    root.innerHTML = `${header({ symbol: icon(kind), title: kinds.labelOf(kind), canGoBack })}
      <p class="facts" data-slot="facts"></p>
      ${effect}
      <ul class="asks" data-slot="asks"></ul>
      <div class="tiles" role="tablist" aria-label="Rules for this kind" data-slot="tiles"></div>
      <div class="say"><p data-slot="say"></p><span data-slot="undo"></span></div>`;
    const dial = globalThis.AreaDial.create({
      stops: value.stops,
      value: memory.valueAt(at),
      sheet: memory.sheetValue(at),
      tick: value.tick,
      major: value.major,
      label: value.name,
      speak: value.tile,
      onChange,
      onHold,
    });
    root.append(dial.root);
    const slot = slotsOf(root);
    const update = (model) => {
      put(slot.sub, kindStory(card, model));
      slot.facts.hidden = !model.place || Boolean(model.before);
      put(
        slot.facts,
        model.place ? placeFacts(model.place, model.area ?? null) : "",
      );
      putEffect(slot, model, kind);
      put(slot.asks, asksAndGets(kind, model.now));
      put(slot.tiles, tiles(kind, key));
      const now = memory.valueAt(at);
      const was = memory.sheetValue(at);
      put(slot.say, value.say(now, rule(), memory.state.rules));
      put(slot.undo, now === was ? "" : putBackButton(value.tick(was)));
    };
    return { root, update, dial };
  }

  // ---------------------------------------------- why is nothing here

  const floor1 = (n) => (Math.floor(n * 10) / 10).toFixed(1);

  /** One short reason. `isShort` leaves out the name of the kind. */
  function sayReason(reason, kind, isShort = true) {
    const other = reason.place && kindOfId(reason.place);
    switch (reason.why) {
      case "notDrawn":
        return isShort
          ? "Good ground, but not drawn"
          : "good ground, but not drawn.";
      case "ratingTooLow":
        return `${isShort ? "Ground" : "ground"} not good enough: ${floor1(reason.best)}, needs\u00a0${reason.needed.toFixed(1)}`;
      case "tooSteep":
        return `${isShort ? "Too" : "too"} steep: ${Math.ceil(reason.flattest)} %, at most ${reason.allowed} %`;
      case "noRoom":
        return `${isShort ? "No" : "no"} room for a spot ${reason.needed} m wide`;
      case "takenBy":
        return `${isShort ? "Taken" : "taken"} by the ${lower(other)}`;
      default:
        return `${isShort ? "Too" : "too"} near to the ${other === kind ? "next " : ""}${lower(other)}: ${reason.distance} m, needs\u00a0${reason.needed} m`;
    }
  }

  function fieldCard(card, { canGoBack }) {
    const root = document.createElement("section");
    root.innerHTML = `${header({ title: "", canGoBack, canFold: false })}
      <ul class="reasons" data-slot="list"></ul>`;
    const slot = slotsOf(root);
    const title = root.querySelector("h2");
    const update = ({ now }) => {
      const here = now.places.filter((place) => place.field === card.field);
      put(
        title,
        here.length ? "Why nothing else is here" : "Why is nothing here?",
      );
      put(slot.sub, "Tap a reason to change what decides it.");
      const rows = kinds.order.map((kind) => {
        const place = here.find((one) => one.kind === kind);
        const reason = now.reasons[card.field][kind];
        const text = place ? "Stands here" : sayReason(reason, kind);
        return `<li><button data-do="${place ? "place" : "reason"}" data-kind="${kind}" class="${place ? "is-here" : ""}">
          ${icon(kind)}<span><b>${kinds.labelOf(kind)}</b>${text}</span>${sign("next")}</button></li>`;
      });
      put(slot.list, rows.join(""));
    };
    return { root, update };
  }

  function waitingCard() {
    const root = document.createElement("section");
    root.innerHTML = `${header({ title: "Not decided yet", canFold: false })}
      <p class="plain">The map of this part of town is still on its way. Until it is here, nobody knows what the ground is like. Places appear by themselves, the nearest fields first.</p>`;
    slotsOf(root).sub.remove();
    return { root, update: () => {} };
  }

  // --------------------------------------------------- two kinds, one gap

  function kindSelect(side, chosen, other) {
    const options = kinds.order
      .map(
        (kind) =>
          `<option value="${kind}" ${kind === chosen ? "selected" : ""} ${kind === other ? "disabled" : ""}>${kinds.labelOf(kind)}</option>`,
      )
      .join("");
    return `<label class="pick">${icon(chosen)}<span>${kinds.labelOf(chosen)}</span>${sign("fold")}
      <select data-side="${side}" aria-label="${side === "a" ? "First" : "Second"} kind">${options}</select></label>`;
  }

  function pairCard(card, { canGoBack, onChange, onHold }) {
    const { a, b } = card;
    const pair = pairKey(sheet, a, b);
    const at = { pair };
    const root = document.createElement("section");
    root.innerHTML = `${header({ title: "How near may they stand?", canGoBack })}
      <div class="pair">${kindSelect("a", a, b)}<i></i>${kindSelect("b", b, a)}</div>
      <div class="two"><p class="count" data-slot="countA"></p><p class="count" data-slot="countB"></p></div>
      <div class="effect-row" data-slot="row" hidden>
        <p class="legend" data-slot="legend"></p>
        <button class="hold" data-hold>See before</button>
      </div>
      <div class="say"><p data-slot="say"></p><span data-slot="undo"></span></div>`;
    const dial = globalThis.AreaDial.create({
      stops: PAIR.stops,
      value: memory.valueAt(at),
      sheet: memory.sheetValue(at),
      tick: PAIR.tick,
      major: PAIR.major,
      label: "How near",
      speak: kinds.sayPair,
      onChange,
      onHold,
    });
    root.append(dial.root);
    const slot = slotsOf(root);
    const update = (model) => {
      put(
        slot.sub,
        model.metres === undefined
          ? "Any two of these kinds."
          : `These two stand <b>${model.metres} m</b> apart.`,
      );
      put(slot.countA, countLine(a, model.now, model.before, ""));
      put(slot.countB, countLine(b, model.now, model.before, ""));
      slot.row.hidden = !model.before;
      put(
        slot.legend,
        model.change ? legendOfAll(model.change, ", all kinds") : "",
      );
      const now = memory.valueAt(at);
      const was = memory.sheetValue(at);
      put(slot.say, PAIR.say(now, pair));
      put(slot.undo, now === was ? "" : putBackButton(PAIR.tick(was)));
    };
    return { root, update, dial };
  }

  // ----------------------------------------------------------------- seed

  function seedCard() {
    const root = document.createElement("section");
    root.innerHTML = `${header({ title: "The seed", canFold: false })}
      <div class="seed-row">
        <label class="seed-box"><span>Seed</span><input type="text" inputmode="numeric" maxlength="6" autocomplete="off" data-slot="seed" /></label>
        <button class="main" data-do="deal">Deal anew</button>
      </div>
      <button class="wide" data-do="seedBack" data-slot="old"></button>
      <p class="plain" data-slot="total"></p>`;
    const slot = slotsOf(root);
    put(slot.sub, "Same number, same places, on every phone.");
    const update = ({ now, lastDeal }) => {
      if (document.activeElement !== slot.seed) {
        slot.seed.value = memory.state.seed;
      }
      const last = memory.state.seedsBefore.at(-1);
      slot.old.hidden = last === undefined;
      put(slot.old, `${sign("undo")}Back to seed ${last}`);
      const total = now.places.length;
      put(
        slot.total,
        lastDeal === null
          ? `<b>${total}</b> places in town with this seed.`
          : `<b>${lastDeal}</b> places before, <b>${total}</b> now. The rules are the same.`,
      );
    };
    return { root, update };
  }

  // -------------------------------------------------------------- changes

  const nameOfPair = (pair) => {
    const [a, b] = pair.split("|");
    return `${LOOKS[a].short} and ${LOOKS[b].short.toLowerCase()}`;
  };

  function changeRow(one, i) {
    const say = (v) => (one.pair ? kinds.sayPair(v) : VALUES[one.key].tile(v));
    const symbols = one.pair ? one.pair.split("|") : [one.kind];
    const name = one.pair
      ? nameOfPair(one.pair)
      : `${LOOKS[one.kind].short}: ${VALUES[one.key].name.toLowerCase()}`;
    return `<li><button data-do="openChange" data-at="${i}">
        <span class="symbols">${symbols.map((kind) => icon(kind)).join("")}</span>
        <span><b>${name}</b><s>${say(one.was)}</s> ${sign("arrow")} <mark>${say(one.now)}</mark></span></button>
      <button class="round" data-do="undoChange" data-at="${i}" aria-label="Put ${name} back">${sign("undo")}</button></li>`;
  }

  function changesCard() {
    const root = document.createElement("section");
    root.innerHTML = `${header({ title: "", canFold: false })}
      <ul class="changes" data-slot="list"></ul>
      <div class="effect-row" data-slot="row" hidden>
        <p class="legend" data-slot="legend"></p>
        <button class="hold" data-hold>See the sheet</button>
      </div>
      <div class="actions" data-slot="actions">
        <button class="main" data-do="copyLink">Copy link with my changes</button>
        <button class="wide" data-do="putAllBack">${sign("undo")}Put all back</button>
      </div>
      <input class="link" readonly hidden data-slot="link" aria-label="Link with my changes" />`;
    const slot = slotsOf(root);
    const title = root.querySelector("h2");
    const update = ({ change }) => {
      const list = memory.changes();
      const count = list.length;
      put(
        title,
        count
          ? `${count} ${count === 1 ? "value differs" : "values differ"} from the sheet`
          : "All as in the sheet",
      );
      put(
        slot.sub,
        count
          ? "The sheet itself is not touched."
          : "Tap a place on the map and pull a value. What you change is listed here.",
      );
      put(slot.list, list.map(changeRow).join(""));
      slot.actions.hidden = !count;
      slot.row.hidden = !change;
      put(slot.legend, change ? legendOfAll(change) : "");
      if (!count) {
        slot.link.hidden = true;
      }
    };
    return { root, update };
  }

  // ------------------------------------------------------------- mistakes

  function problemsCard() {
    const root = document.createElement("section");
    root.innerHTML = `${header({ title: `${brokenSheet.length} mistakes in the sheet`, canFold: false })}
      <ul class="problems">${brokenSheet
        .map(
          ({ tab, cell, found, write }) =>
            `<li><b class="where">${tab}, cell ${cell}</b><span>says <q>${found}</q></span><p>${upper(write)}.</p></li>`,
        )
        .join("")}</ul>
      <button class="main" data-do="readAgain" data-slot="again">Read the sheet again</button>`;
    const slot = slotsOf(root);
    put(slot.sub, "The map stays on the last good rules.");
    return { root, update: () => {} };
  }

  const BUILD = {
    kind: kindCard,
    field: fieldCard,
    waiting: waitingCard,
    pair: pairCard,
    seed: seedCard,
    changes: changesCard,
    problems: problemsCard,
  };

  return {
    build: (card, tools) => BUILD[card.type](card, tools),
    put,
    sign,
    kindOfId,
  };
})();
