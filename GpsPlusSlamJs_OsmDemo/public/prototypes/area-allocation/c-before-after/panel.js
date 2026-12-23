/**
 * What lies under the chart (a value, or the answer to a question), the
 * controls on the map, and the wiring of all parts.
 */
(function (app) {
  "use strict";

  const { state, looks, kinds, icon, view } = app;
  const places = globalThis.AreaPlaces;
  const byId = (id) => document.getElementById(id);
  const below = byId("below");
  const dock = byId("dock");
  const pill = byId("before");
  const curtain = byId("curtain");
  const notice = byId("notice");

  // ---------------------------------------------------------------- panels

  const head = (picture, title) =>
    `<div class="head">${picture}<h2>${title}</h2>` +
    `<button type="button" class="close" data-act="close" aria-label="Close">${app.CROSS}</button></div>`;

  function reasonRow(field, kind) {
    const here = app
      .compare()
      .nowPlaces.find((place) => place.kind === kind && place.field === field);
    const reason = here ? null : app.reasonFor(field, kind);
    const text = here ? "Is here." : (reason?.text ?? "Is here.");
    const act = here ? "ask" : "why";
    return (
      `<button type="button" class="row" data-act="${act}" data-kind="${kind}">${icon(kind, here ? "now" : "went")}` +
      `<span><b>${app.capital(looks[kind].one)}</b>${text}</span></button>`
    );
  }

  function fieldPanel({ field }) {
    const picked = state.pick.kind;
    const order = picked
      ? [picked, ...kinds.filter((kind) => kind !== picked)]
      : kinds;
    const isEmpty = !app
      .compare()
      .nowPlaces.some((place) => place.field === field);
    return (
      head("", isEmpty ? "Why is nothing here?" : "What is in this field") +
      `<div class="rows">${order.map((kind) => reasonRow(field, kind)).join("")}</div>`
    );
  }

  const waitingPanel = () =>
    head("", "Not decided yet") +
    `<p class="answer">The map around this field is still being read. Places appear here on their own, the fields near you first.</p>`;

  const metres = (n) => Math.round(n).toLocaleString("en-US");

  function groundWords(place) {
    const rule = app.ruleOf(state.rules, place.kind);
    const area = view.areaOf(place, state.rules);
    const slope = `Ground rated <b>${place.rating.toFixed(1)}</b> of 3, slope ${Math.round(place.slope)} %, ${rule.groundSize} m across.`;
    return area
      ? `${slope} It lies on ${area.goesOn ? "more than " : ""}<b>${metres(area.squareMetres)} m²</b> of good ground.`
      : slope;
  }

  function whyHere(place) {
    const rule = app.ruleOf(state.rules, place.kind);
    return place.by === "promise"
      ? `<b>Promised:</b> there is at least one every ${rule.atLeastOnePer} km, and here is this one.`
      : `<b>By chance:</b> it asks for ${app.everyField(rule.oneFieldIn)} good field, and this one was drawn.`;
  }

  function shortened(place) {
    if (!place.missing) {
      return "";
    }
    const other = app.kindOfId(place.missingTo);
    const isSame = other === place.kind;
    const asked = isSame
      ? app.ruleOf(state.rules, place.kind).distanceToSame
      : places.pairRule(state.rules, place.kind, other);
    return (
      `<li class="short">${icon(other)}<span><b>${Math.max(0, asked - place.missing)} m</b> ` +
      `to ${isSame ? "the next" : "a"} ${looks[other].one} instead of ${asked} m. The promise counts more than the distance.</span></li>`
    );
  }

  function placePanel({ id }) {
    const place = app.placeById(id);
    const c = app.compare();
    const isNew = c.cameIds.has(id);
    const since = app.comparesLast()
      ? "since the last change"
      : "not in the sheet's town";
    const guest = place.guestOf
      ? `<li>Lies inside a ${looks[app.kindOfId(place.guestOf)].one}.</li>`
      : "";
    return (
      head(icon(place.kind), app.capital(looks[place.kind].one)) +
      `<ul class="facts">${isNew ? `<li><b>New</b>, ${since}.</li>` : ""}<li>${whyHere(place)}</li>` +
      `${shortened(place)}<li>${groundWords(place)}</li>${guest}</ul>` +
      `<div class="acts"><button type="button" class="soft" data-act="rules" data-kind="${place.kind}">Change ${looks[place.kind].many}</button>` +
      `<button type="button" class="soft" data-act="field" data-field="${place.field}">Why nothing else?</button></div>`
    );
  }

  function ghostPanel({ id }) {
    const place = app.compare().went.find((other) => other.id === id);
    const reason = app.reasonFor(place.field, place.kind);
    return (
      head(icon(place.kind, "went"), `Gone: ${looks[place.kind].one}`) +
      `<ul class="facts"><li>It was here ${app.comparesLast() ? "before the last change" : "in the sheet's town"}. ${reason?.text ?? ""}</li></ul>` +
      `<div class="acts"><button type="button" class="soft" data-act="why" data-kind="${place.kind}">Go to what decides it</button></div>`
    );
  }

  function changesPanel() {
    const list = app.changes();
    const row = (change, i) =>
      `<div class="row"><button type="button" class="to" data-act="goto" data-at="${i}">` +
      `<span class="pics">${change.kinds.map((kind) => icon(kind)).join("")}</span>` +
      `<span><b>${change.kinds.length > 1 ? change.kinds.map((kind) => looks[kind].short).join(" and ") : `${looks[change.kinds[0]].short}: ${change.name.toLowerCase()}`}</b>` +
      `<span class="fromto"><s>${change.from}</s> ${change.to}</span></span></button>` +
      `<button type="button" class="soft" data-act="one" data-at="${i}">Put back</button></div>`;
    return (
      head("", list.length ? "Changed from the sheet" : "Nothing changed") +
      (list.length
        ? `<div class="rows">${list.map(row).join("")}</div>` +
          `<div class="acts"><button type="button" class="soft" data-act="all">Put all back</button>` +
          `<button type="button" class="main" data-act="link">Copy link</button></div>`
        : `<p class="answer">This is the town as the sheet makes it.</p>`)
    );
  }

  const mistakesPanel = () =>
    head("", `${places.brokenSheet.length} mistakes in the sheet`) +
    `<p class="answer">The last good rules stay in use until these cells are right.</p>` +
    `<div class="rows">${places.brokenSheet
      .map(
        ({ tab, cell, found, write }) =>
          `<div class="row mistake"><span class="cell">${tab}<b>${cell}</b></span>` +
          `<span><q>${found}</q>${app.capital(write)}.</span></div>`,
      )
      .join("")}</div>`;

  const PANELS = {
    field: fieldPanel,
    waiting: waitingPanel,
    place: placePanel,
    ghost: ghostPanel,
    changes: changesPanel,
    mistakes: mistakesPanel,
  };

  // ------------------------------------------------------------- what shows

  const startPanel = () =>
    `<div class="invite"><p>Pick a kind above to change it.<br />Tap the map to ask why.</p>` +
    `<button type="button" class="soft" data-act="pair">Two kinds</button></div>`;

  function belowHtml() {
    const { panel, pick } = state;
    if (panel) {
      return PANELS[panel.type](panel);
    }
    if (pick.type === "all") {
      return startPanel();
    }
    const open = app.openValue();
    return pick.type === "pair"
      ? app.pairHead() + app.knob(open)
      : app.chips() + app.knob(open);
  }

  /** The chosen place may be gone after a change, or be back again. */
  function followPlace() {
    const { panel } = state;
    if (panel?.type !== "place" && panel?.type !== "ghost") {
      return;
    }
    const c = app.compare();
    if (app.placeById(panel.id)) {
      panel.type = "place";
    } else if (c.wentIds.has(panel.id)) {
      panel.type = "ghost";
    } else {
      setPanel(null);
    }
  }

  /** A field that was asked too early answers as soon as it is decided. */
  function followField() {
    if (state.panel?.type === "waiting" && state.decided?.has(state.field)) {
      setPanel({ type: "field", field: state.field, links: [] }, state.field);
    }
  }

  /** The lines from a field to the places that keep others away. */
  function linkField() {
    const { panel, pick } = state;
    if (panel?.type !== "field") {
      return;
    }
    const seen = new Set();
    panel.links = (pick.kind ? [pick.kind] : kinds)
      .map((kind) => app.reasonFor(panel.field, kind))
      .filter((reason) => {
        const isFirst = reason?.place && !seen.has(reason.place);
        seen.add(reason?.place);
        return isFirst;
      })
      .map(({ place, distance }) => ({
        place,
        text: distance === undefined ? "" : `${distance} m`,
      }));
  }

  let shownBelow = "";

  /** The slider stays the same element during a drag, all else may change. */
  function renderBelow() {
    const html = belowHtml();
    if (html !== shownBelow && !app.isDragging()) {
      const chips = below.querySelector(".chips");
      const scrolled = chips?.scrollLeft ?? 0;
      const hadFocus = document.activeElement?.closest?.(".slider");
      below.innerHTML = html;
      shownBelow = html;
      const next = below.querySelector(".chips");
      if (next) {
        next.scrollLeft = scrolled;
        showChip(next);
      }
      if (hadFocus) {
        below.querySelector(".slider")?.focus();
      }
    } else if (app.isDragging()) {
      renderChipLive();
      shownBelow = "";
    }
    app.renderKnob();
  }

  function renderChipLive() {
    const chip = below.querySelector('.chip[aria-pressed="true"] b');
    const open = app.openValue();
    if (chip && open) {
      const now = open.read(state.rules);
      chip.textContent = open.value.short(now);
      chip.parentElement.classList.toggle(
        "is-changed",
        now !== open.read(places.sheet),
      );
    }
  }

  function showChip(row) {
    const chip = row.querySelector('[aria-pressed="true"]');
    if (!chip) {
      return;
    }
    const start = chip.offsetLeft - 28;
    const end = chip.offsetLeft + chip.offsetWidth + 28;
    if (start < row.scrollLeft) {
      row.scrollLeft = start;
    } else if (end > row.scrollLeft + row.clientWidth) {
      row.scrollLeft = end - row.clientWidth;
    }
  }

  function setPanel(panel, field = null) {
    state.panel = panel;
    state.field = field;
  }

  let isHeld = false;
  let wasChanged = false;

  function render() {
    followPlace();
    followField();
    linkField();
    const c = app.compare();
    dock.classList.toggle("is-answer", Boolean(state.panel));
    app.renderCard(isHeld);
    app.renderChart(app.isDragging());
    renderBelow();
    renderPill(c);
    renderDeal();
    renderNotice();
    view.invalidate();
  }

  // ----------------------------------------------------------- before pill

  const freeRight = () => view.raw.width - view.raw.pad.right;

  function renderPill(c) {
    pill.hidden = !c.changed;
    if (!c.changed && view.raw.curtain) {
      setCurtain(0);
    }
    if (c.changed && !wasChanged && !app.isDragging()) {
      wasChanged = true;
      tell("Hold <b>Before</b> to see the town as it was, or pull it across.");
    }
    byId("tagBefore").textContent = app.comparesLast()
      ? "Before the last change"
      : "Before: the sheet";
  }

  function setCurtain(x) {
    view.setCurtain(x);
    const at = view.raw.curtain;
    const isPulled = at > 0 && !isHeld;
    curtain.hidden = !isPulled;
    curtain.style.left = `${at}px`;
    pill.classList.toggle("is-pulled", isPulled);
    pill.style.setProperty("--x", isPulled ? `${at}px` : "");
    pill.setAttribute("aria-pressed", at > 0);
  }

  const press = { on: false, startX: 0, moved: false, timer: 0 };

  function hold(value) {
    const card = byId("card");
    card.style.minHeight = value ? `${card.offsetHeight}px` : "";
    isHeld = value;
    pill.classList.toggle("is-held", value);
    setCurtain(value ? view.raw.width : 0);
    render();
  }

  pill.addEventListener("pointerdown", (event) => {
    pill.setPointerCapture(event.pointerId);
    byId("toast").hidden = true;
    Object.assign(press, { on: true, startX: event.clientX, moved: false });
    if (!view.raw.curtain) {
      press.timer = setTimeout(() => hold(true), 220);
    }
  });

  pill.addEventListener("pointermove", (event) => {
    if (!press.on || isHeld) {
      return;
    }
    press.moved ||= Math.abs(event.clientX - press.startX) > 8;
    if (press.moved) {
      clearTimeout(press.timer);
      const { pad } = view.raw;
      const x = Math.min(
        freeRight() - 24,
        Math.max(pad.left + 1, event.clientX),
      );
      setCurtain(x);
    }
  });

  /** A curtain left at the rim would hide one side, so it closes there. */
  function settle() {
    const { pad, curtain: at } = view.raw;
    if (at < pad.left + 44) {
      setCurtain(0);
    } else {
      setCurtain(Math.min(at, freeRight() - 60));
    }
  }

  const middle = () => (view.raw.pad.left + freeRight()) / 2;
  const toggleHalf = () => setCurtain(view.raw.curtain ? 0 : middle());

  function letGo(event) {
    if (!press.on) {
      return;
    }
    press.on = false;
    clearTimeout(press.timer);
    if (isHeld) {
      hold(false);
    } else if (press.moved) {
      settle();
    } else if (event.type === "pointerup") {
      toggleHalf();
    }
  }
  pill.addEventListener("pointerup", letGo);
  pill.addEventListener("pointercancel", letGo);
  pill.addEventListener("contextmenu", (event) => event.preventDefault());

  pill.addEventListener("keydown", (event) => {
    const by = { ArrowLeft: -24, ArrowRight: 24 }[event.key];
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      toggleHalf();
    } else if (by && view.raw.curtain) {
      event.preventDefault();
      setCurtain(view.raw.curtain + by);
      settle();
    }
  });

  // ------------------------------------------------------------------ toast

  let toastTimer = 0;
  let toastAct = null;

  function tell(html, act = null) {
    const toast = byId("toast");
    toastAct = act;
    toast.innerHTML =
      `<span>${html}</span>` +
      (act ? `<button type="button">${act.name}</button>` : "");
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (toast.hidden = true), act ? 7000 : 4200);
  }

  byId("toast").addEventListener("click", (event) => {
    if (event.target.closest("button")) {
      toastAct?.run();
    }
    byId("toast").hidden = true;
  });

  // --------------------------------------------------------------- the deal

  const dealNumber = byId("dealNumber");

  function renderDeal() {
    if (document.activeElement !== dealNumber) {
      dealNumber.value = String(state.seed);
    }
    byId("dealBack").disabled = state.olderSeeds.length === 0;
  }

  function dealt(isNew) {
    if (isNew) {
      const c = app.compare();
      tell(
        c.changed
          ? `Deal no. ${state.seed}. Before and now both use it.`
          : `Deal no. ${state.seed}: same rules, other luck.`,
      );
    }
    render();
    app.workAhead();
  }

  byId("dealNew").addEventListener("click", () => {
    let seed = state.seed;
    while (seed === state.seed) {
      seed = 1 + Math.floor(Math.random() * 999);
    }
    dealt(app.deal(seed));
  });
  byId("dealBack").addEventListener("click", () => dealt(app.dealBack()));
  byId("deal").addEventListener("submit", (event) => {
    event.preventDefault();
    dealNumber.blur();
  });
  dealNumber.addEventListener("focus", () => dealNumber.select());
  dealNumber.addEventListener("blur", () =>
    dealt(app.deal(app.cleanSeed(dealNumber.value))),
  );

  // ----------------------------------------------------- prototype's states

  function renderNotice() {
    notice.hidden = state.mode !== "broken" || state.panel?.type === "mistakes";
    notice.innerHTML =
      `<span><b>${places.brokenSheet.length} mistakes in the sheet.</b> The last good rules stay in use.</span>` +
      `<button type="button">Show</button>`;
  }

  notice.addEventListener("click", () => {
    setPanel({ type: "mistakes" });
    render();
  });

  let loadingTimer = 0;

  function setMode(mode) {
    clearInterval(loadingTimer);
    state.mode = mode;
    app.setProgress(null);
    setPanel(mode === "broken" ? { type: "mistakes" } : null);
    if (mode === "loading") {
      let progress = 0.12;
      app.setProgress(progress);
      loadingTimer = setInterval(() => {
        progress += 0.02;
        app.setProgress(progress);
        if (progress > 0.58) {
          clearInterval(loadingTimer);
        }
        render();
      }, 350);
    }
    render();
  }

  byId("protoState").addEventListener("change", (event) =>
    setMode(event.target.value),
  );

  // --------------------------------------------------------------- picking

  function pickKind(kind) {
    const { pick } = state;
    setPanel(null);
    if (kind === "all" || (pick.type === "kind" && pick.kind === kind)) {
      state.pick = { type: "all" };
    } else if (pick.type === "pair") {
      state.pick = pick.kinds.includes(kind)
        ? { type: "kind", kind }
        : { type: "pair", kinds: [pick.kinds[1], kind] };
    } else {
      state.pick = { type: "kind", kind };
    }
    render();
    app.workAhead();
  }

  function openPair(kind, other) {
    const second =
      other ?? (kind === "restingArea" ? "battleArea" : "restingArea");
    state.pick = { type: "pair", kinds: [kind, second] };
    setPanel(null);
    render();
    app.workAhead();
  }

  function openValueOf(reason, kind) {
    if (reason?.pair) {
      openPair(...reason.pair);
      return;
    }
    setPanel(null, state.field);
    state.pick = { type: "kind", kind };
    state.valueId = reason?.valueId ?? state.valueId;
    render();
    app.workAhead();
  }

  byId("chart").addEventListener("click", (event) => {
    const column = event.target.closest(".column");
    if (column) {
      pickKind(column.dataset.kind);
    }
  });

  // --------------------------------------------------------------- the map

  function askField(field) {
    if (state.decided && !state.decided.has(field.id)) {
      setPanel({ type: "waiting" }, field.id);
      render();
      return;
    }
    setPanel({ type: "field", field: field.id, links: [] }, field.id);
    render();
    revealSoon([
      [field.x, field.y],
      ...state.panel.links.map((link) => {
        const { x, y } = app.placeById(link.place);
        return [x, y];
      }),
    ]);
  }

  function askPlace(place, isBefore) {
    const isGone = isBefore && !app.placeById(place.id);
    setPanel({ type: isGone ? "ghost" : "place", id: place.id });
    render();
    const near = place.missingTo && app.placeById(place.missingTo);
    revealSoon([[place.x, place.y], ...(near ? [[near.x, near.y]] : [])]);
  }

  /** After the panel has its height, so that it does not hide the spot. */
  const revealSoon = (points) => {
    measure();
    view.reveal(points);
  };

  view.onTap((sx, sy) => {
    byId("toast").hidden = true;
    const hit = view.placeAt(sx, sy);
    if (hit) {
      askPlace(hit.place, hit.before);
      return;
    }
    const field = app.map.fieldAt(...view.toMap(sx, sy));
    if (field) {
      askField(field);
    } else {
      setPanel(null);
      render();
    }
  });

  // --------------------------------------------------------------- buttons

  function undoTo(rules, words) {
    tell(words, {
      name: "Undo",
      run() {
        app.changeRules(rules);
        render();
      },
    });
  }

  async function copyLink() {
    const link = location.href.split("#")[0] + app.linkText();
    try {
      await navigator.clipboard.writeText(link);
      tell("Link copied. It carries your changes and the deal.");
    } catch {
      showLink(link);
    }
  }

  /** Where the page may not copy, the link stands there to be copied. */
  function showLink(link) {
    const field = document.createElement("input");
    field.className = "link";
    field.readOnly = true;
    field.value = link;
    field.setAttribute("aria-label", "Link with your changes");
    below.querySelector(".acts")?.replaceWith(field);
    field.select();
  }

  const placeKind = () =>
    state.panel?.id ? app.kindOfId(state.panel.id) : null;

  const ACTS = {
    base() {
      state.base = state.base === "last" ? "sheet" : "last";
      render();
    },
    changes() {
      setPanel(state.panel?.type === "changes" ? null : { type: "changes" });
      render();
    },
    close() {
      setPanel(null);
      render();
      app.workAhead();
    },
    pair: () => openPair(state.pick.kind ?? "questGiver"),
    unpair: () => {
      state.pick = { type: "kind", kind: state.pick.kinds[0] };
      render();
      app.workAhead();
    },
    putback() {
      const open = app.openValue();
      app.changeRules(app.withValue(open, open.read(app.beforeRules())));
      render();
    },
    why({ kind }) {
      const { panel } = state;
      const field =
        panel.type === "ghost" ? Number(panel.id.split("-")[1]) : panel.field;
      openValueOf(app.reasonFor(field, kind), kind);
    },
    ask({ kind }) {
      askPlace(app.placeById(`${kind}-${state.panel.field}`), false);
    },
    rules: () => openValueOf(null, placeKind()),
    field: ({ field }) => askField(app.map.fields[Number(field)]),
    goto({ at }) {
      const { open } = app.changes()[Number(at)];
      state.pick = open.pick;
      state.valueId = open.valueId ?? state.valueId;
      setPanel(null);
      render();
      app.workAhead();
    },
    one({ at }) {
      const rules = state.rules;
      const change = app.changes()[Number(at)];
      app.putBack(change);
      undoTo(rules, "Put back as in the sheet.");
      render();
    },
    all() {
      const rules = state.rules;
      app.changeRules(places.copyRules(places.sheet));
      setPanel(null);
      undoTo(rules, "Everything is as in the sheet again.");
      render();
    },
    link: () => copyLink(),
  };

  document.addEventListener("click", (event) => {
    const button = event.target.closest?.("[data-act]");
    if (button) {
      ACTS[button.dataset.act](button.dataset);
      return;
    }
    const chip = event.target.closest?.("[data-value]");
    if (chip) {
      state.valueId = chip.dataset.value;
      state.field = null;
      render();
      app.workAhead();
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && state.panel) {
      ACTS.close();
    }
  });

  // ----------------------------------------------------------------- sizes

  const isWide = window.matchMedia("(min-width: 700px)");

  /** Tells the map which part of it is covered. */
  function measure() {
    const stage = byId("stage").getBoundingClientRect();
    const card = byId("card").getBoundingClientRect();
    const box = dock.getBoundingClientRect();
    view.raw.pad = isWide.matches
      ? { top: 12, right: stage.right - box.left, bottom: 0, left: 0 }
      : { top: card.bottom, right: 0, bottom: stage.bottom - box.top, left: 0 };
    const root = document.documentElement.style;
    root.setProperty("--covered-bottom", `${view.raw.pad.bottom}px`);
    root.setProperty("--covered-top", `${card.bottom}px`);
    root.setProperty("--covered-right", `${view.raw.pad.right}px`);
  }

  const sizes = new ResizeObserver(measure);
  sizes.observe(byId("card"));
  // Only the dock moves the map: while someone compares, the map stands still.
  const dockSize = new ResizeObserver(() => {
    measure();
    if (!app.isBusy() && view.raw.width) {
      view.settle();
    }
  });
  dockSize.observe(dock);
  window.addEventListener("resize", () => {
    measure();
    view.resize();
    render();
  });

  app.render = render;
  view.beforeFrame(app.applyDrag);
  byId("credit").textContent = app.map.credit;
  render();
  measure();
  view.start();
  app.workAhead();
})(globalThis.BeforeAfter);
